# T3 Code × Tiny-Todo：模型配置与样式采纳建议

> 对照对象：**T3 Code 0.1.16**（多 Provider 实例 + 环境/项目作用域 + 可定制主题）与 **Tiny-Todo**（TinyJS 桌面端 + React 19 / Redux Toolkit / Tailwind v4 + txiki.js 后端 + SQLite / MCP + iCloud 同步）
> 目标：只吸收能强化「轻量个人任务 OS + 可编程 Agent 层」的部分，不把 Tiny-Todo 改造成第二个 Agent 控制台
> 配套报告：[`Research/T3Code-模型配置调研报告.md`](./T3Code-模型配置调研报告.md)
> 硬约束：
> - `src/components` 单文件 ≤ **400 行**，`npm test` 会先跑 `npm run check:size`（`scripts/check-size.mjs`）
> - `library` 会随 iCloud 同步，**任何字面密钥都不得进入 library**；密钥只留在本机 `.env` / 本机后端
> - 不新增常驻进程与运行时依赖；后端能力复用 `backend/main.ts`
> - 文案同时覆盖 `en` / `zh`，设置导航以 `src/components/settings/registry.ts` 为单一事实源

---

## 一、先明确两边的体量差

| 维度 | T3 Code | Tiny-Todo 现状 |
| --- | --- | --- |
| 产品核心 | 多 Provider、多环境、多线程的 coding agent 控制台 | 个人任务管理 + 可选 Agent 协作层 |
| 模型来源 | CLI Agent、ACP Registry、Text generators、OpenAI 兼容端点 | 5 个内置 OpenAI 兼容 Provider + 任意新增 Provider 行 |
| Provider 抽象 | Driver → Instance（多账号/多 endpoint/独立环境变量） | `AgentProvider` 行本身已可当“单实例”：同一 baseURL 可建多行 |
| 密钥 | 实例环境变量（Sensitive 单独存）+ 1Password 引用 + 托管策略 | 只存 `apiKeyEnv` 变量名；后端从 `.env` 读取并只回报是否命中 |
| 模型目录 | 离线 manifest + 在线刷新 + 自定义 abilities/effort | 内置模型常量 + 手工新增模型；无在线目录、无能力声明 |
| 模型选择 | 左轨 Provider + 搜索/收藏/隐藏/排序 + Effort 列 + 默认/项目覆盖 | 普通 `Select`；线程级 model/effort 覆盖已有；无收藏/搜索/默认 |
| 设置作用域 | 设备偏好 vs 环境设置 + 项目覆盖 + `t3.json` + 内置值 | `registry.ts` 已有 `device / sync / host / mixed / none` 五类，但无继承链 UI |
| 外观 | 6 主题族 + 自定义主题编辑器 + CSS/背景图 + 环境主题 | 2 个调色板（violet / sand），每个含 light/dark；ThemeSegment + PalettePicker |
| 工程规模 | 多端、多驱动、多协议 | 前端约 3.1 万行、后端约 2 万行；Academy 面板已拆目录 |

**结论**：Tiny-Todo 不需要复制 T3 的“驱动生态、安装器、托管策略、主题引擎”；真正值得借的是 **Provider 实例状态呈现、模型选择器、设置信息架构、作用域/继承的表达方式，以及克制的视觉语法**。

---

## 二、四个问题的浓缩回答

| 用户问题 | T3 Code 的做法 | Tiny-Todo 应借的点 |
| --- | --- | --- |
| 1. 如何无缝接入其他系统配置好的模型 | 复用 CLI 登录、实例环境变量、SecretReference、OpenAI 兼容 Text generator、外部 OpenCode server、ACP Registry、项目级默认模型 | **把“已有配置”变成 Provider 行 + 可探测状态**：本地 `.env` 自动匹配、连接测试、`/models` 自动导入、可选 1Password 引用 |
| 2. 样式方面 | 语义 token 分层、低饱和中性底 + 单一强调色、分组卡片/行、容器查询响应式、主题卡分别配对 light/dark、克制动效 | 借用 **SettingsSection/Group/Row 的层级语法**、Provider 卡片状态、模型选择器左轨、设置搜索框，不照搬 T3 的 zinc 色值 |
| 3. 配置菜单方面 | 设置侧栏 5 组 + 全量搜索 + scope 选择器 + 继承链 layers + Provider 主从 + 添加向导 3 步 | 给现有 `SETTINGS_SECTIONS` 增加 `group` 与搜索索引；Provider 与模型合并为“列表-详情”；ScopeBadge 旁补“来源/继承”入口 |
| 4. 结合本项目如何借 | —— | 见第三～六节：P0 先补“看得见 + 选得动 + 找得到”，P1 再补“接得进 + 继承清楚”，P2 才考虑主题编辑器与密钥引用 |

