# Stage 58 — 打包后的应用也能拿到模型密钥

> 问题：`tinyjs dev` 下 `tjs.cwd` 是仓库根，`.env` 一直读得到；打包成 `.app` 从 Finder 启动后 cwd 是 `/`，仓库里的 `.env` 根本不存在，Provider 全部显示「缺 key」。
>
> 目标：密钥不再依赖「把 `.env` 放在项目里」这一件事，而是在应用内可以录入、在打包后依然生效，同时不破坏现有 `.env` 工作流和「密钥不入库」的约束。

## 根因

`backend/agents.ts` 的 `loadEnv` 只读三个位置：

```
${tjs.cwd}/.env            ← 打包后 cwd = /，读不到
${app.paths().data}/.env   ← 存在，但藏在 ~/Library/Application Support/<id>/，用户不知道要放这里
~/.config/todo/env         ← 存在，但 UI 从未提过
```

开发时第一条命中，看起来一切正常；打包后第一条失效，另外两条没人告诉用户，于是「`.env` 读不到」。此外 `providerStatuses` 的 `source` 取的是 `sources[0]`（第一个被读到的文件），不是「这个 key 实际来自哪个文件」，排查时也会误导。

## 做了什么

### 1. 三层来源，钥匙串优先（`backend/envFiles.ts`、`backend/providerKeys.ts`）

读取顺序（后者覆盖前者）：

| 层 | 位置 | 谁写 |
| --- | --- | --- |
| 1 | OS 钥匙串（`app.secrets`，条目 `todo.provider-keys`，JSON 名值表） | 应用内保存 |
| 2 | `${home}/.config/todo/env`、`${home}/.config/todo/.env` | 用户手写 |
| 3 | `${app.paths().data}/.env` | 应用兜底写入 / 用户手写 |
| 4 | `${tjs.cwd}/.env`（仅当 cwd 里有 `tinyjs.json`） | **只在开发时命中** |
| 5 | 进程环境变量（只补空缺，不覆盖已有 key） | 启动环境 |

- 钥匙串是显式操作，优先级最高；UI 会显示每个 key 的实际来源，避免「改了文件没生效」的困惑。
- `app.secrets` 不可用（无 keyring / 条目过大 / 写入返回 false）时，同一个值写到 `${data}/.env`，权限 `0600`，并如实回报 `storage: 'file'`。
- 项目 `.env` 只认「cwd 含 `tinyjs.json`」的目录，所以打包后的 `/` 下即使有 `.env` 也不会被读，不会误吃系统目录。
- 存进钥匙串时会顺手删掉 `${data}/.env` 里的同名行，避免以后删除钥匙串条目时旧值「复活」。

### 2. `loadEnv` / `providerStatuses` / `testModel`（`backend/agents.ts`）

- 签名变为 `loadEnv(dataDir, home, app?)`，返回 `{ values, sources, origins }`；`origins` 逐变量记录 `keychain | file | process` 与文件路径。
- `ProviderKeyStatus` 新增 `sourceKind` 与 `managed`（这个 key 是否由本应用写入，可安全删除）。
- 修复 `source`：报「实际提供这个值的文件」，不再固定 `sources[0]`。
- 缺少 key 的探测报错改为「add it under Providers → Keys」，不再让人去猜 `.env` 在哪。

### 3. API（`backend/api/agents.ts`）

| 方法 | 作用 |
| --- | --- |
| `agents:env` | 每个 Provider 是否有 key、来自哪一层（原有，返回值扩展） |
| `agents:key:set` | 保存一个 key：钥匙串优先，失败写 `${data}/.env`（0600） |
| `agents:key:clear` | 从钥匙串与应用自有的 `.env` 中删除；不碰仓库 `.env` |
| `agents:env:storage` | 「密钥位置」弹窗的数据：候选文件 + 是否存在 + 钥匙串里已存的名字（**从不返回值**） |
| `agents:env:reveal` | 在 Finder 中打开应用数据目录 |

密钥只从页面传到后端一次，之后既不回传也不出现在 `agents:env` 的返回值里。

### 4. 界面（`src/components/academy/`）

- Provider 行的 key 徽标从 `<span>` 变成按钮：点击打开 `ProviderKeyDialog`。
  - 显示变量名、当前来源（钥匙串 / 文件路径 / 进程环境 / 未设置）。
  - 粘贴新 key → 保存（`Save`）；只有本应用写入的 key 才显示可用的「移除」。
  - 文案明确「存入系统钥匙串，不进入任务库、同步或日志」。
- Provider 列表右上角新增「密钥位置」→ `KeyStorageDialog`：列出全部候选文件与是否命中、钥匙串里已保存的变量名、以及「打开应用数据目录」。
- `useProviderKeys` 抽走原来的探测 effect；保存后调用 `reload` 刷新状态，不用重进页面。
- 新增 i18n 键（en / zh）与 `common.close`。

### 5. 测试（`tests/envStorage.test.ts`）

20 个用例，覆盖：

- 候选顺序：打包（无项目 `.env`）vs 开发（项目 `.env` 在最前）。
- `.env` 解析（引号 / `export` / 注释 / 非法行）与 `upsertEnvVar` / `removeEnvVar`（原位替换、去重、注释保留、按需加引号、删除全部同名行）。
- keychain 存储的解析容错（坏 JSON、非法变量名、空值、非字符串）。
- `loadEnv` 优先级：钥匙串 > 文件 > 进程环境；用户配置覆盖应用数据；打包时 `/.env` 不会被读。
- `providerStatuses` 的来源与 `managed` 判定（仓库 `.env` 不算可删）。
- `saveProviderKey` 走钥匙串并清理文件同名行；钥匙串不可用时落盘 `0600`；非法名字/空值被拒。
- `clearProviderKey` 两层都删；未知名字 no-op。
- `reportEnvStorage` 只返回变量名，序列化结果不含密钥值。

## 验证

- `npx vitest run tests/envStorage.test.ts`：20 passed
- `npm test`：65 文件 / 660 测试通过（含 `check:size`，128 文件均 ≤ 400 行）
- `npx tsc -b` 通过；`npm run lint`：新代码无 warning
- 未做真机打包验证：本机 `screencapture` / device 权限不可用，无法自动截图；后端逻辑用注入的 `tjs` / `app.secrets` stub 覆盖

## 文档

- 面向使用者的存储说明：[`docs/provider-keys.md`](../docs/provider-keys.md)（取值顺序、写入规则、界面入口、排查步骤）。

## 已知限制 / 后续

- Windows 的 Credential Manager 单条上限 2560 字节，钥匙串里放的是**所有 key 的 JSON 表**；key 很多时可能超限 → 自动回落文件，UI 会显示「已写入 …」。真到那一步再按名字拆分条目。
- 拆开条目会在 macOS 上每次读取都走一次 Keychain 查询，当前「一次读全表」是刻意取舍。
- `apps` 内置的 `.env` 样例、钥匙串条目的导入/导出暂未做；若需要「把本机配置搬去另一台机器」，下一步再加（导出时明确警告包含明文密钥）。
