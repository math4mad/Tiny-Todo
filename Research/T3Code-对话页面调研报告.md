# T3 Code 对话页面调研报告

> 对应任务：调研 T3 code 对话页面（`tiny-todo://projects/tinytodo/tasks/task_0ecdc0e97cc5`）
> 调研对象：**T3 Code (Beta) 0.1.16**（bundle id `com.t3tools.t3code`，`app.asar` 内 `t3codeCommitHash: 64fe9a63cd58`；开源仓库 `pingdotgg/t3code`，`main` 分支）
> 辅助对照：**Mini-Pi-Agents 0.2.0**（`/Users/mac/Programming/Trae-Projects/Mini-Pi-Agents`，分支 `feature/sandbox`）与 Tiny-Todo 现有 Chat / Seat / Agent 实现
> 调研日期：2026-12-16
> 性质：**只调研、写报告，不改代码**。

## 一、结论摘要（对应任务里的三个问题）

| 问题 | 结论 |
| --- | --- |
| 1. T3 Code 对话页面开源，能否直接采用这部分代码 / 依赖？ | **许可证允许借鉴/复制（T3 Code 是 MIT），但整个对话页面不能作为组件直接搬进 Tiny-Todo。** 它不是独立组件包：`ChatView` / `ChatComposer` / `MessagesTimeline` / `ChatMarkdown` 与约 5 个内部 workspace 包（`@t3tools/contracts`、`client-runtime`、`shared`、`provider-core` 等）、Effect Atom、TanStack Router、Zustand 草稿 store、RightPanel store、gt-react i18n、TipTap/ProseMirror、Legend List、Base UI 深度耦合；还要配套 T3 的 environment server / WebSocket / RPC / Electron desktopBridge。可行做法是**借鉴交互模式、重写进 Tiny-Todo 的 React+Redux+Radix/Tailwind 栈**，最多按 MIT/Apache 许可挑选很小的纯逻辑/工具库（带版权与许可声明）。 |
| 2. 能否直接把 pi agent 核心整合进来（参见 Mini-Pi-Agents）？ | **pi 核心（`@earendil-works/pi-*`）是 MIT，Mini-Pi-Agents 证明它能以 `Session` + Adapter + Redux/Redux-Saga 方式嵌入；但 Mini-Pi-Agents 是 CLI 参考应用，不是可安装的库，且依赖 Node ≥ 22.19 与 `node:fs` / `node:child_process`。Tiny-Todo 后端是 txiki.js（`tjs`）而不是 Node，当前也没有后端 npm 依赖链路，不能直接把 Node 版 pi 核心 import 进后端。** 而且 Tiny-Todo **已经有 pi 坐席（CLI `pi --mode rpc`）与 opencode ACP**、审批闸门、项目级权限、会话续跑和流式事件；近期继续走 CLI RPC 最划算。若确实要“进程内 pi 核心 + 多阶段 Planner/Executor/Reviewer + 沙箱”，可参考 Mini-Pi 的 `session/adapter.ts`、`session-saga.ts`、`tools/sandbox.ts`，以 **Node sidecar / worker** 形式接入，而不是塞进 txiki.js 后端。 |
| 3. T3 Code 的 “Custom frontend” 是什么？能否当 webview 直接整合进其他 app？ | **不能。** “Custom frontend” 是 T3 Code **桌面壳自身**的一个开发/换肤/换 fork 机制：在 `View → Use Custom Frontend…` 里填一个 Vite 开发服务器 URL 或 build 目录（含 `index.html`），T3 桌面窗口启动/切换时加载这套**整套前端**；它要求目标前端实现 T3 的 hash 路由、desktopBridge、后端地址发现等契约，并给出“只信任自己的代码、拥有桌面权限”的警告。它是“给 T3 Code 换整个前端”，不是“把 T3 Code 对话页嵌到别的 app”的 SDK；反过来把 Tiny-Todo 当 T3 custom frontend 也要重写整套 T3 前端，不可行。另有 MCP “Use T3 Code in another app” 是给外部 agent/工具连 T3，也与 UI 嵌入无关。 |

**一句话建议**：不要搬 T3 前端代码，也不要为此引入 Node 版 pi 核心；**在 Tiny-Todo 自己的 Chat 上补齐 T3 值得学的“上下文引用 + 会话工作流”**，底层继续复用现有的 pi/opencode 坐席 RPC 与 Redux 数据模型，必要时再评估 Node sidecar。

---

## 二、T3 Code 对话页面解构（0.1.16 + main 源码/打包产物）

### 2.1 页面与路由

T3 Code 的对话不是“一个弹窗”，而是一个**完整的多线程工作台**：

