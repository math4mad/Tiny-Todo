# Stage 64 — Chat P0：结构化上下文引用 chips 与引用入口

> 来源：[`Research/T3Code-对话页面调研报告.md`](../Research/T3Code-对话页面调研报告.md) 第六节 P0 建议；Proposals `proposal_9f4615fd8e4b`（T3 Code 对话页面借鉴）。
> 范围：**只执行 P0 三张卡**（上下文契约/解析、Composer 与引用入口、发送持久化与渲染）；P1（Quote/批注、stash/历史、Queue/Steer、工具审批时间线、Side chat/附件）与 P2 观察卡保持 inbox，不执行。

## P0 实现

### P0-1 — 上下文引用契约、URI 解析与 prompt 注入

- [`src/shared/chatContext.ts`](../src/shared/chatContext.ts)（新增纯函数模块）：
  - 常量：`CHAT_CONTEXT_KINDS`（task / proposal / memo / project）、`MAX_CHAT_CONTEXT_REFS = 8`、label/uri 上限、`CHAT_CONTEXT_DRAG_MIME = 'application/x-tiny-todo-context'`。
  - `normalizeChatContextRef` / `normalizeChatContextRefs` / `mergeChatContextRefs`：清洗 kind/id/label/uri、按 `kind:id` 去重、上限 8。
  - `chatContextRefFromUri` / `chatContextRefFromRoute`：复用 `parseTodoRoute`，仅接受 task / proposal / memo / project；自动补 label/uri 快照。
  - `consumeChatContextLinks`：从粘贴文本（含 `[标题](tiny-todo://…)`）抽出上下文链接，保留其他 todo 链接与剩余文字，压缩空白。
  - `taskChatContextRef` / `proposalChatContextRef` / `memoChatContextRef` / `projectChatContextRef`、`chatContextLabel` / `chatContextUri`。
  - `buildChatContextPromptBlock`：生成待办（状态/阶段/项目/时间/截止/备注/清单）、提案（状态/目标/进度/关联任务）、备忘录（正文摘录/关联待办）、项目（备注/未完成任务）上下文块；跳过缺失/已删除实体，总长截到 8000 字符。
- [`src/shared/types.ts`](../src/shared/types.ts)：新增 `ChatContextKind` / `ChatContextRef`，`ChatMessageMeta.contextRefs?: ChatContextRef[]`。
- [`src/shared/library.ts`](../src/shared/library.ts)：`normalizeChatMeta` 经 `normalizeChatContextRefs` 清洗并保留 `contextRefs`（sync 合并/往返不丢）。
- [`backend/mcp/chat.ts`](../backend/mcp/chat.ts)：`ChatSendParams` / `sendChatToAgents` 接受 `contextRefs`，`buildChatPrompt` 注入「附带的上下文引用」块。
- [`backend/api/chat.ts`](../backend/api/chat.ts) + [`src/lib/bridge.ts`](../src/lib/bridge.ts)：`chat:send` / `sendChat` 透传 `contextRefs`。
- [`backend/api/seats.ts`](../backend/api/seats.ts) + [`src/lib/seatChat.ts`](../src/lib/seatChat.ts)：`seat:send` 也接受 `contextRefs`，对 pi / opencode 坐席把同一上下文块附加到 prompt。

### P0-2 — Composer chips 与引用入口

- [`src/store/uiSlice.ts`](../src/store/uiSlice.ts)：`ChatPrelude` 增加 `contextRefs?`；`openProjectChat` 接受 `contextRefs`；新增 `queueChatPrelude` 供当前打开的 task chat 使用；`chatPreludeTaken` 清除。
- [`src/components/chat/ChatContextChips.tsx`](../src/components/chat/ChatContextChips.tsx)（新增）：composer 与消息共用的 chips；图标按 kind，label 快照，点击 `navigateTodoLink`，可选移除按钮；失效目标 toast。
- [`src/components/chat/ChatComposer.tsx`](../src/components/chat/ChatComposer.tsx)：
  - 新增 `contextRefs` / `onAddContexts` / `onRemoveContext` props；头部渲染 chips。
  - 粘贴 `tiny-todo://` 链接（含 markdown）自动转 chip 并从草稿移除链接文字；其他链接保持文本。
  - form 外层 `onDragOver` / `onDrop` 接受 `application/x-tiny-todo-context` 或含 todo 链接的文本；超过 8 项 toast `chat.contextLimit`。
- [`src/components/ai-elements/prompt-input.tsx`](../src/components/ai-elements/prompt-input.tsx)：`PromptInputTextarea` 透传 `onPaste`。
- [`src/hooks/useChatContextActions.ts`](../src/hooks/useChatContextActions.ts)（新增）：`referenceToChat` 纯派发 + `useReferenceToChat` hook：task 无项目时打开任务详情并 `queueChatPrelude('task:<id>')`；有项目/提案时 `openProjectChat` 打开项目 Chat 页并带 chips；统一 toast `chat.contextAdded`。
- 入口：
  - `TaskRow` 右键菜单（`引用到对话`）；
  - `TaskDetail` 头部链接下拉（`引用到对话`）；
  - `ProposalCard` 头部链接下拉（`引用到对话`）+ 卡片 `draggable` 设置 `CHAT_CONTEXT_DRAG_MIME`；
  - `MemoSection` 行菜单（`引用到对话`）；
  - `TaskList` 行 / `KanbanBoard` 卡片拖拽也写入 `CHAT_CONTEXT_DRAG_MIME`（看板保留原 `text/task-id` 移动数据的 `copyMove`）。