---

## 三、Tiny-Todo 现状盘点（借力的起点）

| 领域 | 现有实现 | 缺口 |
| --- | --- | --- |
| Provider | `src/shared/types.ts:152-168` `AgentProvider { id, name, kind:'openai-compatible', baseURL, apiKeyEnv, apiKeyRequired, builtin, order, … }`；`src/lib/agents.ts` 内置 DeepSeek / Ant Ling / OpenRouter / OpenCode / Ollama；`src/components/academy/ProvidersPanel.tsx` 列表 + `ProviderDialog` | 无显式实例概念（虽然可建多行）、无状态点/强调色、无连接测试按钮、无模型发现、无敏感变量输入 |
| 密钥 | `backend/agents.ts` `loadEnv` 读取项目 `.env` / 数据目录 `.env` / `~/.config/todo/env` + 进程 env；`keyFor` 容错大小写/标点；`providerStatuses` 只返回 `present / matchedEnv / source`；`testModel` 已有单次探测 | UI 没有调用 `agents:test`；没有“值/引用/本机保存”选择；没有模型目录刷新 |
| 模型 | `AgentModel { providerId, providerModelId, label, billing, contextWindow?, enabled, builtin }`；`ModelsPanel` 按 provider 分组、free/paid 筛选、启用勾选；`ModelDialog` 可填 slug/label/billing | 无收藏/隐藏/排序；无能力/effort 描述；无上下文窗口编辑；无目录过滤；模型行信息层级偏平 |
| 模型选择 | `ChatComposer.tsx:140-200` 两个普通 `Select`（模型 + effort）+ 显式“恢复默认”；`ChatModelOverride` 存在 `uiSlice`，线程级覆盖已打通 | 无搜索、无收藏、无 Provider 分组图标、无“上次使用”记忆、无项目默认 |
| Agent 绑定 | `AgentDialog.tsx` 用 `SelectGroupBlock` 按 provider 分组选模型 | 可复用未来的 ModelPicker，避免两套交互 |
| 设置导航 | `settings/registry.ts` 13 个分区，带 `scope`；`SettingsDialog.tsx` 左侧列表 + 右侧面板；`CommandPalette` 可按分区名过滤 | 无分组标题、无设置项搜索、无“来源/继承”可视化；ScopeBadge 已有但缺少解释入口 |
| 外观 | `uiSlice` 的 `theme: system/light/dark` + `palette: violet/sand`；`AppearanceSettings` 的 ThemeSegment + PalettePicker 双色预览；`index.css` `:root[data-palette]` token 完整（bg/panel/sidebar/fg/soft/muted/line/accent/danger/warning/success/info/hover/active） | 调色板少、无强调色/对比度/密度/动效设置；无按 light/dark 分别选主题；无自定义主题 |
| 项目策略 | Stage 56 已有 `projectPolicy`（approval / verification），入口在项目 SeatBar，设置页只读 | 项目级“默认模型”尚未建模；设置继承链没有统一组件 |
| 工程 | `academy/` 已拆 8 个文件、`settings/` 已拆 15 个文件；所有文件均 <400 行；`npm test` 校验 | 继续按目录拆，新增功能不要回到单文件堆叠 |

---

## 四、该借什么、不该借什么

### 4.1 应该借（符合轻量定位）

1. **Provider 实例的状态与身份**：状态点、强调色/首字母、模型计数、`keySet/keyMissing`、最后检查时间、启用开关；编辑与删除 hover 操作。
2. **模型选择器**：搜索 + Provider 分组/图标 + 收藏 + 隐藏 + 免费/付费 badge + 键盘导航 + “恢复默认”。
3. **设置信息架构**：分组标题 + 设置搜索 + 结果跳转；`ScopeBadge` 旁补“此项存在哪里”的一句话；项目级覆盖/继承链用一个轻量 layers 弹层表达。
4. **模型目录**：离线 manifest（内置模型）+ 本地 `/models` 刷新 + 自定义模型能力（contextWindow、reasoning/effort、free/paid）。
5. **外观**：保留现有双色 Palettes，新增 2 个同结构调色板、按 light/dark 分别预览、动效/对比度开关；不引入主题编辑器。
6. **样式语法**：分组卡片 + 行、标题/说明/控件三段式、状态 pill、Provider 主从、左轨选择器、Kbd 提示、克制的 8% 边框。