- 路由（TanStack Router，hash 路由）包括 `/chat`、`/chat/new`、`/chat/issues`、`/chat/pull-requests`、`/chat/linked/...`、`/threads/$environmentId/$threadId`、`/settings/*` 等；对话页由 `routes/_chat.tsx` 壳层 + `ChatView` 组成。
- 左侧线程侧栏：`Pinned / Active / Working / Settled / Snoozed / Archive`，支持分组、拖拽排序、置顶、Setttle/Snooze/Archive，跨多台机器/Environment（`docs/user/thread-sidebar.md`）。
- 线程头部 `ChatHeader`：项目面包屑 + 线程标题（可重命名）+ 线程菜单 + 右侧面板开关 + 查找。
- 中间 `ChatCanvas` + `MessagesTimeline`：虚拟化时间线（`@legendapp/list`），滚动跟随/锚定、minimap、查找匹配、加载更早历史，底部是 `ChatComposer`。
- 右侧 `RightPanelSurfaceContent`：可按 tab 打开浏览器预览、终端、Diff、PR、Issue、Subagents、Side chat、Linked thread、Files、Device 等；桌面还有 `ThreadPopoutHost` 线程弹出独立窗口。
- 线程关系：一个 thread 绑定 project / worktree / git 分支 / provider（Codex、Claude、OpenCode、Pi 等）/ model / permission mode；同一 thread 的投影（`OrchestrationV2ThreadProjection`）驱动整个时间线与 composer。

### 2.2 时间线与消息能力

从 `MessagesTimeline.tsx`、`ChatMarkdown.tsx`、`Timeline*` 组件与用户文档可见，对话中不仅是“文本气泡”：

- 用户消息、助手 Markdown、系统分隔、轮次/运行（Turn/Run）与工作日志（WorkLog）。
- 助手的**工具调用**、命令输出折叠块（`ShellCommandBlock` / `CommandOutputPanel` / `WorkLogBlock`）、文件读取结果、文件变更与 diff 汇总、checkpoint/rewind。
- **审批与追问**：`PendingApproval` / `TimelinePendingApprovalRow`（Allow/Deny/Always allow this session 等）、`Question`（`PendingUserInput`，带附件），等待用户输入的 composer 状态与持久化附件。
- **计划（ProposedPlan）**、HTML render、MCP App iframe（`McpAppFrame` 用 iframe + host bridge + 主题/尺寸/resize 协议）、媒体/图片/视频预览与下载、代码高亮（Shiki/Pierre）、表格、数学公式（KaTeX）、流程图（Mermaid）等。
- **引用与批注**：选中助手文本出现 `AssistantSelectionToolbar` / `Cite`，引用成为 composer 里的 quote/citation chip（可加批注、跳回源段落；`AssistantCitationChip`、`AssistantCitationSource`）；支持复制消息/代码/表格快照、朗读（系统语音/本地模型/云端 TTS）。
- 时间线状态：增量条目、锚点恢复（`useTimelinePositionRestore`）、向上滚动自动加载历史缺口、查找（`ThreadFindProvider`）、滚动到底按钮。

### 2.3 Composer 与“把任务/内容拷进对话框”的工作流

`ChatComposer.tsx` 单文件 **5,061 行**，是 T3 对话体验的核心：

- 编辑器：TipTap/ProseMirror（`ComposerPromptEditorTiptap`），Markdown 实时样式、列表续写/缩进、代码块行为；可关闭为纯文本。
- 触发菜单：`@` mention（模型、文件、线程、PR 等）、`/` slash commands（如 `/compact`、`/context`、`/side`、`/btw`）、模型选择器（多模型并行、effort/权限模式）。
- 发送工作流：**Queue（排队到下一轮） vs Steer（注入正在跑的轮次）**，空闲/运行中切换快捷键、停止、编辑队列里最近的消息、prompt stash（草稿 stash/恢复，最多 100 条）、方向键召回历史 prompt、`Edit from here` 回溯/回滚（`useTimelineRewind`）、发送后继续新线程等。
- 附件：最多 100 个文件/消息；图片每张 10 MiB / 80 MiB 总量，支持 HEIC/HEIF 转 JPEG、压缩；大文本粘贴（≥32 KiB 或超出消息长度）自动转为文本文件附件；文件夹拖入本机环境路径；移动端离线草稿/排队上传；语音输入/朗读。
- **结构化上下文引用（用户最感兴趣的部分）**：
  - “Copy reference” 复制线程引用/PR URL，粘贴到任意 composer 会变成**线程 chip**（不是纯文本），发送时由 runtime 解析成上下文记录（`MarkdownThreadLink`、`composerContextClipboard`、`threadContextAttachment`、`useComposerContextImport`）。
  - 侧栏线程可**拖到 composer** 上作为上下文附件（`threadContextDrop` / `composerMentionDrag` / `composerThreadImport`），导入线程 transcript 并可带多个附件槽位。
  - 上下文记录类型不止线程：终端输出、Review 评论、预览标注、Assistant citation、图片/文件、环境上下文等（`composerContextRecords.ts`、`composerContextReferences.ts`、`ComposerContextClipboardMime`），统一以 context id 在草稿/消息中保留，支持复制粘贴、撤销/恢复、附件槽位计数和发送前解析。
  - Side chat（`/side` / `/btw` / 从选中文本 “Ask in side chat”）：复用父线程的上下文/文件夹/模型/权限，结果可 `Add to chat` 或 `@` mention 回到主线程。
  - 还有 prompt links（`docs/user/prompt-links.md` 一类的 prompt 引用/链接能力，0.1.16 已包含）。

