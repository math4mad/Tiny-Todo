# Chat 与上下文引用（Chat Context Refs）

> 实现：`src/shared/chatContext.ts`（纯契约/解析/格式化）、`src/shared/types.ts`（`ChatContextRef` / `ChatMessageMeta.contextRefs`）、`src/components/chat/ChatContextChips.tsx`、`src/components/chat/ChatComposer.tsx`、`src/components/chat/ChatMessageItem.tsx`、`src/hooks/useChatContextActions.ts`、`src/store/uiSlice.ts`（`chatPrelude` / `queueChatPrelude`）。过程记录见 [`Stage/Stage64.md`](../Stage/Stage64.md)。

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
}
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

## 当前边界（P0 范围）

- 只支持 task / proposal / memo / project 四类；Quote/Cite（选中助手文本）、Side chat、附件/文件上下文、Queue/Steer、工具/审批时间线持久化属于 P1（见 Proposals `proposal_9f4615fd8e4b`）。
- 拖拽仅在同时可见的任务列表/提案页与 composer 之间直接可用；跨页面需靠粘贴或“引用到对话”按钮（Tiny-Todo 目前单主区布局，没有 T3 的常驻线程侧栏）。
- 消息气泡芯片点击使用 `navigateTodoLink`（同页路由），已删除目标会由现有 unknown/hidden 守卫处理；转发消息暂不复制 contextRefs 到新消息 meta。