### 4.2 不该借（会破坏定位或成本过高）

| 不采纳 | 理由 |
| --- | --- |
| CLI Agent 安装/登录管理（Codex/Claude/OpenCode/Kiro/ACP Registry） | Tiny-Todo 的 Agent 走 HTTP Provider；CLI 管理需要进程、终端、OAuth、版本探测，收益低 |
| Provider CLI 自动更新 / 健康检查定时器 | 引入后台常驻与下载器，超出“待办工具”边界 |
| 多 Environment 设备标签 / 云端 Environment | Tiny-Todo 是单机 + Tailscale peer，已有自己的同步模型 |
| 1Password SecretReference（作为 P0） | 依赖 `op` CLI 与 server secret store；可作为 P2 可选能力 |
| 托管策略 / MDM / 组织锁定 | 个人工具无管理员角色；项目策略已由 Stage 56 覆盖 |
| 完整主题引擎（61 色角色、VS Code 导入、Custom CSS、背景图、环境主题） | 安全面与维护成本高；Tiny-Todo 的 12 个语义 token 已够用 |
| 把字面 API key 存进 library | 会随 iCloud 同步，违背现有“只同步变量名”的安全设计 |
| 模型用量聚合 / Provider 额度面板 | 依赖各供应商私有接口，维护成本高 |

---

## 五、结构化采纳清单

优先级：
- **P0**：本阶段可做，低风险，直接提升可发现性与可用性
- **P1**：下一阶段，需要少量数据/后端设计
- **P2**：观察项，满足触发条件再做

### P0

| 编号 | 采纳方向 | T3 参考 | Tiny-Todo 落地要点 | 预期收益 | 实现路径 |
| --- | --- | --- | --- | --- | --- |
| P0-1 | Provider 卡片升级（状态/身份/计数） | Provider 列表行：状态点、强调色、driver、模型计数、Checked x ago（`ProviderSettingsPanel.tsx:1040-1160`） | 在 `academy/ProvidersPanel.tsx` 每行增加：① 首字母/渐变圆点（由 `provider.id` 稳定哈希，不新增字段）；② `keySet/keyMissing` 现有 pill 保留，补 `No key needed`；③ 模型数/免费/付费统计保留；④ baseURL 单行截断 + hover 操作。行高控制在 34–40px | 一眼看出“哪个能用、哪个缺 key、覆盖多少模型” | `src/lib/providerVisual.ts`（颜色哈希 + 首字母）；`ProvidersPanel.tsx` 保持在 200 行内；i18n 补 `agents.providers.noKeyNeeded` / `agents.providers.models` |
| P0-2 | 统一模型选择器 `ModelPicker` | 左轨 Provider + 搜索 + 收藏 + 分组 + badge（`ModelPickerSidebar.tsx`、`ModelPickerContent.tsx`） | 新建 `src/components/modelPicker/ModelPicker.tsx`（外壳）+ `ModelPickerList.tsx` + `useModelPicker.ts`；props：`models`、`providers`、`value`、`onChange`、`allowDefault`、`favorites`、`hidden`、`onToggleFavorite`；搜索按 `label / providerModelId / provider.name` 排序；Provider 分组头显示图标/计数；行显示 free/paid 点、contextWindow 简短、选中对勾；↑↓ Enter Esc；宽度 `w-[min(92vw,360px)]`。接入 `ChatComposer` 替换模型 `Select`，`AgentDialog` 也复用 | 模型变多后仍能快速定位；收藏常用模型；两处交互一致 | `src/components/modelPicker/`（每文件 <400 行）；`ChatComposer.tsx` 删除模型 Select 改 `<ModelPicker … allowDefault />`；`AgentDialog.tsx` 用同一组件；`uiSlice` 增加 `favoriteModelIds: string[]` 与 `hiddenModelIds: string[]`（device 级，零迁移），actions `toggleFavoriteModel` / `toggleHiddenModel` |
| P0-3 | ModelsPanel 行与筛选升级 | Favorites / All / Hidden 分组、过滤阈值 8、免费/付费计数、上下移（`ProviderModelsSection.tsx:340-440`） | 现有 free/paid 分段保留；模型数 > 8 时显示过滤框；每行补收藏星（复用 P0-2 的 uiSlice）、显示/隐藏（现有 `enabled` 即可）、上移/下移（改 `order`）；`ModelDialog` 补 `contextWindow` 字段与 `billing` 说明；provider 分组头显示“名称 · n 个模型 · 收藏 x” | 模型清单可维护，不会被长列表淹没 | `ModelsPanel.tsx` 拆出 `ModelRow.tsx` 与 `ModelFilter.tsx`；`librarySlice` 的 `modelUpdated` 已支持 `order` 字段；i18n 补筛选/收藏/隐藏/移动 |
| P0-4 | 设置导航分组 + 设置搜索 | `settingsNavGroups` 5 组 + 全量搜索索引（`settingsSearch.ts:136-360`） | `registry.ts` 的 `SettingsSectionDef` 增 `group: 'preferences' \| 'agents' \| 'data' \| 'more'` 与 `keywords?: string[]`；`SettingsDialog.tsx` 左侧改为分组标题 + 项；增加搜索输入（placeholder `Search settings`，右侧 `Kbd /`，`Cmd/Ctrl+F` 聚焦），搜索结果按分区跳转并短暂高亮；空态 “No settings found”。导航拆成 `SettingsNav.tsx`，`SettingsDialog.tsx` 保持 <200 行 | 13 个分区仍找得到；为后续新增模型/Provider 设置留出扩展位 | `settings/registry.ts`（加字段）；`settings/SettingsNav.tsx`（新）；`settings/settingsSearch.ts`（新，纯函数 + 测试：label/keywords 命中、分组过滤）；`SettingsDialog.tsx` 接入；`CommandPalette` 可复用同一 search 函数 |

