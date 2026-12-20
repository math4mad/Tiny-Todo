# Stage 86 — 全局助手确认式 T3 Code 交接

关联任务：`task_55e36d2252d0`「TinyTodo 全局助手对接 T3 Code session agent」
（前置：`task_57d58a38fce5` P1-5 可选确认式 handoff、`task_65f53a905475` P1-1 HarnessAdapter、`task_4a1a46f2879a` 外部 Agent 协作）

## 需求

全局助手原本只能读写 TinyTodo 数据，无法把任务/指令交给 T3 Code session agent。本 Stage 在不破坏 Stage72 只读 T3 发现与 17 项既有测试的前提下，补齐：

1. 严格白名单的 T3 MCP `send / read / wait` 封装（不提供通用 `callTool`）。
2. 基于 Task 的候选线程查找：唯一候选直接进入确认，多候选必须由用户选择，不猜；无匹配 / 鉴权 / 不可达返回结构化错误。
3. 生成简明 handoff 草稿：Task URI 带 `?view=agent`、任务标题、可选要求与 envelope 指针；不把整库 / memo / notes 塞进指令。
4. 前端确认弹窗：默认仅复制指令；只有用户显式点击「确认发送」才调用后端发送；取消无外部副作用、无审计行。
5. 审计记录来源 / 操作人 / 目标 / 时间，不落指令正文或 token；token 仅来自 env / 配置引用，错误与回执统一脱敏。

## 实现

### 1. T3 MCP 白名单扩展（`backend/t3/`）

- `types.ts`：补充 `T3ErrorCode = 'unreachable' | 'auth' | 'no_match' | 'invalid'`、`T3ThreadSendInput/Receipt/Result`、`T3ThreadReadInput/Receipt/Result`、`T3ThreadWaitInput/Receipt/Result`。
- `client.ts`：
  - 只读白名单仍为 `t3_project_list` / `t3_thread_list`；新增 `HANDOFF_TOOLS = { t3_thread_send, t3_thread_read, t3_thread_wait }`，`T3McpClient` 只暴露具名方法 `sendThread / readThread / waitThread`，没有 `callTool`。
  - `t3_thread_send`：校验 `threadId` / `message` / `mode ∈ auto|queue|steer|restart`；返回 `threadId`、`link`、`messageId`、`runId`、`taskId`、`status`、`delivery`。
  - `t3_thread_read`：默认 `view='messages'`，支持 `beforePosition / afterPosition / itemId / textOffset / limit` 与 `messages|activity` 结果映射、分页游标。
  - `t3_thread_wait`：默认 30s、上限 45s；返回 `status`、`timedOut`、`runId`、`link`、`next`、`resultRun`、`output`。
  - 所有错误消息经 `safeMessage`（`redactSecrets`）脱敏，HTTP 401/403 → `auth`。
- `service.ts`：`T3ReadService` 增加具名 `sendThread / readThread / waitThread`，继续复用同一配置与 client，不改既有 `listThreads / resolveTargetThread` 行为。
- `loadConfig.ts`：沿用 `loadT3McpConfigForApp` / `createT3ReadServiceForApp`；endpoint / token 仍只来自 env / runtime descriptor，无硬编码。

### 2. 纯 handoff 契约（`src/shared/handoff.ts`）

- `agentTaskUri(project, taskId)` → `tiny-todo://projects/<key>/tasks/<id>?view=agent`。
- `buildHandoffDraft` → `{ taskUri, prompt, envelope }`；`prompt` 仅包含任务标题、Task URI、可选要求与「通过 TinyTodo 写回 + 保留人工检查点」提醒；`envelope` 是 `{ version: 1, taskUri, taskId, projectId, projectRef, title, instruction, generatedAt }` 指针。
- `redactSecrets(text, secrets)`：去除已知 token、`Bearer …`、`token=…` / `authorization:…` 形式。
- `isHandoffConfirmed`：只有严格 `true` 才视为确认。
- `src/shared/uri.ts`：`TodoRouteParams` 增加 `view?: string`，URI / hash 解析与序列化支持 `?view=agent`；`ui.agentView` + `deriveTodoRoute` 保留该 query。
- `backend/assistantHandoff.ts`：
  - `handoffTargets`：从 Library 取 Task/Project，委托 T3 service 匹配候选；返回 `single` / `multiple` / 结构化错误与草稿，全程只读。
  - `sendHandoff`：`confirm !== true` 直接返回 `confirmation_required`（不请求 T3、不写审计）；确认后再次校验目标线程仍属于当前候选，再发送草稿 prompt；发送成功 / 失败写 `assistant.handoff_send` 审计（`source: 'assistant'`，含 `operator=assistant@<machine>; task=…; delivery=…` 与 `at`），不含 prompt 正文 / 标题 / token。
  - `handoffReceipt`：按需 `waitThread`，无 output 时补 `readThread` 最新消息；不自动轮询。
  - 该路径永远不调用 `applyAssistantPending` / `mutateLibrary`，不绕过 pi 写回 / 确认门禁。

