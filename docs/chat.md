# Chat 上下文引用与工作流强化（P0 + P1）

> 实现：`src/shared/chatContext.ts`（P0 引用契约）、`src/shared/chatQuote.ts` / `chatAttachments.ts` / `chatTimeline.ts` / `chatStash.ts` / `chatCommands.ts` / `chatQueue.ts`（P1）、`src/components/chat/` 下的 chips / composer / message / queue / side pane、`src/hooks/useChatContextActions.ts`、`src/store/uiSlice.ts`（`chatPrelude` / `queueChatPrelude`）。过程记录见 [`Stage/Stage64.md`](../Stage/Stage64.md) 与 [`Stage/Stage65.md`](../Stage/Stage65.md)。

Chat 支持把 **任务 / 提案 / 备忘录 / 项目** 作为**结构化上下文引用（context chip）**附在用户消息上，而不是粘贴一段死链接文本。引用会随消息进入 `ChatMessage.meta.contextRefs`，持久化进 Library 并跨设备同步；发送给 API Agent 或 pi/opencode 坐席时，后端把引用解析成一段上下文注入 prompt。

## 数据形状

```ts
type ChatContextKind = 'task' | 'proposal' | 'memo' | 'project'

interface ChatContextRef {
  kind: ChatContextKind
  id: string
  label?: string   // 显示快照（最长 120 字符）
  uri?: string     // tiny-todo:// 链接快照（最长 500，仅接受 tiny-todo://）
}

interface ChatMessageMeta {
  runId?: string
  modelId?: string
  errorCode?: string
  seat?: string
  executor?: string
  sessionId?: string
  contextRefs?: ChatContextRef[]   // 最多 8 个，按 kind:id 去重
  quotes?: ChatQuoteRef[]          // P1：最多 4 条，来自助手回复的引用 + 批注
  attachments?: ChatAttachment[]   // P1：最多 5 个，文本内容或文件元数据
  timeline?: ChatTimelineItem[]    // P1：坐席工具调用 / 审批时间线，最多 40 条
}

interface ChatQuoteRef {
  messageId: string   // 来源消息 id（点击 chip 跳回并高亮）
  text: string        // 选中文本快照（最长 2000 字符，保留换行）
  comment?: string    // 批注（最长 300 字符）
}

interface ChatAttachment {
  id: string
  name: string
  kind: 'text' | 'file'
  size: number
  content?: string    // kind=text：纯文本快照（最长 32000 字符）
}

type ChatTimelineItem =
  | { kind: 'tool'; name: string; status: 'start' | 'end' | 'error'; summary: string }
  | { kind: 'permission'; requestId?: string; title: string; message: string; decision?: 'allow' | 'deny' }
```

- 旧消息没有 `meta` / `contextRefs` 完全兼容；`normalizeChatMeta` 会清洗非法 kind、空 id、过长 label 和非 `tiny-todo://` uri。
- 引用只存快照 id/label/uri，不随实体改名变化；点击时走普通 `tiny-todo://` 路由，目标失效时给 `Unknown …` toast。

## 解析与 prompt 注入（`src/shared/chatContext.ts`）

| 函数 | 作用 |
| --- | --- |
| `chatContextRefFromUri(uri, sources)` | 复用 `parseTodoRoute`，只把 task / proposal / memo / project 转成 ref；view / area / tag / skill / unknown 返回 null |
| `consumeChatContextLinks(text, sources)` | 从粘贴文本中抽出上述链接（含 `[label](tiny-todo://…)` markdown 链接）变成 refs，余下文字保留（其他 todo 链接当普通文字保留） |
| `mergeChatContextRefs(...lists)` | 去重 + 截断到 8 项（先到先得） |
| `chatContextLabel(ref, sources)` / `chatContextUri(ref, sources)` | 显示名 / 跳转 URI（优先用快照，缺失时按当前 Library 回查） |
| `buildChatContextPromptBlock(refs, sources)` | 生成注入 prompt 的上下文块：待办（标题/项目/状态/阶段/优先级/时间/截止/备注/清单）、提案（状态/目标/进度/关联任务）、备忘录（关联待办/正文摘录）、项目（备注/未完成任务）；跳过缺失/已删除实体，总长度上限 8000 字符 |

后端接入：