### 2.4 技术栈、体量与依赖（直接采用的现实成本）

**源码体量（从 GitHub main raw 实取，0.1.16 较接近）**：

| 文件 | 行数 | 作用 |
| --- | ---: | --- |
| `apps/web/src/components/chat/ChatComposer.tsx` | 5,061 | 富文本编辑器、附件、上下文、模型/权限、队列/steer、语音、stash 等 |
| `apps/web/src/components/chat/MessagesTimeline.tsx` | 2,435 | 虚拟化时间线、滚动锚定、审批、工具/工作日志、引用定位 |
| `apps/web/src/components/ChatMarkdown.tsx` | 615 | Markdown 渲染、文件/线程链接、MCP/媒体/Office/PDF 入口 |
| `apps/web/src/components/chat/McpAppFrame.tsx` | 568 | MCP App iframe host 协议 |
| `apps/web/src/components/chat/ChatHeader.tsx` | 454 | 线程头、重命名、菜单、查找 |
| `apps/web/src/components/chat/RightPanelSurfaceContent.tsx` | 353 | 右侧 panel 各种子面板分发 |
| `apps/web/src/components/chat/ChatComposer` 导入 | 100+ 模块 | 依赖 runtime/contracts/stores/speech/attachments 等 |

**生产打包 chunk 大小**（本机 0.1.16 `app.asar` 内 `apps/server/dist/client/assets`）：

| chunk | 原始 | gzip 约 |
| --- | ---: | ---: |
| `ChatView-….js` | 1,027,903 B（≈1.0 MB） | ≈350 KB |
| `ReadOnlyThreadTimeline-….js` | 535,698 B | ≈177 KB |
| `ChatMarkdown-….js` | 391,010 B | ≈130 KB |

**依赖面**：`apps/web/package.json` 直接依赖 **76 个 + 23 个 devDependencies**；安装包 `third-party-licenses.json` 中 495 个第三方条目（约 459 个标记 web/desktop），包括：

- React 19 / React DOM 19、TanStack Router、`@base-ui/react`、Tailwind v4、`lucide-react`；
- TipTap 3 / ProseMirror 全套、`@legendapp/list`、Shiki、`@pierre/diffs` / `@pierre/trees` / `@pierre/words`；
- Zustand、Effect + `@effect/atom-react`、`gt-react`、`dompurify`、KaTeX、Mermaid、PDF.js、Office 查看器（docx/xlsx/pptx）、SQL.js 等；
- 内部 workspace 包：`@t3tools/contracts`、`@t3tools/client-runtime`、`@t3tools/shared`、`@t3tools/provider-core`、`@t3tools/secret-*`、`@t3tools/source-control-*` 等。

许可证：仓库根 **MIT**（Copyright 2026 T3 Tools Inc.）；多数 web/desktop 依赖 MIT / ISC / Apache-2.0（如 `@pierre/*` Apache-2.0、`lucide-react` ISC），但 **服务端 Provider SDK 存在非 MIT 条目**：`@anthropic-ai/claude-agent-sdk` 为 “SEE LICENSE IN README.md”，`@cursor/sdk` 为 “SEE LICENSE IN LICENSE.md”。若只抄 UI 逻辑并保留 MIT 版权声明即可；若连带接 T3 后端/provider 适配器则要逐项审许可。

---

## 三、问题 1 结论：T3 对话页面能否直接采用？

### 3.1 法务上 vs 工程上

- **法务上**：T3 Code 是 MIT，复制/修改/分发代码需保留版权与许可声明（以及其第三方依赖声明）；小段纯函数/设计可以借鉴。T3 代码不包含商标授权，不能把 T3 品牌当作自己的产品壳。
- **工程上：不建议直接复制整个对话页面。** 原因：

