# Stage 59 — T3Code 借鉴 P0：看得见、选得动、找得到

> 来源：[`Research/T3Code-对-tiny-todo-采纳建议.md`](../Research/T3Code-对-tiny-todo-采纳建议.md) 的 P0-1 ～ P0-4。
> 提案：Learn from T3 Code：模型配置与样式采纳（`proposal_b3ae42feb2bc`）。
> 范围：只做 P0 四张卡；P1 / P2 保持 todo / inbox，等下一步指令。

## 1. P0-1 Provider 卡片升级

- 新增 [`src/lib/providerVisual.ts`](../src/lib/providerVisual.ts)：FNV-1a 由 `provider.id` 稳定取色（8 色盘）+ 名称首字母/数字；无效的显式 `accentColor` 被忽略（为 P1-2 预留）。
- [`ProvidersPanel.tsx`](../src/components/academy/ProvidersPanel.tsx)：行首字母色块（7×7）、名称单行截断、baseURL 带 `title` 截断、行高约 40px、hover 才显示编辑/删除。
- key 徽标三态：`key set` / `no key` / `no key needed`（`apiKeyRequired === false` 走中性色，不再显示假的「已配置」）；仍可点击打开密钥弹窗，`managed` 逻辑不变。
- i18n：`agents.providers.noKeyNeeded`。

## 2. P0-2 统一模型选择器

- 纯逻辑 [`src/lib/modelPicker.ts`](../src/lib/modelPicker.ts)：`pickerRows`（搜索 `label > providerModelId > provider.name`、隐藏过滤、provider.order + 原顺序稳定排序）、`pickerSections`（收藏置顶并从 provider 分组移除，其余按 provider 分组）、`pickerOptions`、`formatContextWindow`（`128000 → 128k`、`1000000 → 1M`）。
- 组件 [`src/components/modelPicker/`](../src/components/modelPicker)：
  - `ModelPicker.tsx`：Popover 触发器 + 键盘 ↑↓ Enter Esc；打开即聚焦搜索框。
  - `ModelPickerList.tsx`：搜索框、Default 行、收藏分组、Provider 分组（带首字母色块与计数）、行内免费/付费点 + contextWindow、收藏星、隐藏/显示、隐藏模型折叠区。
  - `useModelPicker.ts`：query / showHidden / 活跃行状态。
- 设备级偏好：`src/shared/modelPrefs.ts` 的 `normalizeModelPrefs`；`uiSlice` 新增 `favoriteModelIds` / `hiddenModelIds` 与 `toggleFavoriteModel` / `toggleHiddenModel` / `hydrateModelPrefs`；`App.tsx` 持久化到 app store `models.prefs`（浏览器回退 `localStorage`），不进同步 Library。
- 接入：`ChatComposer` 替换模型 `Select`（保留 `allowDefault` + 「Bot 默认」）；`AgentDialog` 复用同一选择器（`allowDefault` + 「未绑定模型」）。

## 3. P0-3 ModelsPanel 行与筛选升级

- 拆分为 [`ModelsPanel.tsx`](../src/components/academy/ModelsPanel.tsx)（127 行）+ [`ModelRow.tsx`](../src/components/academy/ModelRow.tsx) + [`ModelFilter.tsx`](../src/components/academy/ModelFilter.tsx) + [`ModelDialog.tsx`](../src/components/academy/ModelDialog.tsx)。
- 模型总数 > 8 时显示搜索框（`MODEL_FILTER_THRESHOLD`）；保留免费/付费分段；无匹配显示空态 `agents.models.noMatch`。
- 每行：收藏星（复用 P0-2 的设备偏好）、上移/下移（对完整 provider 列表做相邻交换并把 `order` 归一为下标，过滤状态下仍可重排）、启用勾选、编辑/删除、contextWindow 短显示。
- Provider 分组头：`名称 · n 个模型 · ★ n`（收藏数）。
- `ModelDialog`：新增 `contextWindow` 输入（仅数字，可空，非法值禁用保存）；编辑时 id 不变走 `modelUpdated`（保留 enabled/order/builtin，不再 detach 绑定该模型的 Agent），id 变更才删除重建并保留这些字段。

## 4. P0-4 设置导航分组 + 设置搜索

- [`registry.ts`](../src/components/settings/registry.ts)：`SettingsGroup`（preferences / agents / data / more）、`SETTINGS_GROUPS`、每项 `group` 与 `keywords: MessageKey[]`。
- [`settingsSearch.ts`](../src/components/settings/settingsSearch.ts)：空查询返回全部；按 label 精确 → 前缀 → 包含 → keywords 命中排序，同分保持 registry 顺序。
- [`SettingsNav.tsx`](../src/components/settings/SettingsNav.tsx)：分组标题 + 导航、搜索框（`/` 或 Cmd/Ctrl+F 聚焦、Esc 清空、Enter 跳首个命中）、空态 `No settings found`；选中来自搜索时清空查询。
- [`SettingsDialog.tsx`](../src/components/SettingsDialog.tsx)：使用 `SettingsNav`；从搜索结果跳转时分区短暂 `bg-accent-soft/40` 高亮 900ms。
- `CommandPalette` 的设置项改用同一 `searchSettings`，关键词也能在命令面板命中。
- i18n：4 个分组名、搜索占位/空态、13 个 `settings.keywords*`（en / zh）。