### P1

| 编号 | 采纳方向 | T3 参考 | Tiny-Todo 落地要点 | 预期收益 | 实现路径 |
| --- | --- | --- | --- | --- | --- |
| P1-1 | Provider 接入向导（预设 + 测试 + 发现模型） | Add provider 3 步向导、Text generator 的 Test / Show models（`AddProviderInstanceDialog.tsx`、`text-generation.md`） | Provider 弹窗改为 2–3 步：① 选择预设（DeepSeek / OpenRouter / Ollama / OpenCode / Custom）；② 身份与端点（name、baseURL、apiKeyEnv、key required、accent 预览）；③ 连接测试（`agents:test` 探针状态 idle/testing/ok/fail + 延迟；成功后可 “Import models” 从 `GET {baseURL}/models` 拉取）。密钥仍只从 `.env` 读；提供 “Open .env location” 说明，不在 library 存值 | 接入新供应商从“手填 + 猜”变成“选预设 → 测试 → 导入” | `academy/ProviderWizard.tsx` + `ProviderWizardSteps.tsx` + `useProviderProbe.ts`；后端 `backend/api/agents.ts` 加 `agents:models`（服务端带 key 请求 `/models`，只返回 `{id, owned_by}`，密钥不出后端）；`backend/agents.ts` 复用 `loadEnv`/`keyFor`；错误映射 `MISSING_API_KEY / PROVIDER_UNAVAILABLE / MODEL_CALL_FAILED` |
| P1-2 | Provider 多实例/自定义端点表达 | Instance `displayName / accentColor / enabled`（`providerInstance.ts:49-92`） | 明确“一行 = 一个实例”；`AgentProvider` 增可选 `displayName?`、`accentColor?`（都是 library 可同步的非敏感字段）；同 baseURL 允许建多行（已可行），弹窗提示“多账号/多 endpoint 请新建 Provider”；`ProvidersPanel` 按 name 显示实例徽标。敏感值仍只存本机 | 一个供应商多账号/多端点无需改网关 | `src/shared/types.ts` 加两个 optional 字段；`makeAgentProvider` 兼容缺省；`providerVisual` 读取 accentColor；无需 DB schema 迁移（JSON 实体可选字段） |
| P1-3 | 模型目录（离线 manifest + 刷新 + 能力） | `model-manifest.json` 离线启动 + 远端更新；`ServerProviderModel.capabilities`（`docs/internals/03_providers.md`） | 新增 `src/lib/modelManifest.ts`：内置 provider → 模型数组（含 label、billing、contextWindow、`effort?: 'low'\|'medium'\|'high'`、`reasoning?: boolean`），带 `updatedAt`；启动时把 manifest 合并到 library（仅补缺失，不覆盖用户编辑）；P1-1 的 “Import models” 将远端模型标记 `builtin:false`；`AgentModel` 增可选 `efforts?: ChatEffort[]`、`supportsReasoning?: boolean`（用于禁用 effort 选择） | 新装即用；模型能力与 Composer 的 effort 选项对齐 | `src/lib/modelManifest.ts`；`src/shared/types.ts` 可选字段；`librarySlice` 初始化/合并函数；`tests/modelManifest.test.ts`（不覆盖用户 label/order） |
| P1-4 | 默认模型与项目级覆盖（轻量继承） | `defaultModelSelection` 项目覆盖；继承链 `Project override → Environment setting → t3.json → Built-in default`（`project-settings.md:5-12`） | 定义 `resolveDefaultModel({ projectOverride, hostDefault, builtIn })`；设置页新增 “默认模型” 分区（`scope: host`）：全局默认（Agent 未绑定模型/聊天未覆盖时使用）+ 项目列表中的 Inherit / 指定模型；行右侧显示 layers 图标，弹层展示 “项目覆盖 / 主机默认 / 内置默认” 三层与当前生效项，可 Reset；项目 SeatBar 只读展示当前来源 | 多项目共用一套 Agent 时，模型不会串；配置不生效时能定位来源 | `settings/DefaultModelSettings.tsx`（新，<300 行）；`shared/modelSelection.ts`（resolve 纯函数 + 测试）；host 设置存后端 `projectPolicy` 同级（不随 iCloud 同步，符合“主机设置”语义）；`AgentSettings` 增加入口；i18n 补 “Inherit / Project override / Host default / Built-in default” |
| P1-5 | 外观：调色板扩展 + 双模式预览 + 动效/对比度 | 主题卡分别配对 light/dark；Interface 的 Contrast / Panel animation（`AppearanceSettingsPanel.tsx:181-544`） | 保持 `violet/sand` 结构，新增 `ocean`（冷蓝）与 `ember`（暖橙）两套 `:root[data-palette]` + `PALETTE_PREVIEW`；`PalettePicker` 卡片改为“左 light / 右 dark”双块（已有雏形，补选中对勾与 accent 圆点）；新增 “界面动效” 开关（关闭时给根节点加 `data-reduce-motion`，或统一尊重 `prefers-reduced-motion`）与 “强调色强度”（accent-soft 透明度 ±）；不做逐项颜色编辑 | 外观有新鲜感但维护成本低；动效可关 | `src/index.css` 新增两套 token（复制现有结构）；`lib/palettes.ts` 增预览；`uiSlice` 增 `motion: 'full' \| 'reduced'`、`accentIntensity: 'soft' \| 'standard' \| 'strong'`；`AppearanceSettings.tsx` 增加 SettingRow；`motion` 已依赖，无需新增包 |
| P1-6 | 设置作用域说明与继承可视化（通用） | `SettingInheritance.tsx` layers 弹层、`SettingsScopeNotice`、`ScopedSwitch` Mixed 态 | 把 `ScopeBadge` 从“标签”升级为可点击：点击弹出 “这项设置存在哪里 / 会同步吗 / 被谁覆盖” 说明；host 级设置行显示来源（主机默认 / 项目覆盖）；混合分区用 `Mixed` 视觉；`ScopeBadge` 旁加 `Info` 图标即可，不新增页 | 消除“改了为什么没同步/没生效”的困惑 | `settings/ScopeBadge.tsx` 增 `onExplain?`；`settings/ScopeExplain.tsx`（新，Popover）；`registry.ts` 的 scope 文案 i18n 补一句长说明；`SettingLabel` 复用 |