| 阻碍 | 具体情况 |
| --- | --- |
| 不是独立组件包 | 内部包通过 `workspace:*` 互相引用，没有发布成可安装的 `@t3tools/chat-ui`；组件不是 props 驱动的独立 UI，而是直接读 Effect Atom / client-runtime 投影 / 全局 store。 |
| 状态模型完全不同 | T3 用 Effect Atom/命令 + TanStack Router + Zustand 草稿/面板 stores + Orchestration V2 projection；Tiny-Todo 是 Redux Toolkit + 自定义 `ui` / `entities` / `router`，消息存在 `Library.chatMessages` 并跨设备同步。直接搬 UI 需要同时搬 runtime 或写厚适配层。 |
| 后端协议不同 | 聊天依赖 T3 environment server 的 HTTP/WS/RPC、线程投影、provider adapter、审批/问题/运行队列等；Tiny-Todo 是 txiki.js 后端 + tiny API + MCP + 库同步，没有这套 orchestration V2 服务。 |
| 依赖体积与维护爆炸 | 仅 `ChatView` 一个路由块约 1 MB minified / 350 KB gzip，加上编辑器、虚拟列表、Shiki/Pierre、PDF/Office、KaTeX/Mermaid、gt-react i18n、Base UI 等依赖；Tiny-Todo 当前没有这些依赖，且要持续跟 T3 上游 0.1.x 快速迭代。 |
| 许可与品牌 | UI 代码 MIT 可抄，但若连带服务端 provider SDK（Claude Agent SDK / Cursor SDK 非 MIT、T3 品牌/gt-react 商业/翻译配置等）需要额外审查；且抄来的大组件会与 Tiny-Todo 的 400 行组件预算、Tailwind/Radix 设计体系冲突。 |

### 3.2 哪些可以“直接采用/借用”

- **小而纯的部分（MIT 许可下可移植，保留声明）**：
  - `composerSubmission.ts`（80 行，prompt 长度/阻塞校验）；
  - 上下文引用的纯逻辑（`composerContextReferences`、剪贴板/引用解析、附件槽位计数）；
  - 草稿 stash/历史召回/队列语义的纯状态设计；
  - 时间线分组、滚动锚定、审批/提问卡片的状态机与文案结构。
- **独立 npm 依赖（单独评估，不依赖 T3 workspace）**：若 Tiny-Todo 想加富文本编辑器或虚拟列表，可单独考虑 TipTap（MIT）或 `@legendapp/list`（MIT）等，但当前 `ai-elements/prompt-input` + textarea 已够用，不建议为“像 T3”就扩依赖。
- **逆向/参照**：大部分 T3 体验可以按 Tiny-Todo 现有风格（Radix + Tailwind + Redux）重写，成本远低于移植 runtime；MIT 允许这种“学思路、重写代码”的做法。

---

## 四、问题 2：把 pi agent 核心整合进 Tiny-Todo（Mini-Pi-Agents 评估）

### 4.1 Mini-Pi-Agents 是什么

- 路径：`/Users/mac/Programming/Trae-Projects/Mini-Pi-Agents`，`package.json` name `mini-pi-agents`，版本 `0.2.0`，`private: true`（无 `license` 字段，仓库内无 LICENSE 文件；属于你本地项目）；分支 `feature/sandbox`，`src/` 约 5,842 行 TS。
- 核心依赖：`@earendil-works/pi-coding-agent` / `pi-ai` / `pi-tui` **1.5.2（MIT，engines Node >=22.19.0）**、`redux` / `redux-saga`、`graphql-yoga` / `graphql-sse`（实验性远端）。当前本机安装的 `pi` CLI 是 **1.10.0**，比 Mini-Pi 锁的 1.5.2 新，注意 API/会话格式漂移。
- 提供的“核心能力”：
  - `src/session/adapter.ts`：用 `createAgentSession` 直接创建 pi Session；注册自定义 `ToolDefinition`（文件/命令工具来自 `src/tools/*`，经 `Sandbox` 执行）；`setTools` 按阶段收窄可用工具；`attachSession` 把 pi Session 事件投影成 Redux actions，`--resume` 时重放历史。
  - `src/agent/pipeline.ts` + `src/store/session-saga.ts`：一个任务一个 Session，Planner（只读）→ Executor（可写）→ Reviewer（只读+跑命令、要求 APPROVED，否则回炉最多 `maxAttempts=2`）。
  - `src/tools/sandbox.ts`：Host 模式（路径规范化/符号链接防逃逸）与 Docker 模式（无网络、内存/CPU/PID 限制、只挂工作目录）。
  - 当前只有 CLI / TUI（`@earendil-works/pi-tui`）与实验性 GraphQL coordinator/worker POC；**没有 Web/桌面 UI、审批 UI、线程列表、附件/上下文、跨设备同步、多用户/鉴权**，它是“核心 agent 编排参考实现”，不是可 import 的产品库。

### 4.2 Tiny-Todo 现在已经有什么