## 验证

- 新增 [`tests/modelPickerUi.test.ts`](../tests/modelPickerUi.test.ts)（19 例）：providerVisual 稳定性/覆盖/首字母、modelPrefs 清洗、uiSlice 收藏/隐藏在两个列表间独立与 hydrate、pickerRows 搜索与排序/收藏/隐藏/provider 顺序、pickerSections 收藏去重与分组、pickerOptions 默认项、contextWindow 格式、searchSettings 空查询/标签/关键词/双语/同分稳定、分组与关键词 key 双语解析。
- `npm test`：66 文件 / 679 测试通过（含 `check:size`，136 文件均 ≤ 400 行）
- `npx tsc -b` 通过；`npm run lint` 无新增 warning；`npm run build` 通过。

## 边界与未做

- 未动 `AgentProvider` / `AgentModel` 结构与后端接口（`displayName/accentColor/efforts/supportsReasoning` 属 P1-2 / P1-3）。
- 未做在线模型目录、Provider 接入向导、默认模型继承、调色板扩展（P1）。
- 未做真机截图验证（本机无截屏/computer-use 能力）；交互逻辑由单测与类型/构建覆盖。

## 自查（Review，借助代码审查 + 真实界面走查）

工具：`code-review-and-quality` 五轴检查、diff 阅读、变异测试（故意反转条件跑测试）、`pi-computer-use` 对真实 Todo 窗口截图并走查（Providers / Models / Agent 弹窗的 ModelPicker / Settings 搜索与跳转），并验证退出搜索后弹窗行为。

### 发现并修复

| 级别 | 问题 | 修复 |
| --- | --- | --- |
| Required | `ModelsPanel` Provider 分组头收藏数同时渲染了 Lucide 星形图标和文案 `★ {{n}}`，视觉上出现双星（截图确认） | `agents.models.favoriteCount` 双语改为 `{{n}}`，保留图标 |
| Required | `ModelDialog` 改为同 id 走 `modelUpdated` 后，清空显示名保存会写入空字符串（原先经 `makeAgentModel` 会回退为 providerModelId） | `label: label.trim() || trimmedId`，与 `makeAgentModel` 默认一致 |
| Required（UX） | `SettingsNav` 搜索框按 Esc 无条件 `stopPropagation()`，即使查询为空也会吞掉关闭 Settings 弹窗的 Esc | 查询非空时清空并拦截；查询为空时放行，弹窗正常关闭（实机验证） |
| 测试缺口 | `searchSettings` 的「label 前缀命中应排在 keyword 命中之前」没有断言；把 keyword 分数从 3 改成 1 变异后测试仍全绿 | 补 `key` 查询用例（Keyboard 前缀 vs Agents & MCP 关键词），再次变异测试失败 |
| Cleanup | `academy/shared.tsx` 的 `SelectGroupBlock` 因 `AgentDialog` 改用 `ModelPicker` 后已无调用方 | 删除死代码 |

### 走查确认

- Providers：行首字母色块 / 名称 / 模型统计 / baseURL 截断 / `key set` / `no key needed` 三态与 hover 操作布局正常。
- Models：`> 8` 显示筛选框、分组头 `名称 · n models`、contextWindow 展示、收藏星切换后头部计数更新（并已还原）、上下移与启用控件可见可用。
- ModelPicker（AgentDialog 内）：打开自动聚焦搜索框；默认项高亮；输入 `gem` 过滤到单个分组与单行；Enter 选中后弹窗关闭、触发器显示 `Gemma 4 31B`；Esc/取消不写入；设备偏好未污染 Library。
- Settings：搜索框 + `/` 提示、四组标题（Preferences / Agents / Data / More）、`dark` 命中 Appearance 并 Enter 跳转、跳转后清空查询并聚焦搜索框、空查询 Esc 关闭弹窗。
- 变异测试：`pickerRows` 隐藏过滤、`pickerRows` 排序、`searchSettings` 关键词分数三处反转/降级均被测试捕获。

### 未改的观察项（Optional / Nit）

- `providerVisual` 只有 8 个色相，5 个内置 Provider 中 OpenRouter 与 OpenCode 撞色；状态可用但可读性一般。后续可扩色盘或允许 `accentColor` 显式覆盖（P1-2）。
- `ModelPickerList` 行用 `role="option"` 但外层未声明 `role="listbox"`，纯语义可访问性可再补齐（键盘已可用）。
- Provider 已经手工重排后，新增模型仍拿到 `order: 0`（会出现在最前）；如需「追加到末尾」可在 ModelDialog 里按同 Provider 最大 order + 1。
- 没有 DOM 组件测试基建；交互通过纯函数单测 + 真实窗口截图走查覆盖。

### 复验

- `npm test`：66 文件 / 679 测试通过（含 `check:size`，136 文件均 ≤ 400 行）
- `npx tsc -b`、`npm run lint`（仅既有 warning）、`npm run build` 均通过