### P2（观察，不默认做）

| 编号 | 方向 | 触发条件 | 说明 |
| --- | --- | --- | --- |
| P2-1 | 1Password / SecretReference | 用户明确要求“密钥不落盘、复用 1Password” | 先只做引用字符串存储（`op://vault/item/field`），后端解析；不引入完整 Secrets 设置页 |
| P2-2 | 自定义主题 / 导入 VS Code 主题 / Custom CSS | 出现“想要独立配色”的真实需求 | 只做 JSON palette（12–20 个角色）+ 导入；CSS 必须走与 T3 类似的声明白名单与 `url()` 限制 |
| P2-3 | Provider 健康检查 / 自动刷新模型 | Provider 数量 ≥ 8 且模型经常变动 | 手动 “Refresh” 已够；不要引入后台定时器 |
| P2-4 | 用量/额度面板 | 接入按量付费 Provider 且用户要求成本可见 | 先做本地调用日志汇总（已有 `AgentRun`），不接供应商私有额度 API |
| P2-5 | 多环境/设备标签 | Tiny-Todo 出现真正的多主机执行需求 | 现有 peer/Tailscale 模型优先，不照搬 Environment 概念 |
| P2-6 | ACP / CLI Provider | 用户明确要接本地 CLI Agent | 单独评估进程管理与登录态，不放进本轮模型配置 |

