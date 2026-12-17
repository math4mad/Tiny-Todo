# Stage 68 — 全局文本助手 P0（入口 / 上下文 / 单轮动作卡）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_10f9642f5d1b`（调研）
Proposal：`tiny-todo://projects/tinytodo/proposals/proposal_869032bc8ba4`（P0 — 全局文本助手）

## 需求

按 [Siri 式全局 Agent 调研报告](../Research/Siri式全局Agent调研报告.md) 的落地路线执行 P0：

1. 建立上下文与动作白名单纯契约（`src/shared/assistant.ts`，含单测）；
2. 把 DockAgent 升级为应用内全局面板：上下文条、回答、动作卡、确认与撤销，避免双 Bot 入口；
3. 高频本地确定性命令（自然语言捕获 / 导航 / 快捷 prompt）不调模型；
4. 新增 `assistant:ask` / `assistant:apply` / `assistant:undo` 单轮结构化后端；
5. 串通联调、补测试与 Stage 文档。

## 实现

### 1. 纯契约 —— `src/shared/assistant.ts`

- `AssistantContext` / `buildAssistantContext()` / `parseAssistantContext()`：有界的当前视图、
  项目、选中项（task / memo / proposal）、显式 `ChatContextRef`（上限 8）、日期/语言与权限；
  不携带 chat / agentRuns / provider key / memo 正文。
- `buildAssistantPrompt()`：渲染有界上下文 + 当前视图最多 30 条任务摘要（含 id/title/project/
  stage/when/deadline/priority）+ 当天/过期统计，并要求模型返回结构化 JSON：
  `{ reply, actions, needsConfirm }`。
- 动作白名单与校验 `validateAssistantAction()`：`create_task` / `update_task` /
  `complete_task` / `create_memo` / `open_uri`；校验目标存在、字段范围、日期相对词
  （today/tomorrow/YYYY-MM-DD/someday）、优先级、阶段、标签等；非法动作进入 `rejected`。
- `parseAssistantAnswer()`：兼容 markdown fence / 纯 JSON / 非 JSON 文本回退；写动作强制
  `needsConfirm`。
- `applyAssistantActions()` / `applyAssistantUndo()`：纯函数执行库变更并返回结果与
  before 快照（撤销条目），不触碰全局配置。
- 自带轻量 `dayKey/addDays/isDayKey` 帮助函数，不引入 `src/shared/dates.ts`（其顶层
  `Intl.DateTimeFormat` 在 txiki.js backend 初始化为 `Intl is not defined`）。
- `parseAssistantLocalCommand()`：识别中英文快捷 prompt、`打开/去/open/go to` 导航、
  捕获前缀（`记一下 / 提醒我 / /add / add task / todo` 等）以及 `#项目 @标签 !!` 快速输入；
  问题句不会被误判为捕获。

### 2. 后端 —— `backend/assistant.ts` + `backend/api/assistant.ts`

- `assistant:ask`：读取完整本地库（后端持有完整 memo 正文）→ 选第一个可用 agent 模型或
  enabled 模型 + provider key（`loadEnv/keyFor`）→ `chatCompletion()` 单轮调用 →
  `parseAssistantAnswer()`；`canWrite:false` 时过滤写动作；记录一条 `AgentRun`
  （`taskId:null`、`taskType:'plan'`，失败也记录）；无模型返回 `NO_READY_MODEL`。
- `assistant:apply`：在 `mutateLibrary` 写队列内二次校验并执行动作，返回 results / canUndo；
  仅 `open_uri` 时不写库。
- `assistant:undo`：恢复上一次 apply 的实体快照（内存单步撤销槽，P1 再做完整撤销栈）。
- `tiny API` 注册到 `backend/api/index.ts`。

### 3. 页面 —— `src/lib/assistant.ts` 与 `src/components/assistant/`

- `src/lib/assistant.ts`：本地命令优先（捕获复用 `parseQuickAdd` + `makeTask/makeTag`；
  导航复用 `navigateTodoLink`；快捷 prompt 复用 `runDockCommand`），其余调用
  `assistant:ask`；提供 `applyAssistantPending()` / `undoAssistantActions()`。
- `AssistantPanel.tsx`：上下文条（当前视图 / 项目 / 选中项，可移除选中）、快捷提示按钮、
  回答区、动作卡、保留 autopilot 状态区、快捷 prompt 结果、输入框（Enter 发送，Esc 关闭）；
  有项目绑定 autopilot 时保留「交给项目 Agent」按钮。
- `AssistantActionList.tsx`：动作摘要 + Apply / Dismiss / Undo。
- `DockAgent.tsx` 重构为薄外壳（514 → 346 行，已从 `scripts/check-size.mjs` 的 `LEGACY`
  移除）：图标/气泡/拖放/右键菜单 + `AssistantPanel`。
- `CommandPalette.tsx` 新增「全局助手 / Assistant」入口（⌘J）。
- `uiSlice.ts` 新增 `assistant: AssistantRuntimeState` 与 `patchAssistant` / `resetAssistant`。
- `parseQuickAdd` 增强中文日期 Token（`明天下午` / `后天` 等）与捕获前缀配合。
- i18n 增加中英文 assistant 文案。

## 验证

- `npm test`：**78 文件 / 800 passed**（新增
  `tests/assistant.test.ts` 12 项：上下文有界/敏感字段排除、prompt 30 条上限、结构化解析与
  非法动作、白名单校验、apply/undo、本地命令解析与中文捕获；新增
  `tests/assistantBackend.test.ts` 5 项：单轮回答+AgentRun、NO_READY_MODEL、
  apply/undo、非法动作拒绝、open_uri）。
- `npx tsc -b`、`npm run build`、`npm run lint`、`npm run check:size` 通过（lint 仅既有 2 条
  warning + 已清理本次引入 warning）。
- 后端 `tsc -p backend/tsconfig.json` 本次新增文件无新增错误（仓库既有错误与本次无关）。

## 边界

- P0 只有单轮结构化动作，没有多步工具循环 / 流式 / 会话持久化 / 完整撤销栈（P1）。
- 语音输入、系统级全局热键、HUD 小窗、主动事件气泡在 P2。
- 全局助手不读写仓库、不执行 shell；代码工作仍通过「交给项目 Agent」/ autopilot 完成。
- 临时对话不进入 `todo.json` / `board.json`；只有 apply 后的实体变更落库。