### 3. 前端确认 UI（`src/components/assistant/`）

- `useAssistantHandoff.ts`：本地状态机 `idle → loading → pick/confirm → sending → sent | error`；`confirmSend(false)` / 取消只重置本地状态，不触发后端或外部副作用。
- `AssistantHandoff.tsx`：挂在 `AssistantPanel` 的快速命令与输入框之间。
  - 选择待办 + 可选要求 → 「查找 T3 线程」。
  - 多候选列出线程标题 / 状态由用户选择；唯一候选直接进入确认。
  - 确认卡展示目标线程与完整草稿，提供「复制指令」（默认动作）与「确认发送」；发送后显示投递回执、线程链接与「查看回执」。
- `AssistantPanel.tsx` 仅增加挂载（仍在 400 行预算内，`npm run check:size` 通过）。
- 翻译：`src/i18n/translations.ts` 增加 en/zh `assistant.handoff.*`；`src/components/settings/AuditSettings.tsx` 的 `ACTION_LABELS` 注册 `assistant.handoff_send`，中英文审计标签同步。
- API 新增 `assistant:handoffTargets` / `assistant:handoffSend` / `assistant:handoffReceipt`（`backend/api/assistant.ts`）；`scripts/backend-smoke.mjs` 处理器计数 69 → 72。

## 安全与权限

- 只读与写工具均为白名单具名方法；没有通用 MCP 调用入口。
- T3 token 只存在于解析出的 config，不进入 Library / board / 草稿 / 回执 / UI；错误文本由客户端统一脱敏后再返回与写审计。
- 未确认 / 取消：没有 `t3_thread_send`、没有审计行、没有 Library 写入。
- 发送目标必须仍在当前候选列表中；不猜、不接受无关 `threadId`。
- 不做 ACP、后台轮询、自动启动 CLI、自动改外部配置或自动 merge/push。
- 审计只含 source / operator / target / time / task id / delivery，不含 prompt、标题、正文或密钥。

## 测试（`tests/assistantHandoff.test.ts`，12 项）

- 草稿契约：Task URI `?view=agent`、envelope 指针、简明 prompt 不含 memo / notes、URI + hash 往返、`deriveTodoRoute` 保留 `view=agent`。
- token 脱敏：`redactSecrets`、401 错误、tool error、审计 detail 均不含测试 token。
- 目标匹配：唯一候选（只调用 project_list + thread_list）、多候选不猜、无匹配 / 无任务 / 鉴权错误。
- 确认与取消：`confirm` 缺失 / false 零网络调用、零审计；确认后发送草稿、回执字段、审计字段且无正文。
- 越权目标拒绝；失败发送审计与脱敏。
- 回执：`waitThread` 超时上限 45s、无 output 时补读消息；超时也带最新消息。
- 客户端白名单：`sendThread` 参数校验、`readThread` 活动视图分页、只出现 `t3_thread_read / t3_thread_wait / t3_thread_send`。

## 验证

- `npm test`：87 个测试文件、843 项全部通过（含 `npm run check:size`，130 个组件文件均 ≤ 400 行；Stage72 既有 T3 测试 17 项保留且通过）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`：通过。
- `npm run lint`：无新增错误（现有警告与本次无关；已消除新组件 `set-state-in-effect` 警告）。
- `npm run smoke:backend`：处理器数量 72 校验通过。
- 未做真实 T3 relay 联网验证：本机没有可用的 T3 MCP OAuth / bearer token；协议路径通过 mock Streamable HTTP MCP 覆盖。