---

## 六、重点方案落地细化

### 6.1 Provider 列表：从“设置行”到“可扫读的实例卡”

**目标**：不新增数据结构也能让用户一眼判断状态。

```
┌──────────────────────────────────────────────────────────────┐
│ [D] DeepSeek            ● key set      2 free · 2 paid        │
│     https://api.deepseek.com/v1                 [Edit] [Del] │
├──────────────────────────────────────────────────────────────┤
│ [O] Ollama (local)      ○ no key needed   2 free              │
│     http://localhost:11434/v1                    [Edit] [Del] │
└──────────────────────────────────────────────────────────────┘
```

实现要点：
- `src/lib/providerVisual.ts`：
  ```ts
  export function providerInitial(name: string): string
  export function providerTint(id: string): { bg: string; fg: string }
  ```
  用稳定 hash 从现有 `--accent / --info / --success / --warning` 中选一组，避免新增字段与迁移。
- 状态 pill 三态：`keySet`（绿）/ `keyMissing`（红）/ `noKeyNeeded`（灰）；文案由 `provider.apiKeyRequired` 与 `KeyStatus.present` 决定。
- 编辑/删除仍走 `RowActions`；hover 才显示，键盘 `focus-within` 也显示（现有 shared 组件已支持）。
- 拆分建议：`ProvidersPanel.tsx` 只保留列表与空态；`ProviderCard.tsx`（行）、`ProviderDialog.tsx`（编辑）各自 <200 行。

### 6.2 模型选择器：一个组件，三处复用

**目标**：替代 `ChatComposer` 与 `AgentDialog` 的普通 Select，并为模型页提供“收藏/隐藏”的统一入口。

```ts
// src/components/modelPicker/ModelPicker.tsx
export interface ModelPickerProps {
  models: AgentModel[]
  providers: AgentProvider[]
  value: string | null                 // null = 默认
  onChange: (id: string | null) => void
  allowDefault?: boolean
  favorites: string[]
  hidden: string[]
  onToggleFavorite: (id: string) => void
  onToggleHidden?: (id: string) => void
  placeholder?: string
  disabled?: boolean
}
```

- 搜索排序优先级：收藏 > label 前缀 > providerModelId 包含 > provider.name 包含；忽略大小写与 `-_/` 差异。
- 分组：收藏组（有收藏时）→ 每个 provider 一组（组头：首字母圆点 + 名称 + 模型数）；隐藏模型默认不显示，但提供 “Show hidden (n)” 行。
- 行内容：`label`（主）、`providerModelId`（等宽次要）、free/paid 色点、contextWindow（如 `128k`）右对齐、选中 `Check`、星标按钮。
- 键盘：↑↓ 移动、Enter 选中、Esc 关闭、←/→ 在 provider 组间跳（可选）；搜索框 autofocus。
- 交互壳：可用现有 `Dialog` 或 `Popover`；窄屏 `w-[min(92vw,360px)]`，列表 `max-h-72`。
- 接入：
  - `ChatComposer`：模型选择改为 `<ModelPicker allowDefault … />`；effort 仍用现有 Select，但依据 `model.efforts` 禁用无效项。
  - `AgentDialog`：模型字段改 `<ModelPicker allowDefault={false} … />`。
  - `ModelsPanel`：行内星标调用同一 `onToggleFavorite`。
