# Stage 61 — T3Code 借鉴 P1：接入、目录、默认模型、外观与作用域

> 来源：[`Research/T3Code-对-tiny-todo-采纳建议.md`](../Research/T3Code-对-tiny-todo-采纳建议.md) 的 P1-1 ～ P1-6。
> 提案：`Learn from T3 Code：模型配置与样式采纳`（`proposal_b3ae42feb2bc`）；P0 见 [`Stage59.md`](./Stage59.md)。
> 范围：只做 6 张 P1 卡；P2 观察卡保持 inbox（触发条件见卡内）。

## P1-1 Provider 接入向导

- 新增纯助手 [`src/lib/providerWizard.ts`](../src/lib/providerWizard.ts)：6 个预设（DeepSeek / OpenRouter / Ollama / OpenCode / Ant Ling / Custom）、`defaultKeyEnv`、`isHttpUrl`、`isValidEnvName`、`providerFromForm`、`formFromPreset/Provider`、`isFormValid`。
- 新增 [`ProviderWizard.tsx`](../src/components/academy/ProviderWizard.tsx) + [`ProviderWizardSteps.tsx`](../src/components/academy/ProviderWizardSteps.tsx) + [`useProviderProbe.ts`](../src/components/academy/useProviderProbe.ts)：
  - 新加 3 步：预设 → 配置（名称 / 实例名 / Base URL / key 变量 / 是否需要 key / 8 色强调色 + 自动）→ 测试与导入；编辑已有 Provider 为后 2 步。
  - 测试用 `agents:test` 状态机 `idle / testing / ok / fail`；成功（如 `Connected in 457ms · ready`）后自动调用 `agents:models`（GET `{baseURL}/models`）列出模型，默认勾选库中不存在的；`Import N models` 保存 Provider 并 `makeAgentModel({ builtin: false })`，已存在的模型跳过；`Save provider` 只保存 Provider。
  - 密钥不经过向导：仍由 Stage 58 的钥匙串 / `.env` 按变量名提供。
- 后端：`backend/agents.ts` 新增 `listProviderModels` + `ProviderModelsProbe`，`ModelProbe` 新增 `errorCode`（`MISSING_API_KEY` / `PROVIDER_UNAVAILABLE` / `MODEL_CALL_FAILED`）；`backend/api/agents.ts` 新增 `agents:models`（服务端带 key 请求、只返回 `{ id, owned_by }`）。
- 修掉草稿中的一个可访问性问题：测试按钮原先在 `<Field>` 的 `<label>` 内，AX 把按钮并入标签；已移到 label 外后桌面端按钮正确暴露。

## P1-2 Provider 多实例与自定义端点

- `AgentProvider` 增可选 `displayName?`、`accentColor?`；`normalizeAgentProvider` 清洗这两个字段（hex 校验、小写化）；`makeAgentProvider` 原样传递。
- `providerVisual` 导出 `PROVIDER_ACCENTS`，优先读合法 `accentColor`，否则仍按 id 稳定哈希；向导可点选色块或自动。
- 新增 `uniqueProviderId(name, existingIds)`：同名新增实例得到 `deepseek-2` 等，不覆盖已有行。
- [`ProvidersPanel.tsx`](../src/components/academy/ProvidersPanel.tsx)：行首字母用实例名/名称；有 `displayName` 显示强调色实例徽标；同 Base URL 多行且未命名时显示 `#1/#2` 序号徽标；向导内含「一行 = 一个实例」提示。

## P1-3 模型目录（离线 manifest + 刷新 + 能力）