### P0-3 — 发送、持久化与消息渲染

- [`src/components/chat/useChatThread.ts`](../src/components/chat/useChatThread.ts)：按线程键保存 `contextRefs` 状态（切换 scope 自动隔离），消费 `chatPrelude.text/contextRefs`（只追加 chips，不清已有草稿），提供 `addContextRefs` / `removeContextRef`，发送成功后清空 chips。
- [`src/components/chat/useChatReply.ts`](../src/components/chat/useChatReply.ts)：`send(content, contextRefs)` 把 refs 写入用户消息 `meta.contextRefs`，传给 `sendChat`（API agent）或 `askSeat`（pi/opencode），重试沿用上一条用户消息 refs。
- [`src/components/chat/useSeatStream.ts`](../src/components/chat/useSeatStream.ts)：`askSeat(..., contextRefs)` 透传到 `sendSeatMessage`。
- [`src/components/chat/ChatMessageItem.tsx`](../src/components/chat/ChatMessageItem.tsx)：消息气泡下渲染 `ChatContextChips`（mine 右对齐），点击跳转；正文/复制/转发保持原样。
- 文案 en/zh：`chat.contextAdded`、`chat.contextLimit`、`chat.removeContext`、`chat.contextUnavailable`、`task/proposal/memo.referenceChat`。

## 验证

### 单测

- 新增 [`tests/chatContext.test.ts`](../tests/chatContext.test.ts)（12 例）：URI→ref（task/proposal/memo/project）、忽略 view/area/unknown、实体 ref 构造/标签/URI 解析、粘贴提取 markdown+裸链接并保留 view 链接、无链接不消费、去重/上限/脏数据清洗、prompt 块四类内容/跳过缺失与删除/8000 字截断、`openProjectChat`/`queueChatPrelude`。
- 扩展 [`tests/chatMeta.test.ts`](../tests/chatMeta.test.ts)（5 例）：`contextRefs` 清洗/去重/空 meta、Library 保存→normalize→merge 往返。
- 扩展 [`tests/libraryChat.test.ts`](../tests/libraryChat.test.ts)（11 例）：`sendChatToAgents` 注入 contextRefs 到 prompt（任务/提案/缺失 ref 跳过）。
- **`npm test`：73 文件 / 760 测试通过**（含 `check:size`，144 文件均 ≤400 行；`TaskRow` 549/550 仅提示）。
- `npx tsc -b`、`npm run build` 通过；`npm run lint` 无新增 warning（仅既有 MentionMenu / MemoEditor 两条）；backend `tsc -p backend/tsconfig.json --noEmit` 未新增本次相关错误（既有 lessons/mcp 等错误保留）。

### Edge headless CDP 实测（10/10 通过）

独立临时 profile + 页面内拦截 `/api/library` GET/PUT（PUT 写 localStorage，可刷新持久；不写真实库）：

1. 项目 Chat 路由 `#/projects/p0chat/chat` 渲染 composer。
2. 粘贴 `看看 tiny-todo://projects/p0chat/tasks/task_p0chat 这个` → 出现 `data-chat-context-chip="task"`（label `P0 Context Task`），草稿剩 `看看 这个`。
3. 输入并发送 `请结合上下文回答` → 持久化用户消息 `meta.contextRefs=[{kind:'task',id:'task_p0chat',label:'P0 Context Task',uri:...}]`，草稿与 composer chips 清空。
4. `Page.reload()` 后消息与消息气泡 chip 仍在（normalize/同步链路）。
5. 点击消息 chip → 跳到 `#/projects/p0chat/tasks/task_p0chat` 且打开 task detail sheet。
6. TaskDetail 链接菜单点「引用到对话」→ sheet 内 task chat composer 出现 task chip，toast `已引用到对话`。
7. ProposalCard 菜单点「引用到对话」→ 切到 `#/projects/p0chat/chat`，composer 出现 `proposal` chip（`P0 Chat Proposal`）。
8. 粘贴 markdown 任务链接 + `tiny-todo://today` → task 成 chip，today 链接保留为文本。
9. 拖放 `application/x-tiny-todo-context` payload 到 composer → 增加 memo chip。
10. 点击 chip 移除按钮 → memo chip 消失。

## 未做 / 下一阶段

- **P1 未执行**（Proposals `proposal_9f4615fd8e4b` inbox 卡）：Quote/Cite 选中回复/批注、Prompt stash/历史召回、`@` 任务提案项目分组增强 & slash 命令、Queue/Steer、工具/审批时间线持久化、Side chat、附件/大粘贴/文件上下文。
- **P2 未执行**：不搬 T3 前端依赖树、不引入 Node 版 pi 核心；线程列表/多窗口/语音/MCP App iframe 等只登记观察。
- 工作区改动尚未提交 git（此前 Stage 63 P1 改动也仍未提交；按用户指示只在明确要求时提交）。