- 状态：`uiSlice` 新增 `favoriteModelIds: string[]`、`hiddenModelIds: string[]`（设备本地；若以后要跨设备，再迁入 library）。`normalize` 时过滤不存在的 id，避免模型删除后残留（参考 `librarySlice` 对 `agent.modelId` 的悬空处理，`librarySlice.ts:697-747`）。

### 6.3 设置导航：分组 + 搜索，不重写设置体系

`registry.ts` 增字段：

```ts
export type SettingsGroup = 'preferences' | 'agents' | 'data' | 'more'

export interface SettingsSectionDef {
  id: SettingsSectionId
  labelKey: MessageKey
  hintKey: MessageKey
  scope: SettingScope
  icon: LucideIcon
  group: SettingsGroup
  keywords?: MessageKey[]   // 可选：用于搜索的同义词
}
```

推荐分组（贴合 Tiny-Todo 现状，而非照抄 T3）：

| 组 | 分区 |
| --- | --- |
| Preferences（隐藏标题） | appearance / language / general / notifications / markdown / shortcuts |
| Agents | agent / projects / audit / runtime / sync |
| Data | storage / backup（若已并入 storage 则留空） |
| More（隐藏标题） | about |

搜索实现（纯函数，便于测试）：

```ts
export function searchSettings(
  query: string,
  t: (key: MessageKey) => string,
): SettingsSectionDef[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return SETTINGS_SECTIONS.filter((section) =>
    [t(section.labelKey), t(section.hintKey), ...(section.keywords ?? []).map(t)]
      .join(' ')
      .toLowerCase()
      .includes(q),
  )
}
```

- UI：搜索框在导航顶部；有查询时用结果列表替换分组；结果项显示分区名 + 分组名；点击 `dispatch(uiActions.setSettingsSection(id))` 并在右侧短暂加 `data-highlight`。
- 快捷键：`/`（输入框外）聚焦；`Cmd/Ctrl+F` 在设置弹窗内也聚焦；`Esc` 清空。
- 组件拆分：`SettingsNav.tsx`（导航 + 搜索）<200 行；`SettingsDialog.tsx` 只负责弹窗骨架与面板切换（当前 103 行，仍可控）。

### 6.4 设置继承：先服务“默认模型”，再推广到其它 host 设置

不要一次性给所有设置加继承。先选 **默认模型** 这个收益最高的场景：

```
default model 解析顺序（Tiny-Todo 轻量版）
1. Project override（项目页/设置页显式指定）
2. Host default（本机后端设置，按机器生效）
3. Built-in default（免费优先的内置模型，如 Ollama / OpenRouter free）
```

- `src/shared/modelSelection.ts`：
  ```ts
  export type ModelSelection = { modelId: string } | null
  export interface ModelResolution {
    modelId: string
    source: 'project' | 'host' | 'built-in'
  }
  export function resolveModelSelection(input: {
    projectOverride?: ModelSelection
    hostDefault?: ModelSelection
    builtIn: string
  }): ModelResolution
  ```
- UI：设置页 “默认模型” 分区，每个项目一行：`Inherit` / 指定模型；行右侧 `Layers` 图标打开 Popover，列出三层值与当前生效层（Check），并提供 “重置为继承”。项目页 SeatBar 只读显示 `source` 徽标，避免两处可写。
- 存储：host 设置走本机后端（与 `projectPolicy` 同级），不写入 iCloud 同步的 `library`；项目覆盖只存 `projectId → modelId`。
- 收益：与 T3 的 `defaultModelSelection` 项目覆盖同构，但只有一层，不引入 `t3.json` / 多环境。

### 6.5 样式语法对照（T3 → Tiny-Todo）