- [`src/lib/modelManifest.ts`](../src/lib/modelManifest.ts)：`manifestModels()`（内置模型 + `efforts` / `supportsReasoning` 能力）、`mergeModelManifest(existing, incoming, stamp)`（只补缺失模型、只填缺失能力字段；不覆盖 label / billing / order；不复活墓碑；幂等；新模型排到当前最大 order 之后）。
- `AgentModel` 增 `efforts?: ChatEffort[]`、`supportsReasoning?: boolean`，`normalizeAgentModel` 清洗保存。
- `librarySlice` 新增 `modelsManifestMerged`；App 启动在 library 加载后合并 manifest（`agentsSeeded` 之后），ModelsPanel 工具栏新增刷新内置目录按钮 + toast。
- `ChatComposer`：按当前覆盖模型的能力禁用不支持的 effort 选项；`supportsReasoning === false` 时禁用 effort 选择；切换模型时自动清掉不再有效的 effort。
- 迁移数据：DeepSeek Chat/Reasoner 支持三档、Ollama 本地不支持 reasoning、Gemma/部分 OpenRouter 模型只允许 low/medium 等（具体表在 `MODEL_CAPABILITIES`）。

## P1-4 默认模型与项目级覆盖

- 纯解析 [`src/shared/modelSelection.ts`](../src/shared/modelSelection.ts)：`resolveDefaultModel({ projectOverride, hostDefault, builtIn })` → `project > host > builtIn > none`；`normalizeModelDefaults` / `applyModelDefaultsPatch`；`BUILTIN_DEFAULT_MODEL_ID = 'deepseek/deepseek-chat'`。
- 主机存储：`backend/modelDefaults.ts` + `backend/api/modelDefaults.ts` 的 `modelDefaults:get / set`，写 app store 的 `agents.defaultModel`（**不进 Library / 不同步**）；前端 `src/lib/modelDefaults.ts`（desktop 走 API，浏览器预览用 localStorage 兜底）。
- `dispatchAgents`：显式线程覆盖优先；未传 `modelId` 时，若项目覆盖或主机默认已设置则作为默认模型；都没有则沿用各 Agent 自己的绑定（内置默认只用于显示/回退展示，不强行改旧行为）。
- 设置页新增 `defaultModel` 分区（scope host，`DefaultModelSettings.tsx`）：主机默认（ModelPicker，可选回内置默认 + 清除）、每个项目 Inherit 或指定模型、每行来源徽标（项目覆盖 / 主机默认 / 内置默认）、右侧 Layers 弹层展示三层与「当前生效：model · source」+ Reset；Registry / SettingsDialog / 搜索关键词 / i18n 齐。
- 项目 `SeatBar` 新增只读 [`SeatDefaultModelChip.tsx`](../src/components/SeatDefaultModelChip.tsx)（名称 + 来源）；设置变更通过 `todo:model-defaults` 事件即时刷新。SeatBar 拆分后 388 行，仍在 400 行预算内。

## P1-5 外观：调色板扩展 + 双模式预览 + 动效/对比度

- `src/index.css` 新增 `ocean`（冷蓝）与 `ember`（暖橙）两套 light/dark token 块（20 个 token 完整）。
- `src/lib/palettes.ts` 新增预览；`PalettePicker` 卡片改为左侧 light / 右侧 dark 双块（`Aa` + accent 圆点）+ 选中对勾。
- `uiSlice` 增 `motion: 'full' | 'reduced'`、`accentIntensity: 'soft' | 'standard' | 'strong'`；App 从设备 store / localStorage 恢复、校验并持久化；根节点写 `data-reduce-motion` / `data-accent-intensity`；`MotionConfig reducedMotion` 跟随设置（仍尊重系统 `prefers-reduced-motion`）。
- CSS：`data-accent-intensity` 用 `color-mix` 覆写 `--accent-soft`（8% / 23%）；`data-reduce-motion='true'` 把动画/过渡压到 0.001ms。
- `AppearanceSettings` 增加「界面动效」与「强调色强度」分段控件；i18n 补四套配色名与全部文案（en/zh）。

## P1-6 设置作用域说明与继承可视化

- `ScopeBadge` 从静态 span 改为可点击按钮（Info 图标，Popover 触发；Tab/Enter 可达、Esc 由 Radix 关闭）；`ScopeExplain.tsx` 展示「存在哪里 / 会同步吗 / 被谁覆盖·来源」三行，支持传入当前 source；mixed 用 warning 风格、none 虚线。
- `registry.ts` 导出 `SCOPE_EXPLAIN_MESSAGES`（5 个 scope 各 3 条说明，en/zh 全部补齐并在 `settingsRegistry.test.ts` 中逐条验证）。
- host 级来源展示由 `DefaultModelSettings` 的每行来源徽标 + Layers 弹层承担；`SeatDefaultModelChip` 只在项目页只读显示。

