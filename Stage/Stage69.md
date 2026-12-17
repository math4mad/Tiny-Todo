# Stage 69 — 全局助手 P1（工具循环 / 会话 / 权限）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_10f9642f5d1b`（调研）
Proposal：`tiny-todo://projects/tinytodo/proposals/proposal_9b37673cc1a7`（P1 — 工具循环、会话与权限）
前置：[Stage 68](./Stage68.md)（P0 全局文本助手）

## 需求

按 [Siri 式全局 Agent 调研报告](../Research/Siri式全局Agent调研报告.md) 的落地路线执行 P1：

1. 抽离可复用的 `dispatchTodoTool`，让 MCP HTTP 与全局助手共用同一套工具 handler；
2. 后端支持只读工具自动调用、写操作始终留待确认、max steps 与停止；
3. 新增 Assistant 设备级设置分区（启用、模型、写权限、最大步数、朗读占位）；
4. 本地短会话、流式回答/停止、显式「保存为 memo」；
5. 动作撤销栈与 assistant 审计；
6. 联调验证与文档。

## 实现

### 1. 共享工具分发 —— `backend/mcp/dispatch.ts`

- 把 `TODO_TOOL_DEFINITIONS`、handler 列表与 `callTool()` 从 `backend/mcp.ts` 闭包抽成
  `createTodoToolDispatcher({ store, options, broadcastChat, log })`；
- `backend/mcp.ts` 改为委托 dispatcher，HTTP MCP 行为/鉴权/activity/SSE 不变；
- 新增 `ASSISTANT_READ_ONLY_TOOLS`（list_tasks / get_task / board / list_projects /
  list_proposals / get_proposal / list_memos / get_memo / list_tags）与
  `toolResultText()`；Assistant 直接调用 dispatcher，不经过 HTTP/token。

### 2. 模型层工具调用与流式 —— `backend/dispatch.ts`

- `Message` 扩展为 system/user/assistant(tool_calls)/tool；
- `chatCompletion()` 支持 `tools`、`stream + onDelta`、解析响应中的 `tool_calls`；
- SSE 增量解析（content 与 tool_calls 分片累加），兼容忽略 `stream:true` 返回普通 JSON
  的 OpenAI 兼容端点；取消/超时仍映射 `CANCELED` / `TIMEOUT`。

### 3. 助手工具循环 —— `backend/assistant.ts`

- `assistant:ask`：
  - 读取设备级设置（`resolveAssistantSettings`）：`enabled`、`modelId`、`allowWrites`、
    `maxSteps`、`readAloud`；
  - 选定模型：优先设置指定模型，否则第一个就绪 agent/model；
  - 最多 `maxSteps` 轮只读工具循环：模型请求 `tool_calls` → 只读白名单执行 →
    结果回填为 `role:'tool'` → 继续；达到上限或无内容时强制一次无工具最终回答；
  - 流式：每段模型文本通过 `app.push('assistant:event', { requestId, kind:'delta' })`
    推给页面，工具调用推 `tool` start/end/error 事件；
  - 结构化动作解析兼容 P0 JSON 与 P1 自然文本 + ` ```assistant-actions ` 块；
  - 记录 `AgentRun`；`stopAssistant(requestId)` 通过 AbortController 中止在途请求。
- `assistant:apply`：仍走 `mutateLibrary({ source: 'assistant' })` 写队列，二次校验动作；
  每次成功 apply 推入撤销栈（最多 10 批），并写入 `assistant.<kind>` audit 行（只记
  目标 id 与标题/字段名，不记 notes/memo 正文）。
- `assistant:undo`：从栈弹出最近一批，恢复 Task/Memo 快照，写 `assistant.undo` audit，
  返回是否仍有可撤销批次。
- `assistant:settings` / `assistant:setSettings`：读写 `app.store` 的 `assistant.settings`；
- `AuditSource` 增加 `'assistant'`，审计设置页新增助手来源与动作文案。

### 4. 页面 —— `src/lib/assistant.ts`、`src/components/assistant/`、设置

- 流式与停止：`askAssistant` 生成 requestId、订阅 `assistant:event` 累积 delta（用
  `visibleAssistantReply()` 隐藏动作围栏），`status:'thinking'` 时面板显示正在调用工具/
  停止按钮；`assistant:stop` 后保留已流式输出的部分文本。
- 短会话：`uiSlice.assistantHistory`（device-local，最多 6 轮，localStorage
  `todo.assistant.history`），`App` 启动 hydration；下一轮请求带上 history；面板显示
  「本地 N 轮上下文」与清空按钮；不进入 library/board。
- 保存为 memo：面板在完成回答后显示「保存为 memo」→ 选择任务 → 创建 Memo 并提示；
  未点击保存前对话只在本地状态/本地会话里。
- 面板拆分：`AssistantPanel.tsx` 从 455 行拆出 `AssistantMemoSave.tsx` 与
  `AssistantQuickCommand.tsx`，现为 350 行（全部 ≤400）。
- 设置：新增 `settings/AssistantSettings.tsx` 与 `settings/registry.ts` 的
  `assistant` 分区（scope `host`），使用 `ModelPicker` 选择模型，开关启用/写权限/
  朗读占位与最大步数输入；中英文文案补齐。
- 撤销：前端 `undoAssistantActions()` 按后端返回的 `canUndo` 保留/隐藏撤销按钮。

## 验证

- `npm test`：**80 文件 / 812 passed**：
  - `tests/assistant.test.ts` 15 项（P0 + P1：streaming 动作围栏、可见文本、
    history 裁剪、设置归一化）；
  - `tests/assistantBackend.test.ts` 9 项（单轮、只读工具循环、maxSteps 强制最终回答、
    disabled / allowWrites=false、停止在途请求、多批 undo、audit、非法动作、open_uri）；
  - `tests/mcpDispatch.test.ts` 2 项（共享 dispatcher 读/写 handler）；
  - `tests/chatCompletionStream.test.ts` 3 项（SSE delta/tool_calls、JSON 回退、
    非流式 tool_calls）；
- `npx tsc -b`、`npm run build`、`npm run lint`、`npm run check:size` 通过
  （lint 仅既有 2 条 warning）。
- 后端 `tsc -p backend/tsconfig.json`：本次新增/修改文件无新增错误。

## 边界

- 自动工具循环仅开放只读工具；写操作仍只作为待确认动作返回，apply 前二次校验。
- 会话历史只保存在设备本地（localStorage），不跨设备同步、不写入 library/board。
- 撤销栈是后端进程内最多 10 批的轻量栈（非跨重启持久化）。
- 系统级热键、HUD、语音输入、主动事件仍属 P2。