| 场景 | T3 Code | Tiny-Todo 落点 |
| --- | --- | --- |
| 分组卡片 | `rounded-xl border border-border/60 bg-card/40 shadow-xs/5` | `rounded-xl border border-line bg-panel/60`（无需阴影） |
| 行分隔 | `border-border/50` divide | `divide-y divide-line` 或 `border-line` |
| 分区标题 | `text-base font-semibold` + `text-xs text-muted-foreground` 说明 | 现有 `SettingsSection` 是 `text-[11px] uppercase tracking`；**保留 Tiny-Todo 风格**，只补说明行与右侧 action |
| 行布局 | `@min-[32rem]/settings-row:grid-cols-[minmax(0,1fr)_auto]` | 用 `@container` 或 `sm:flex-row`；现有行多为 flex，可渐进改 |
| 轻表面 | `bg-muted/20` / `bg-muted/10` | `bg-hover/40` / `bg-sidebar/40` |
| 次要文字 | `text-muted-foreground` | `text-muted` / `text-soft` |
| 状态 pill | success/warning/error 语义色 | 现有 `#30d158` / `#ff9f0a` / `danger`；建议收敛到 `success` / `warning` / `danger` token |
| Provider 图标 | 强调色 + 首字母/驱动图标 + 多实例徽标 | 首字母圆点 + `providerTint`；多实例用 `· 2` 小徽标 |
| 左轨选择器 | `w-11 bg-muted/30`，右侧 3px 指示条 | `w-10 bg-hover/50 rounded-lg`，选中项 `bg-panel shadow-sm` + 左侧 2px accent 条 |
| 搜索框 | `h-8` + `SearchIcon` + `Kbd /` | 复用 `Input` + `Kbd`（若无 Kbd 组件则用 `<kbd>` 小样式） |
| 危险操作 | 确认对话框 + toast | 现有 `Dialog` + `uiSlice.toast`；删除 Provider/模型沿用现有确认或补确认 |
| 动效 | 200ms ease-out + `motion-reduce` | `transition-colors` + `motion-safe:` / `prefers-reduced-motion`；Tiny-Todo 已用 `motion` 库，不要叠加过多 |

---

## 七、建议路线图（按依赖排序）

**第一阶段：让现有配置“看得见、选得动、找得到”**
1. P0-1 Provider 卡片状态/身份
2. P0-2 统一 ModelPicker（先接 ChatComposer）
3. P0-3 ModelsPanel 收藏/过滤/上下文窗口
4. P0-4 设置导航分组 + 搜索

**第二阶段：让接入“接得进、说得清”**
1. P1-1 Provider 向导 + 连接测试 + 模型发现
2. P1-3 模型 manifest 与能力字段
3. P1-4 默认模型 + 项目覆盖 + 继承弹层
4. P1-2 Provider 多实例可选字段
5. P1-6 Scope 说明弹层

**第三阶段：外观与体验**
1. P1-5 调色板扩展 + 双模式预览 + 动效开关
2. P2 观察项按触发条件评估

---

## 八、验收指标

| 指标 | 目标 |
| --- | --- |
| Provider 状态可读性 | 每个 Provider 行能回答：有没有 key、多少个模型、是否启用、端点是什么 |
| 模型选择效率 | 模型 ≥ 30 个时，能在 2 次键盘操作内定位并选中；收藏模型一键可达 |
| 设置可发现性 | 任一设置项可通过名称或同义词在设置搜索中命中；`/` 可聚焦 |
| 作用域清晰度 | 每个设置分区有 scope 徽标；host 设置能说明“仅本机”；默认模型能显示来源层 |
| 接入成功率 | 新 Provider 通过预设 + Test + Import models 完成接入；失败给出可操作错误 |
| 安全 | `library` / 导出 JSON 中不出现字面 API key；密钥只存在 `.env` 或本机后端 |
| 体量 | 新增文件全部 ≤400 行；`npm run check:size` 通过；不新增运行时依赖 |
| 测试 | `providerVisual`、`searchSettings`、`resolveModelSelection`、manifest 合并、ModelPicker 搜索排序均有单测；i18n 键完整 |

---

## 九、结论

T3 Code 值得 Tiny-Todo 学的不是“更多 Provider”，而是四件事：

1. **把模型接入当成实例状态来呈现**：驱动、账号、端点、密钥状态、模型目录分开表达，用户才知道“为什么不能用/该改哪里”。
2. **把模型选择做成一个可搜索、可收藏、可分组的组件**，而不是每个入口一个 Select。
3. **把设置的作用域与继承说清楚**：device / host / project 的差别要能在界面上被看见，而不是藏在实现里。
4. **用克制的设计语法承载高密度信息**：中性底 + 单一强调色、分组卡片 + 三段式行、状态 pill、渐进披露与键盘优先。

Tiny-Todo 的优势仍是“任务契约 + 本地优先 + 可编程 MCP”。按 P0 → P1 推进，先让现有 Provider/模型配置更好用，再选择性吸收 T3 的接入与主题能力；CLI 安装器、托管策略、多环境、完整主题引擎明确不采纳，保持“轻量个人任务 OS”的边界。
