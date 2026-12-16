# 模型密钥存在哪里

> 对应实现：[`backend/envFiles.ts`](../backend/envFiles.ts)、[`backend/providerKeys.ts`](../backend/providerKeys.ts)、[`backend/agents.ts`](../backend/agents.ts)。过程记录见 [`Stage/Stage58.md`](../Stage/Stage58.md)。

Provider 行（`src/shared/types.ts` 的 `AgentProvider`）**只存环境变量名**（`apiKeyEnv`），
密钥本体永不进入任务库——任务库会经 iCloud 同步，密钥不能跟着走。
后端在每次需要调用模型时现场取值。

## 取值顺序

后者覆盖前者：

| 优先级 | 位置 | 谁写 | 打包后可用 |
| --- | --- | --- | --- |
| 1（最高） | OS 钥匙串，`app.secrets` 条目 `todo.provider-keys`（JSON 名值表） | 应用内 Provider 行 → 密钥按钮 | ✅ |
| 2 | `${app.paths().data}/.env` | 应用兜底 / 用户手写 | ✅ |
| 3 | `~/.config/todo/.env` | 用户手写 | ✅ |
| 4 | `~/.config/todo/env` | 用户手写 | ✅ |
| 5 | `<项目根>/.env`，仅当 `tjs.cwd` 里有 `tinyjs.json` | 仓库里的开发用 `.env` | ❌ 仅 dev |
| 6（最低） | 进程环境变量，只补空缺 | 启动环境 | 取决于启动方式 |

- **为什么钥匙串最高**：它是用户在界面里明确点过「保存」的操作，比一个可能过期的文件更具体；状态行会显示真实来源。
- **为什么打包后读不到仓库 `.env`**：从 Finder 启动的应用 `cwd` 是 `/`，仓库不在那里；只有 `cwd` 里存在 `tinyjs.json` 时才认项目 `.env`（见 `detectProjectRoot()`）。
- 进程环境只填空缺，不会覆盖文件里已有的变量，避免 IDE 残留变量盖掉配置。

## 写入

- `agents:key:set` 先写钥匙串；`app.secrets` 不可用（无 keyring、写入返回 false、Windows 条目超过 2560 字节）时，退化为写 `${data}/.env`，权限 `0600`。
- 写进钥匙串时会同时删掉 `${data}/.env` 里的同名行，避免删除钥匙串条目后旧值「复活」。
- `agents:key:clear` 同时清钥匙串与应用自有的 `${data}/.env`；**不会**改用户手写的 `~/.config/todo/*` 或仓库 `.env`。
- 密钥从页面只上传一次，之后任何接口都不回传明文：`agents:env` 只回答「有没有、来自哪一层」，`agents:env:storage` 只列文件名与钥匙串里的变量名。

## 界面入口

- Provider 列表每行的 key 徽标 → `ProviderKeyDialog`：来源、粘贴、保存 / 移除。
- Provider 列表右上角「密钥位置」→ `KeyStorageDialog`：候选文件是否存在、钥匙串里存了哪些变量名、打开应用数据目录。

## 排查

1. Provider 行显示「缺 key」：先点 key 徽标看来源；未设置就粘贴。
2. 改了文件没生效：看「密钥位置」里后面命中的文件——顺序靠后的文件会覆盖靠前的。
3. 开发时正常、打包后失效：多半是只写了仓库 `.env`（第 5 层），在应用里重存一次即可。

## 已知限制

- 钥匙串里是「所有 key 的 JSON 表」单条目；key 很多、总长超过平台上限时自动落盘并在提示里写明路径。真超限再按名字拆分条目。
- 暂无钥匙串导入 / 导出；需要换机时手动重填。