## 验证

### 单测

- 新增 `tests/providerWizard.test.ts`（8 例）：预设唯一性与字段合法性、key 变量派生、URL/环境变量校验、唯一 Provider id、编辑保留 id、可选字段规范化、accentColor 覆盖。
- 新增 `tests/agentsModels.test.ts`（5 例）：`listProviderModels` 无 key 快速失败不请求网络、带 key GET `/models` 且只返回 id/owner、401/403/5xx/网络错误/坏 JSON 的错误码映射、`testModel` 的 `MISSING_API_KEY`。
- 新增 `tests/modelManifest.test.ts`（7 例）：manifest 能力、克隆独立、合并不覆盖用户编辑、幂等、不复活墓碑、保留显式能力、reducer 合并保留 label/billing/order。
- 新增 `tests/modelSelection.test.ts`（5 例）：三层回退、空白视为未设、normalize/patch 不修改输入、后端 app store 读写与清除。
- 新增 `tests/appearance.test.ts`（4 例）：四套调色板预览与双语名、每套 light/dark 20 个 token 齐全、accent-intensity/reduce-motion CSS 钩子、uiSlice 默认值与 actions。
- 扩展 `tests/settingsRegistry.test.ts`：5 个 scope 的 label 与 15 条解释文案双语均可解析。
- `npm test`：72 文件 / 727 测试通过（含 `check:size`，142 文件均 ≤400 行）；`npx tsc -b`、`npm run lint`（仅既有两条 warning）、`npm run build` 通过；后端 `tsc -p backend/tsconfig.json --noEmit` 无本次新增文件报错（既有 lessons/mcp 等错误未动）。

### 真机 / 浏览器走查

- **Edge headless（Vite `#/agents`）**：manifest 合并写入 store（`deepseek/deepseek-chat` 有 efforts、`ollama/qwen2.5-coder:7b` supportsReasoning=false，11 个 live models）；打开添加供应商向导三步截图正常；设置 → 默认模型面板 + Layers 弹层（项目覆盖 / 主机默认 / 内置默认 + 当前生效）正常；外观切到海洋 + 减弱 + 鲜明后根节点 `data-palette=ocean / data-reduce-motion=true / data-accent-intensity=strong`，页面背景变为海洋浅色；点击「仅此设备」ScopeBadge 弹出三行说明。
- **真实 Todo 桌面窗口（pi-computer-use）**：
  - 供应商向导：Agents → Providers → Add provider → DeepSeek 预设 → Next → **Test connection 实测 `Connected in 457ms · ready`，`Found 2 models`，出现 `Import 2 models` 按钮**（取消关闭，未写入库 / 未导入）；验证了 `agents:test`、`agents:models` 与密钥从后端读取。
  - 设置 → Default model 面板真实加载（Host default / Built-in default / Inherit / 有效值），说明 `modelDefaults:get` 后端接口工作；Esc 关闭设置。
- 未对真实库新增测试用 Provider/模型；P1-2 的徽标行为由纯函数/归一化测试覆盖。

## 已知限制 / 未做

- 纯浏览器预览模式没有 tiny API：向导里的 `agents:test` / `agents:models` 只在桌面 app 可用（界面仍可浏览步骤）；默认模型在 web 预览走 localStorage 兜底。
- 默认模型的内置回退（DeepSeek Chat）只用于显示 / 解析；dispatch 只有在显式设置了项目覆盖或主机默认时才替换 Agent 绑定，避免无配置时改变 old behavior。
- Manifest 为离线内置 + 手动刷新；未做定时远端更新（P2-3 触发条件）。
- 未做逐项颜色编辑 / 主题编辑器（P2-2）、1Password 引用（P2-1）等 P2 项。