- **坐席（Seat）不是零起点**：Stage 31/34/35 已实现
  - `backend/seatRuntime.ts`：pi 走 **长驻子进程 `pi --mode rpc`**（严格 JSONL、单 writer、`message_update` 流式 delta、`tool_execution_*`、`agent_settled` + `get_session_stats`、`extension_ui_request(confirm)`），opencode 走 **`opencode acp` 常驻 JSON-RPC**（`session/new/load/prompt/cancel`、权限请求、续会话、空闲回收）。
  - `backend/piGate.ts`：给 pi 注入审批扩展（bash/edit/write 先询问）；`read / confirm / trust` 三档 + 项目级覆盖（`src/shared/seats.ts`）。
  - 会话映射 app store（`agents.threads`），会话文件落盘；页面 `useSeatStream` 把 `seat:event` 流式渲染，结束后写一条 `chatMessages`（`meta.seat/sessionId`）；MCP `seat_send` 可外部投递任务。
- **聊天 UI 现状**：`ChatThread`（任务级 / 项目级）消息存 `Library.chatMessages` 共享同步；`ChatComposer` 基于 `ai-elements/prompt-input` + textarea，支持 `@` agent mention、模型/effort 覆盖、agent chips、停止、`chatPrelude` 单次注入（如任务卡把 `@agent complete tiny-todo://...` 放进项目聊天草稿）、动作卡（action block）、复制/转发消息、Markdown 渲染、流式回复、新消息分隔等。
- **后端运行时约束**：TinyJS 后端是 **txiki.js 26.11**，入口 `backend/main.ts`，全局 `tjs`（如 `tjs.spawn`），`package.json` **没有任何后端 Node 依赖**，`backend/tsconfig.json` 也不引用 `node_modules`；`.build/app` 由 tinyjs 打包。pi/opencode 都是外部 CLI 子进程，所以“装一个 Node 包到后端”不是当前构建形态。

### 4.3 结论与可行路线

| 路线 | 可行性 | 评价 |
| --- | --- | --- |
| A. 把 `@earendil-works/pi-coding-agent` 直接 import 进 txiki.js 后端 | **不推荐/现实不可行** | pi 包 engines Node ≥22.19，依赖 Node 内置/原生产链（`cross-spawn`、`proper-lockfile`、`@silvia-odwyer/photon-node`、`quickjs-wasi` 等）以及 Node 的 fs/child_process 语义；txiki.js 不是 Node，后端目前不打包 npm 依赖。硬接等于给 TinyJS 加 Node 兼容层/打包器，风险高且不是当前架构。 |
| B. 直接采用 Mini-Pi-Agents 作为核心运行时 | **不能整包直接用** | 私有 CLI 应用，只有 TUI/CLI，没有 Tiny-Todo 需要的流式事件/API/审批/会话映射；依赖 Node 22.19，且 pi 版本（1.5.2 vs 本机 1.10.0）已落后；GraphQL/remote 还是 POC/legacy 路径。 |
| C. **Node sidecar 封装 pi Session**（参考 Mini-Pi 代码） | **可行但要加运行时** | 若必须进程内工具/多阶段流水线/自定义沙箱：起一个 Node ≥22.19 的子进程（或用现有 pi CLI 的扩展机制），内部复用 `session/adapter.ts` + `session-saga.ts` + `tools/sandbox.ts`，以 JSONL/stdio（像现有 pi RPC）或本地 HTTP 暴露给 txiki 后端。需要决定桌面 app 是否捆绑 Node runtime / 依赖用户 Node，增加分发体积与测试面。 |
| D. **继续用现有 CLI 坐席 RPC（推荐近期）** | **已落地、最稳** | 保留 `seatRuntime` 的 pi/opencode 适配，用它做工具执行、审批、会话续跑；需要多阶段/自动返工时，在 Tiny-Todo 侧编排对同一 pi session 的多轮 prompt（可借鉴 Mini-Pi 的阶段 prompt/权限矩阵），或写 pi extension/custom tool 实现应用内动作；不改运行时。 |

**建议**：Q2 的答案是“**pi 核心可以整合，但不建议整包搬 Mini-Pi；先复用已有 pi RPC 坐席 + 学习 Mini-Pi 的多阶段/沙箱设计；若将来要做进程内 SDK，再以 Node sidecar 形式引入**”。同时把**对话 UI 与上下文工作流**作为更直接的收益点（见第六节）。

---

## 五、问题 3：T3 Code “Custom frontend” 是什么？能否当 webview 整合进其他 app？

### 5.1 官方定义与机制（`docs/user/custom-frontends.md`、`apps/desktop/src/window/DesktopFrontendPages.ts`）

