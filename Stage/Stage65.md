# Stage 65 — Chat P1：Quote / Stash / Slash / Queue / Timeline / Side chat / Attachments

对应 Proposal：`proposal_9f4615fd8e4b`「T3 Code 对话页面借鉴：上下文引用 chips 与对话工作流强化（P0 + P1/P2）」的 P1 三张卡：

- `task_b4e25464c5e3`：Quote/Cite + 批注、Prompt stash / ↑↓ 历史召回、@ 提及 proposal 分组、slash 命令。
- `task_c524be839871`：Queue/Steer（pi RPC `streamingBehavior: 'steer'`）、工具/审批时间线持久化 + 折叠渲染。
- `task_75e7a7dab817`：Side chat（ephemeral + Add to chat）、附件/大粘贴转文本文件/文件上下文。

## 实现

### 共享纯函数 / 持久化

- `src/shared/types.ts`：新增 `ChatQuoteRef`、`ChatAttachment`、`ChatTimelineItem`，扩展 `ChatMessageMeta.quotes/attachments/timeline`。
- `src/shared/chatQuote.ts`：引用归一化（逐行 trim、保留换行）、去重上限 4、`buildChatQuotePromptBlock`。
- `src/shared/chatAttachments.ts`：附件归一化、`makeTextAttachment` / `makeFileAttachment`、格式大小、prompt 块（文本内容上限、总上限）。
- `src/shared/chatTimeline.ts`：工具/审批事件清洗。
- `src/shared/chatStash.ts`：按线程的 localStorage stash（上限 20）。
- `src/shared/chatCommands.ts`：`/summary` `/next` `/risks` 本地化展开 + `stepPromptHistory`。
- `src/shared/chatQueue.ts`：队列项形状。
- `src/shared/library.ts`：`normalizeChatMeta` 清洗并保留 quotes/attachments/timeline，兼容旧消息。

### 后端

- `backend/mcp/chat.ts`：`buildChatPrompt` 注入 quotes/attachments；`ephemeral` 使用独立 runKey 且不写回主线程 Library。
- `backend/api/chat.ts` / `src/lib/bridge.ts`：`chat:send` / `sendChat` 透传 quotes/attachments/ephemeral。
- `backend/api/seats.ts` / `src/lib/seatChat.ts`：`seat:send` 透传 quotes/attachments/steer；向 pi/opencode prompt 追加引用与附件块。
- `backend/seatRuntime.ts`：`sendPi` 返回 `started | steered | rejected`；流式中 `steer` 按 pi RPC 文档发送 `{ type: 'prompt', streamingBehavior: 'steer' }`。保留并发普通发送拒绝逻辑；opencode 暂不支持 steer。

### 前端

- `ChatComposer` 重构为壳（≤400 行），新增 `useChatComposer`（粘贴/拖放/文件、slash、历史、⌘/Ctrl+S stash）、`ChatSlashMenu`、`ChatComposerSettings`（模型/effort/Queue-Steer 切换/停止）、`ChatQuoteChips`、`ChatAttachmentChips`。
- `ChatMessageItem`（≤400 行）：助手正文 `select-text` 后浮出「引用」按钮（`useQuoteSelection`），气泡下渲染引用/附件/折叠时间线；外层行带 `data-chat-message-id` 支持引用回跳。
- `useChatThread`（≤400 行）拆分 `useChatQueue`：Queue 自动 flush + 并发保护；pending quotes/attachments 状态；side chat `appendDraft`。
- `ChatThread`：标题栏「临时侧聊」开关、Queue 渲染、新 props 透传。
- `ChatQueue`、`ChatTimeline`、`ChatSidePane` 新组件；`ChatTimeline` 未决审批显示待确认。
- `src/lib/mentions.ts` + `useMentionMenu` + `MentionMenu`：五组（任务/提案/备忘/项目/Agent），新增提案组。
- `src/i18n/translations.ts`：en/zh 同步新增范围文案与 `mention.group.proposal`。
- `docs/chat.md`：补充 P1 契约、流程与边界。

## 验证

- `npm test`：74 个测试文件、769 个测试通过（新增 `tests/chatP1.test.ts`：quotes / attachments / timeline / stash / slash / history / queue / prompt 注入 / ephemeral；`tests/mentions.test.ts` 更新五组断言；`tests/seatRuntime.test.ts` 新增 pi steer 协议断言）。
- `npx tsc -b`：通过。
- `npm run check:size`：154 个组件文件均 ≤400 行（`useChatThread` 364、`ChatComposer` 322、`ChatMessageItem` 约 378）。
- `npm run lint`：无新增 warning（仅既有 MentionMenu / MemoEditor 两条）。
- `npm run build`：通过。
- Edge headless CDP（mock `/api/library`、`/api/chat/send`）7/7 通过：
  - `/su` slash 菜单展开为本地化总结 prompt；
  - `@增强` 提及菜单出现「提案 / 对话页面增强」；
  - 选中助手文本 → 引用按钮 → composer quote chip → 发送后用户消息 `meta.quotes` 持久化；
  - 大段粘贴转为 `pasted-text.txt` 文本附件 chip；
  - 暂存清空草稿、再按恢复；
  - `@agent` 慢轮次期间第二条消息进入 Queue，轮次结束后自动发送；
  - Side chat 本地回复、Add to chat 写入主草稿且不写入主线程 Library。
  - 验证过程中发现并修复：全局 `user-select: none` 导致助手消息文本无法选中，正文加 `select-text` 后通过。

## 边界 / 未做（P2 保留 inbox）

- `task_71a39b139f7f` 及报告中的 P2 观察/决策项未执行。
- Queue 不跨刷新持久化；Steer 仅 pi；Side chat 刷新即丢且不携带前序侧聊历史；附件只处理文本，二进制仅元数据；Stash 仅本地存储。