- `backend/mcp/chat.ts`：`ChatSendParams` / `sendChatToAgents` 接受 `contextRefs`，`buildChatPrompt` 在「用户最新消息」之前插入「附带的上下文引用」块。
- `backend/api/chat.ts` + `src/lib/bridge.ts`：`chat:send` / `sendChat` 透传 `contextRefs`。
- `backend/api/seats.ts`：`seat:send` 接受 `contextRefs`，对 pi / opencode 坐席同样把上下文块附加到 prompt。
- `src/components/chat/useChatReply.ts`：发送时把 `contextRefs` 写入用户消息 `meta`，并传给 `sendChat` / `askSeat`；重试沿用上一条用户消息的 refs。

## Composer 与入口

- **粘贴**：`ChatComposer` 的 textarea 粘贴 `tiny-todo://` 任务/提案/备忘录/项目链接（或 markdown 形式）时，从草稿文本中移除链接并在上方生成 chip；剩余文字插回光标处。其他 todo 链接（today/area/tag/skill）保持文本。超过 8 个引用 toast 提示。
- **拖入**：任务列表行、看板卡片、提案卡设置 `draggable` + `CHAT_CONTEXT_DRAG_MIME`；拖到 composer 上成为 chip（也兼容拖动 `text/plain` 里的 todo 链接）。卡片上的普通点击/选择行为保持不变。
- **引用按钮**：
  - `TaskRow` 右键菜单 / `TaskDetail` 链接菜单：`引用到对话`（有项目进入项目 Chat 页并带任务 chip；无项目打开任务详情内的 task chat）。
  - `ProposalCard` 菜单：`引用到对话`（进入项目 Chat 页并带提案 chip）。
  - `MemoSection` 菜单：`引用到对话`（进入任务详情内 task chat 并带 memo chip）。
  - 入口统一经 `useReferenceToChat` / `referenceToChat`（hook 内用 `uiActions.openProjectChat({contextRefs})` 或 `uiActions.queueChatPrelude`）。
- **Prelude**：`ui.chatPrelude` 扩展为 `{ key, text, contextRefs? }`；`useChatThread` 按线程键消费，`text` 非空时填入草稿，`contextRefs` 并入当前线程 chips（不会清掉已有草稿）；`chatPreludeTaken` 后清空。
- **消息**：`ChatMessageItem` 在用户/Agent 消息气泡下方渲染 `ChatContextChips`（可点击跳到对应 task/proposal/memo/project）；`ChatMessageItem` 的复制/转发仍只处理正文，不破坏正文文本。

## P1 — 引用、暂存、命令与工作流

### 1. Quote / Cite + 批注

- 助手消息正文可选中文本（消息正文显式 `select-text`，覆盖应用的全局 `user-select: none`）；选中后气泡上浮出「引用」按钮。
- 点击后写入 composer 的 `quotes` chip；chip 支持编辑批注（铅笔）和移除，最多 4 条；发送时写入用户消息 `meta.quotes`，清空待发送状态。
- 消息气泡下渲染 `ChatQuoteChips`（含批注）；点击 chip 用 `data-chat-message-id` 滚回来源消息并播放高亮动画。
- 后端注入：`backend/mcp/chat.ts` 与 `backend/api/seats.ts` 用 `buildChatQuotePromptBlock` 把引用原文、来源消息 id 和批注拼进 prompt。

### 2. Prompt Stash + ↑/↓ 历史召回

- `src/shared/chatStash.ts` 定义 `ChatStashItem`（draft + contextRefs + quotes + attachments），按线程键存 `localStorage`（`todo.chat.stash.<threadKey>`，上限 20 条，设备本地）；`useChatStash` / `useChatComposer` 接入。
- 有内容时按 `⌘/Ctrl+S` 或点「暂存」保存并清空 composer；composer 为空时再次按/点弹出最近一条并恢复。按钮显示暂存数量。
- 历史召回：↑ 在草稿为空或光标在开头时回溯上一条用户消息，↓ 向后走，走完回到空草稿；`stepPromptHistory` 纯函数负责边界。

### 3. @ 提及新增 proposal 分组

- `src/lib/mentions.ts` 增加 `proposal` 分组，插入 `[标题](tiny-todo://projects/<project>/proposals/<id>)`，子标题显示所属项目；`useMentionMenu` / `MentionMenu` / `useChatComposer` 统一使用，任务 / 提案 / 备忘 / 项目 / Agent 五组。
- 相关文案与图标（`Lightbulb`）在 `src/i18n/translations.ts`、`src/components/mention/MentionMenu.tsx` 中维护。