- 入口：桌面 app 菜单 **View → Use Custom Frontend…**；Windows/Linux 先按 Alt 显示菜单。另有 **View → Restore Bundled Frontend**。
- 输入：
  - **开发服务器 URL**：例如 T3 Code checkout 里 `vp run dev:web` 启动的 Vite 地址（要求该 checkout 带 T3 的 Vite 插件，便于热更新）；
  - **构建目录路径**：包含 `index.html` 的 build 目录（如 `apps/web/dist`），桌面 app 会监听目录变化并自动重载。
- 作用：**用自定义的 T3 Code 前端整套替换桌面 app 当前加载的前端页面**；窗口会重载，但 T3 的 servers / 正在跑的 agents / 连接与偏好保持工作。
- 安全模型：选择时显示警告 “Only use code you trust.”——custom frontend 继承桌面权限，能读取对话、访问已连接 environments、以你的权限执行命令；未来的代码改动也生效。开发服务器跨 Tailscale/LAN 还有指纹核对；CSP 把 picker 表单 action 限制在 `https://frontend-picker.invalid`。
- 兼容要求（文档明确）：`index.html` 必须在 build 根目录；资源路径相对（`/assets/...`），桌面用 `t3code://app` 提供服务；保留 desktop hash routing（刷新线程能回到原 thread）；让 desktopBridge 注入后端地址，**不要设置 `VITE_HTTP_URL` / `VITE_WS_URL`**；新增 desktopBridge 方法必须确认已经安装的 T3 app 支持。
- 恢复：加载失败页提供 Try again / Use bundled frontend；开发服务器停了保留最后页面，恢复后自动重载；保存的 source 缺失或 identity 改变时以 bundled frontend 启动，菜单仍显示已保存来源。
- 代码层：`DesktopFrontendPages.ts` 生成 picker / unavailable HTML；主进程菜单 `use-custom-frontend` / `restore-frontend` 调用；preload 暴露 `desktopBridge.chooseCustomFrontend` / `restoreBundledFrontend`；`DesktopCustomFrontend.ts` 管理来源信任、监听、窗口加载。它是 **Electron 主进程 + 单窗口整页加载**机制。

### 5.2 它不是什么 / 能否 webview 整合

- **不是**可嵌入组件、iframe SDK、微前端容器，也不是给其他 app 加载 T3 对话页的接口；它没有“只加载聊天区域”“传入任务/提案”的能力。
- 反过来用 Tiny-Todo 作为 T3 的 custom frontend 也不行：Tiny-Todo 没有 T3 的 contracts/client-runtime、TanStack 路由、desktopBridge 方法、环境后端与 RPC/Atom 状态；要实现等于重写 T3 前端。
- 顺带区分：`UseInAnotherAppDialog.tsx`（MCP）是另一功能——生成 MCP URL 让外部 AI 客户端连接 T3 Code，不是 UI 嵌入；也不是 Custom frontend。
- **若目标是“在 Tiny-Todo 里用 T3 对话页”**：
  1. **推荐**：不搬 T3 前端，直接在 Tiny-Todo 自己的 Chat 里补齐 T3 的上下文/引用/附件/审批/时间线体验；后端继续用 pi/opencode 坐席（或 Node sidecar），这样数据、任务、提案、同步都在 Tiny-Todo 内闭环。
  2. **旁路方案（低集成）**：在 Tiny-Todo 里放一个按钮/外链，用系统浏览器或独立窗口打开 T3 Code 的 web UI（需要本机跑 T3 environment/server 并处理鉴权/网络）；这是“另一个 app 窗口”，不是内嵌对话，也无法共享 Tiny-Todo 的任务/提案上下文；iframe 还可能遇到 T3 server 的 CSP/X-Frame-Options/top-level 路由假设，不建议作为主路径。
  3. **仅当要改 T3 自身 UI**：fork T3 Code 后用 Custom frontend 在桌面 app 里实时看改动——这是该功能的本职用途，不影响 Tiny-Todo。

---

## 六、对 Tiny-Todo 对话页的改进建议（不离开 app 完成更多事）

结合任务目标（对话窗口进一步优化、把任务/proposals 拷入对话框的工作流、尽量在 app 内闭环），按投入/收益排：

### P0：先做“结构化上下文引用”，对齐 T3 最值得学的工作流

T3 的核心不是花哨气泡，而是**引用不是死文本、而是带 context id 的 chip，发送时由 backend 解析成上下文**。Tiny-Todo 已有 `tiny-todo://` URI 契约、路由、`chatPrelude` 和 `buildChatPrompt`，改动面很小：

1. **数据模型**：`ChatMessage.meta`（或新字段 `contextRefs?: ChatContextRef[]`）增加结构化引用：
   ```ts
   type ChatContextRef =
     | { kind: 'task'; id: string; label?: string }
     | { kind: 'proposal'; id: string; label?: string }
     | { kind: 'memo'; id: string; label?: string }
     | { kind: 'project'; id: string; label?: string }
   ```
   在 `normalizeChatMeta` / 同步序列化中保留；旧消息不受影响。
2. **复制/拖入 → chip**：
   - `TaskRow` / `TaskDetail` / `ProposalCard` 增加“引用到对话 / 在对话中讨论”动作（复制 `tiny-todo://` 链接或直接发送 context ref）；`CommandPalette` 支持“引用到当前线程”；
   - `ChatComposer` 粘贴 `tiny-todo://...` 或从任务/提案拖入时，解析为 chip 行（类似 T3 的 `threadContextAttachment`），支持多个 chip、删除、点击跳转；
   - 复用 `src/shared/uri.ts` 的 `parseTodoRoute` 解析 task/proposal/memo/project，未知/失效实体给出明确 toast 而不塞死引用。
3. **发送时注入上下文**：`backend/mcp/chat.ts` 的 `buildChatPrompt` 根据 `contextRefs` 从 Library 读取任务标题/状态/阶段/截止/备注/关联 memo，或 Proposal 目标/进度/子任务，格式化成清晰上下文块（类似 T3 的 `ThreadContextRecord` / `responseContextRecord`）；同时限制条数/字符数，避免 prompt 爆炸；在 `ChatMessage.meta.contextRefs` 保留快照 label。
4. **消息渲染**：`ChatMessageItem` 在消息气泡/元信息区渲染可点击 context chips（复用 `tiny-todo://` 点击路由）；转发/复制消息时可保留 markdown 链接形式。
5. **替换/扩展 `chatPrelude`**：当前 `chatPrelude` 是把一段字符串塞进草稿，适合快捷指令；增加“附带引用”的队列/数组，使任务卡/提案卡/命令面板可以一次带多个上下文，且不丢失用户手写草稿。

### P1：聊天体验补齐（按 T3 优先级）

| 能力 | T3 Code 做法 | Tiny-Todo 最小可行实现 |
| --- | --- | --- |
| 选中助手文本引用/批注 | 划选助手消息 → Cite chip → 写入 composer，可编辑批注 | `ChatMessageItem` 监听 selection，显示“引用”浮层；`ChatContextRef` 增 `kind:'quote'` + `messageId` + 文本/批注，发送时拼入 prompt；保留原文锚点 |
| 运行中求交（Queue / Steer） | 默认 Queue/Steer 可切换，正在跑时仍可输入下一条 | `useSeatStream`/`chatRuns` 已有停止与去重；加待发送队列，当前轮结束后自动发下一条（或 pi RPC steer 若支持）；每条消息状态显示 queued/steer |
| 工具/审批时间线 | 工具调用、命令输出、审批、计划、diff 以卡片/折叠块进入时间线并持久化 | `SeatRunEvent` 已有 tool/permission/error/done；把事件数组随消息存 `meta.timeline`（或独立 run events），聊天里折叠展示；审批卡片持久化（未答的重新出现） |
| Prompt 草稿/历史 | Stash 草稿+附件，↑/↓ 召回历史 prompt | 按 `chatThreadKey` 存草稿（已有 `chatPrelude`/模型 override 模式）；`Cmd/Ctrl+S` stash，↑ 召回上一条 user message；纯前端即可 |
| 附件/大段粘贴 | 文件/图片/终端输出/Review 评论/预览标注；大粘贴转附件 | 先支持文本附件/代码文件/项目内文件路径（`sandbox` 已有 workspace 约束）；图片先做预览/存储 P1 视后端成本；粘贴大文本切为文件附件 |
| Slash/`@` 命令菜单 | `/compact`、`/context`、`/side`、`/btw`，`@` 模型/文件/线程 | 在现有 `MentionMenu` 基础上增加 `@task/#proposal/@project/@memo` 分组；`/` 触发本地提示词/命令（如 `/summary`、`/tasks`） |
| Side chat | 针对当前线程开侧聊，复用父上下文，可 `Add to chat` | 任务详情/线程里加“侧聊”浮动面板（独立临时 thread，不写主 thread 历史），结果一键插入主对话草稿 |

### P2：等有真实需求再做的 T3 特性

- 独立 Thread 列表/置顶/分组/Snooze/Archive、跨机器 environments、T3 Connect/远程协作、多人 guest；
- 桌面线程 pop-out 多窗口、移动端布局、语音输入/朗读、MCP App iframe、浏览器预览/终端/Diff 右侧完整 panel；
- 多模型并行发送/多 worktree 线程、GraphQL 远端协调（Mini-Pi 的 GraphQL 也仍是实验性）。

### 架构约束提醒