### 4. Slash 命令

- `src/shared/chatCommands.ts`：`/summary`、`/next`、`/risks` 三个命令，按 `lang` 展开为本地化 prompt；输入 `/` 或前缀时 composer 显示 `ChatSlashMenu`，↑↓ 选择、Enter/Tab 展开（精确完整命令 Enter 直接发送），发送时 `useChatReply` 也会在落库前兜底展开。

### 5. Queue / Steer

- 当前轮次 `thinking`（API 轮次或坐席流式）期间发送的消息不再被丢弃，而是进入 `useChatQueue` 的 per-thread 队列；`ChatQueue` 在 composer 上方显示条数、内容，可移除或取回编辑。
- 当前轮次结束（`busy` 回落）后自动发送队首；`awaitingBusyRef` + 兜底 tick 防止并发冲队或坐席校验失败卡死。
- Steer：pi 坐席运行中可在 composer 工具栏切换「排队 / 插入」；仅 `@pi` 开头的消息且在 pi 流式期间走 `steer`，后端 `sendPi` 按 pi RPC 协议写 `{type:'prompt', streamingBehavior:'steer'}`，由 pi 在当前轮工具调用后、下一次 LLM 调用前插入（`docs/rpc-commands.md` 的 prompt）。`opencode` 暂不支持 steer，`seat:send` 显式返回错误。

### 6. 工具 / 审批时间线持久化

- `src/shared/chatTimeline.ts` 清洗工具调用与权限请求事件；`useSeatStream` 在流式期间累积 `timeline`，`done` 时写入坐席回复的 `meta.timeline`（同时保留 `meta.seat` / `sessionId`）。
- `ChatMessageItem` 用折叠的 `ChatTimeline` 渲染（工具状态图标 + 审批标题/说明/决定）；未决审批显示「待确认」。流式中的即时审批仍由 `StreamingReply` 展示 Allow/Deny。

### 7. Side chat（临时侧聊）

- `ChatSidePane` 从会话标题栏的「临时侧聊」按钮打开；消息只保存在面板本地 state，发送时带 `ephemeral: true`。
- 后端 `sendChatToAgents` 对 `ephemeral` 使用独立 `side:...` runKey，并在写库前直接返回回复，主线程 Library 不被污染；prompt 仍复用任务/项目上下文与主线程历史。
- 面板中 Agent 回复可点「加入对话」，通过 `appendDraft` 追加到主 composer 草稿（带 toast）。

### 8. 附件 / 大粘贴 / 文件上下文

- `src/shared/chatAttachments.ts`：文本附件（≤32k 字符）与文件元数据（≤512KB 的文本文件会读为文本，其他只留名称/大小），最多 5 个。
- composer 回形针按钮选择文件、拖入文件、粘贴剪贴板文件均可添加附件；粘贴纯文本超过 32,768 字符时自动转为 `pasted-text.txt` 文本附件并 toast 提示，不把大段文本塞进 textarea。
- 附件 chip 可移除，发送时写入 `meta.attachments` 并在气泡下渲染；后端 `buildChatAttachmentsPromptBlock` 把文本附件内容与文件元信息注入 prompt。仅附件/引用/上下文而没有文字时使用兜底文案发送。

## 当前边界（P1 之后）

- P2 观察/决策卡（`proposal_9f4615fd8e4b` 中的观察项）仍留在 inbox，未执行。
- Queue 为前端内存队列，不跨刷新持久化；Steer 仅 pi 坐席，opencode / API Agent 未支持。
- Side chat 仅本地临时保存，刷新即丢；不会把此前侧聊轮次作为后续侧聊的对话历史（只复用主线程与任务/项目上下文）。
- 附件只解析文本内容；二进制文件仅保存名称/大小，不读取项目磁盘文件或图片内容；文本快照有长度上限。
- Stash 是设备本地 `localStorage` 便利功能，不随 Library 跨设备同步。
- 拖拽仅在同时可见的任务列表/提案页与 composer 之间直接可用；跨页面需靠粘贴或“引用到对话”按钮。
- 消息气泡芯片点击使用 `navigateTodoLink`（同页路由），已删除目标会由现有 unknown/hidden 守卫处理；转发消息暂不复制 contextRefs / quotes / attachments 到新消息 meta。