- 继续以 **Redux + Library 同步** 为事实源；上下文引用、草稿、队列状态能放 Library 的跨设备同步就放（消息内容/引用），纯本机 UI 态（打开面板、滚动、输入中草稿）放 uiSlice/localStorage，避免复刻 T3 的 Effect Atom + 多 store 复杂度。
- 继续用 **pi/opencode CLI 坐席**：不要为了聊天 UI 改造去引入 Node 后端；若 P1 的 Queue/Steer 或审批时间线需要更细的 pi 事件，可通过现有 `seatRuntime.ts` RPC 事件扩展或 pi extension 实现；只有“多阶段自动返工 + 自定义沙箱工具”成为硬需求时，再按 Mini-Pi 的适配器/阶段/沙箱设计做 Node sidecar 验证。
- T3 前端代码最多作为交互与状态机参考（MIT 保留声明）；不要直接把 `ChatView` 依赖树搬进本项目。

---

## 七、源码与证据索引

| 主题 | 证据/文件 |
| --- | --- |
| T3 Code 版本与 commit | 本机 `/Applications/T3 Code (Beta).app/Contents/Resources/app.asar` 内 `package.json`：`version: 0.1.16`、`t3codeCommitHash: 64fe9a63cd58`、`license: MIT` |
| T3 对话壳与路由 | `apps/web/src/routes/_chat.tsx`、`_chat.index.tsx`、`_chat.new.tsx`、`/threads/$environmentId/$threadId`；`apps/web/src/components/ChatView.tsx`、`ChatCanvas.tsx`、`ChatHeader.tsx`、`RightPanelSurfaceContent.tsx` |
| 时间线与 Markdown | `apps/web/src/components/chat/MessagesTimeline.tsx`（2,435 行）、`Timeline*`、`ReadOnlyThreadTimeline.tsx`、`apps/web/src/components/ChatMarkdown.tsx`（615 行）、`McpAppFrame.tsx`（568 行） |
| Composer / 上下文工作流 | `apps/web/src/components/chat/ChatComposer.tsx`（5,061 行）、`useComposerContextImport.ts`（596 行）、`composerThreadImport.ts`、`composerSubmission.ts`、`composerContextReferences`/`composerContextRecords`、`threadContextDrag`、`ThreadDetailsItemsMenu.tsx`、`useComposerStash.ts` |
| T3 用户文档 | `docs/user/composer.md`（附件/队列/steer/引用/stash/回溯）、`docs/user/thread-sidebar.md`（线程/分组/复制引用/拖拽/side chat）、`docs/user/custom-frontends.md`、`docs/internals/10_web-ui.md` |
| 依赖与许可 | `apps/web/package.json`（76 prod + 23 dev）、`apps/server/package.json`、`app.asar` 内 `third-party-licenses.json`（495 条）、仓库 `LICENSE`（MIT） |
| Custom frontend 实现 | `apps/desktop/src/window/DesktopFrontendPages.ts`（picker / unavailable HTML、CSP、信任警告）；菜单 `use-custom-frontend` / `restore-frontend`；preload `desktopBridge.chooseCustomFrontend/restoreBundledFrontend`；`apps/desktop/src/app/DesktopCustomFrontend.ts`（存在于源码目录/0.1.16 bundle） |
| T3 MCP 区别 | `apps/web/src/components/mcp/UseInAnotherAppDialog.tsx`：标题 “Use T3 Code in another app (MCP)”，不是 Custom frontend |
| Mini-Pi-Agents | `/Users/mac/Programming/Trae-Projects/Mini-Pi-Agents`：`package.json`（0.2.0、private、Node >=22.19、pi 1.5.2 MIT）、`src/session/adapter.ts`、`src/store/session-saga.ts`、`src/agent/pipeline.ts`、`src/tools/sandbox.ts`、`docs/sandbox-design.md`、`README.md` |
| Tiny-Todo 现有坐席/对话 | `backend/seatRuntime.ts`（pi RPC / opencode ACP）、`backend/piGate.ts`、`backend/api/seats.ts`、`src/shared/seats.ts`、`src/shared/seatChat.ts`、`src/components/chat/ChatThread.tsx`、`ChatComposer.tsx`、`useChatThread.ts`、`useSeatStream.ts`、`useChatReply.ts`、`backend/mcp/chat.ts`、`src/shared/types.ts`（ChatMessage / ChatMessageMeta） |

### 方法与局限

- 读取了本机 0.1.16 `app.asar` 的 manifest / 前端编译 chunk / 许可清单，以及 GitHub `pingdotgg/t3code` `main` 的文档与关键源码（raw 直取；完整 git clone 因网络断开未完成）；部分大文件（如 `ChatView.tsx` 完整源码）通过导入列表/编译 chunk 推断，未逐行审阅。
- 没有启动 T3 Code 做真机 UI 截图/交互测量；T3 文档与 0.1.16 bundle 之间可能有小版本差异，以实际开发时锁定版本为准。
- 未修改 Tiny-Todo 功能代码；本报告只提供调研结论与建议。
