# Siri 式全局 Agent 调研报告

> 关联任务：`tiny-todo://projects/tinytodo/tasks/task_10f9642f5d1b`
> 问题：仿照 macOS Siri，在 Tiny-Todo 内加一个全局 Agent 对话框 / 气泡，应该怎么做？上下文怎么处理？能做哪些与项目、任务有关的操作和指令？其他 app 有没有在做？本质仍是 Agent，但与 pi/opencode 这类项目 Agent 处理的事件不同。
> 结论：**做，而且不应该再做一个独立的“全能聊天窗口”，而是在现有 DockAgent / MCP / 执行层之上加一个「全局意图层」——短生命周期、跨项目、只操作 app 数据与视图的 Concierge Agent；长生命周期的代码/仓库工作继续交给 pi/opencode。**

---

## 一、先回答四个问题

| 问题 | 结论 |
| --- | --- |
| 应该做成什么形态？ | 先做**应用内全局悬浮入口**：`⌘J` / Dock 气泡 / 任意页面可呼出的紧凑面板，回答 + 可点击动作卡；后续再加系统级全局热键和独立 HUD 小窗。形态接近 Raycast Quick AI / Spotlight，而不是 Siri 的全系统语音助手。 |
| 和 pi agent 是什么关系？ | **同一套执行底座（模型网关、Provider/Model、计费/权限护栏、MCP 工具、运行记录），不同的 Agent 平面**。全局 Agent 处理「app 内意图与事件」：捕获、查询、整理、导航、分派；pi/opencode 处理「单项目、长任务、会改仓库」的编码工作。 |
| 上下文怎么处理？ | **自动环境上下文（当前视图/选中项/日期/语言）+ 显式引用（拖入/选中/链接，沿用 `tiny-todo://` 与 `ChatContextRef`）+ 按需工具查询**。不把整个库、聊天记录或仓库文件塞进 prompt；写入用「先给动作卡，再确认执行」。 |
| 能做哪些事？ | 4 类：**Capture**（自然语言建任务/memo/项目）、**Query**（今天/过期/项目进展/最近完成）、**Organize**（改期、加标签、移动列、完成/重开，批量前确认）、**Navigate & Delegate**（跳转页面/任务、把大任务拆解并派给项目 Agent）。 |

---

## 二、Tiny-Todo 现在已经有什么（起点比想象中高）

### 2.1 已有的全局入口

| 模块 | 能力 | 局限（离“Siri 式全局 Agent”还差什么） |
| --- | --- | --- |
| `DockAgent.tsx`（Stage 45–47） | Dock 上的常驻 Agent 图标；悬停/点击出面板；显示 autopilot 状态、当前运行卡片、完成/失败气泡；`⌘J` 打开输入框；输入一句话 → **建卡并交给项目 autopilot**；右键有「总结过期任务 / 规划明天」两个 quick command | 输入只能“建卡派单”，不能问答/改期/查询；quick command 只有 2 个硬编码；没有动作卡与确认；回答不持久；`⌘J` 仅在 app 聚焦时有效；无语音输入、无流式、无多轮 |
| `CommandPalette.tsx`（⌘K） | 全局搜索/跳转：列表、项目、任务、标签、设置、技能、房间；输入非空时可“创建任务” | 纯本地确定性匹配，没有理解与动作编排；没有 AI 回答 |
| `QuickAdd.tsx`（⌘N） | 单行快速加任务；`parseQuickAdd()` 支持 Things 风格 `#项目 @标签 !!` 和日期词 | 只做捕获，不理解上下文，不跨项目查询 |
| 任务/项目 `Chat`（`ChatThread`、`ChatComposer`、`useSeatStream`） | 持久对话、@agent、上下文 chips、引用、附件、slash 命令、队列/steer、seat 流式与权限门禁 | 绑定在 task/project 内，是“项目工作会话”，不是全局入口 |
| `CommandPalette` / `shortcuts.ts` | 页面级快捷键：`⌘K`、`⌘J`、`⌘N`、`⌘⇧N` 等 | 都是 `window` keydown，**app 未聚焦时不生效** |

### 2.2 已有的 Agent 执行层

`backend/dispatch.ts` + `backend/agentDispatch.ts`：

- OpenAI 兼容 Provider/Model 配置（`agentProviders` / `agentModels` / `agents`）；
- `dispatchAgents()` 一次请求一轮 completion，**目前没有工具调用循环（comment 明确写了 no ReAct loop）**；
- 每次调用写 `AgentRun`（可带 `taskId` / `projectId`，均可空），支援 `billingPolicy`（`strict` 时付费模型只允许 `plan/decision/review`）、错误码、超时/取消；
- `ExecutionBackend` 抽象（`pi` / `opencode` / `trae` / `agent` / `chatroom` / `model`）与 `Guardrails`（approval/concurrency/recovery）。

项目工作用的执行器：

- **seat**（`pi` / `opencode`）：长生命周期 CLI 进程，有文件/命令/代码工具、权限 gate、会话恢复、流式输出；按项目绑定在 autopilot；
- **agent**：Agent Academy 里的角色 profile（worker / reviewer / summarizer / orchestrator 等），单次网关调用；
- **MCP server**：本机 `127.0.0.1` 上的 40+ 工具（tasks / memos / projects / proposals / links / skills / chat / seats…），已经覆盖几乎所有 app 级读写操作，并且写入都走 `mutateLibrary` 单写队列。

### 2.3 TinyJS 原生能力（决定“Siri 式”边界）

| 能力 | 现状 | 对全局 Agent 的影响 |
| --- | --- | --- |
| `tiny.hotkey.register(id, combo)` | 类型已声明，**当前代码尚未使用**（现有快捷键都是页面 keydown） | 可做系统级唤起热键，但需在 backend 注册并唤醒主窗口或 HUD |
| `tiny.say(text, opts)` / `voices()` | 已有 TTS | 可做语音播报回答（可选开关，默认关） |
| 麦克风权限 `permissions.request('microphone')` | 权限名存在 | **tiny.d.ts 没有内置语音识别 / 转写 API**；要做语音输入需要 Web Speech API 探测、外部 STT 或后续 TinyJS 能力，不能当作 P0 前提 |
| `app.openWindow(id, opts)` / `tiny.win.open` | 有多窗口能力，支持 `size`、`activate:false` 等（`TinyOpenWindowOptions`） | P2 可做独立悬浮 HUD 小窗；P0 先在主窗口内做 overlay 更省事 |
| `tiny.notify` / tray | 已有通知与托盘 | 可用于主动事件气泡（到期、autopilot 完成/失败），注意静默偏好与打扰 |

---

## 三、其他 app 在做什么（可借鉴的设计）

| 产品 | 做法 | 可借鉴 | 不建议照搬 |
| --- | --- | --- | --- |
| **Apple Siri / App Intents / Spotlight** | 系统级入口（语音/热键/Spotlight），App Intents 把 app 动作声明成可被系统调度的意图，支持屏幕上下文与确认 | **意图（Intent）模型**：把“建任务/改期/完成/查询”声明成结构化动作；系统级触发 | 不要做 OS 级全屏助手或唤醒词；不做跨 app 屏幕读取 |
| **Raycast AI / Quick AI** | 全局热键唤起 launcher/紧凑浮窗；AI 可读取选中文本/剪贴板/当前应用；扩展即工具；回答是短生命周期，可一键执行动作 | 全局热键 + 轻量浮窗；**环境上下文自动带入但可见可控**；动作确认；本地命令（非 AI）优先 | 不做扩展商店 / 脚本生态；不依赖云账号 |
| **Todoist Ramble（2026-01）** | 语音/自然语言一次性倾倒 → LLM 拆成多个任务，自动识别项目、日期、时间、优先级、标签；40+ 语言；主屏/桌面快捷入口 | **自然语言捕获**是最高频、最有价值场景；解析项目/日期/优先级/标签；捕获后可编辑再落库 | 不把语音云端转写当 P0；用户不总是想说话 |
| **Todoist Assistant / Siri 集成** | 在 app 内直接操作任务（改期、过滤、创建），并提供 Siri 语音入口 | 任务类 Agent 的核心动作清单；确认后执行 | 不抄它的固定过滤器语法 |
| **Things 3 Quick Entry / Autofill** | 系统级快速输入窗口，自然语言日期；可带当前页面/邮件链接 | 极低摩擦的**键盘优先捕获**；自动附带来源上下文 | 不需要照搬它的窗口结构 |
| **Notion AI / Q&A** | workspace 级搜索问答 + 页面内 AI 侧栏，回答引用来源页面；可对当前页面执行编辑 | **回答带引用/可跳转**；按需检索而不是全量塞 prompt；当前对象上下文 | 不做大型知识库索引 / 向量库（本地库只有几百到几千实体） |
| **Linear Agent（2025–26）** | Agent 作为 workspace 成员被指派 issue，能读上下文、评论、改标签/状态；关键写操作留给人确认 | **任务/项目为单位的异步委派**；动作有审计；人机边界清晰 | 不做自动合并/自动关闭这类高权限动作 |
| **Motion / Reclaim** | 输入任务后由 AI 根据日历/优先级自动排程，并以计划变化通知用户 | “规划明天/本周”这类**计划建议**；到期主动提醒 | 不做复杂日历调度优化算法（本 app 无日历） |
| **ChatGPT / Claude 桌面端** | 全局热键/浮窗、连接器（connectors）、记忆与显式权限确认 | 记忆只存稳定偏好；破坏性操作二次确认；连接器式工具接入 | 不做屏幕录制/全盘读取；不把第三方 key 暴露到页面 |
| **Microsoft Copilot / Gemini Workspace** | 侧栏 + 当前文档上下文 + 组织权限范围 | 明确“上下文范围与权限”提示 | 企业权限模型对个人工具过重 |

**共同规律：**
1. **入口都极轻**：热键/浮窗/气泡，2 秒内能问或记；不是先打开一个聊天页面。
2. **上下文自动带、但可看见可移除**：选中项/当前页面/剪贴板/日期；而不是让用户每次重新解释“我在哪个项目”。
3. **读多写少且写要确认**：总结/查找/规划直接答；建卡/改期先给预览或可撤销。
4. **任务 app 里最高频的是 Capture**（Todoist Ramble、Things Quick Entry），其次是“今天/过期/项目进展”查询与规划。
5. **重活交给专门的执行器**：全局助手负责分派/追踪，不在对话里长时间写代码。

---

## 四、我们应该怎么做：一个 Agent 底座，两个平面

### 4.1 概念分层（直接回应“和 pi 处理的事情不同”）

| 维度 | **Global Assistant（新增）** | **Project Worker（pi / opencode，已有）** |
| --- | --- | --- |
| 目标 | app 内意图：捕获 / 查询 / 整理 / 导航 / 分派 | 单个项目 / 卡片上的长任务：改代码、跑测试、产出 |
| 作用域 | 跨项目 + 当前视图/选中项 | 绑定一个 project / task，cwd 在项目文件夹 |
| 生命周期 | 秒级到分钟级；默认无状态会话（可选保留最近几轮） | 分钟级到小时级；seat 会话可恢复（`SeatThread`） |
| 触发 | 用户：热键/气泡/⌘K/拖入；系统事件：到期、autopilot 完成/失败（可选） | 卡片进 Doing / 拖到 Dock / 任务 Chat / autopilot |
| 上下文 | UI 上下文 + 显式引用 + 按需查库 | 卡片、项目文档（AGENTS/Stage）、仓库文件、历史 run、聊天 |
| 工具 | app 级 MCP 工具（任务/memo/项目/提案/导航/分派），**默认无 shell / 文件系统** | shell、文件读写、git、测试、浏览器等 seat 自带工具 |
| 写操作 | 改的是 `Library` / 视图；批量/破坏性操作必须确认；可撤销 | 改的是仓库工作区；受 seat policy（read/confirm/trust）与 gate 控制 |
| 输出 | 面板回答 + 可点击动作卡 + 可选“保存为 memo” | task chat 回复、AgentRun、验证证据、待验收卡片 |
| 模型 | 快、便宜、支持结构化输出/工具调用的模型（可单独配置） | 编码能力强的模型 / seat 自带模型 |
| 审计 | 轻量 `AssistantTurn`（设备本地）+ 写入走 audit；可选 AgentRun `taskId:null` | `AgentRun` + 任务 chat + verification + lessons |

> **一句话：把 pi 当“工程师”，把 Global Assistant 当“前台/秘书”。** 秘书可以查/建/改 todo、拆解任务、把单子交给工程师；但她不自己进仓库改代码（除非用户明确“派给项目 Agent”）。

### 4.2 形态与入口

**P0（应用内，零新窗口）：**
- 复用/升级现有 `DockAgent` 为统一入口：Dock 图标 + 气泡；
- `⌘J` 或点击 Dock Agent 打开紧凑面板（输入框 + 上下文条 + 回答区 + 动作卡）；`⌘K` 命令面板增加「问 Agent / 记一句话」入口；
- 任何页面可用：面板固定在窗口底部/居中，不随路由切换消失；
- 状态：`idle → listening/typing → thinking → answering（可流式）→ confirm → done/error`；
- 回答区显示引用 chip（可点击跳到 task/project/memo），建卡/改期等显示动作卡（Apply / Dismiss，可一次撤销）。

**P1（上下文与多轮）：**
- 拖任务/项目/memo/提案到面板 = 显式引用；当前选中卡片/打开的项目自动进上下文条，可点击 × 移除；
- 最近 N 轮会话保留在内存或设备本地 store（不进 library，不跨设备同步；`保存为 memo` 才持久化到库）。

**P2（系统级 Siri 感）：**
- backend 用 `tiny.hotkey.register('assistant', 'cmd+shift+space' 或用户配置)` 注册全局热键（避让 `⌘Space` Spotlight），触发 `app.window('main').show()` + `push('assistant:open')`；
- 或 `app.openWindow('assistant', { page: ..., size: '520x...' , activate: true })` 做轻量 HUD 小窗（需要评估多窗口状态同步，先不急着做）；
- 语音：`tiny.say` 做可选朗读；语音输入先接系统听写/后续 TinyJS STT，不作为 P0 阻塞项。

### 4.3 上下文处理方案

分三层，按“确定性优先、可解释优先”：

#### 1) 自动环境上下文（每次请求自动组装，bounded）

纯函数 `buildAssistantContext(state, route, selection)` 生成：

```ts
interface AssistantContext {
  at: string;                 // 本地 ISO 时间 + dayKey
  locale: 'zh' | 'en';
  view: { kind: string; id?: string; filter?: ... };
  projectId?: string;         // 当前打开的项目
  selection?: { kind: 'task' | 'memo' | 'proposal' | 'project'; id: string; label: string; uri: string };
  visibleTaskIds?: string[];  // 当前视图可见任务的 id（可选，只给 id/标题摘要，不全量正文）
  recent?: { taskId: string; title: string }[]; // 可选：最近操作
  permissions: { canWrite: boolean; canDelegate: boolean };
}
```

- **只带必要信息**：当前路由、选中对象、当前项目、本地日期/语言；不把 `todo.json`、全部 320 条任务、聊天记录、provider key 放进去。
- **当前选中对象的详细信息按需展开**：选中任务时带标题/notes/checklist/deadline/tags/project；选中项目时带项目名/notes/未完成计数；选中 memo 时只带摘要（正文遵循 `memoSummary` 摘要机制，需要再通过工具取全文）。
- **敏感内容默认排除**：`chatMessages`、`agentRuns.prompt/output`、provider keys、其他项目的私有内容不自动进入上下文。
- 上下文条在 UI 上可见（`当前视图: 今天`、`选中: 任务 X`、`项目: TinyTodo`），用户可移除或切换。

#### 2) 显式上下文（用户指定）

- 复用现有 `ChatContextRef`（task / proposal / memo / project）与 `tiny-todo://` 链接解析；
- 拖拽 / @ 提及 / 粘贴 URI / 引用选中文本 → 生成 chips；
- 上限沿用 `MAX_CHAT_CONTEXT_REFS = 8`，控制 token；
- 可选“当前剪贴板/选中文本”按钮（类似 Raycast），需用户主动点，不静默读取。

#### 3) 按需工具查询（避免全量 prompt）

- 模型发工具调用（或 Phase 1 的结构化 intent），后端执行 app 级只读查询，如：
  - `list_tasks { view: 'today' | 'overdue' | 'project', project, status, tag, query, limit }`
  - `get_task`, `list_memos`, `get_memo`, `list_proposals`, `get_proposal`, `list_projects`
  - 统计类：`count_open_by_project`、`completed_between(from,to)`（P0 可先用现有 `list_tasks`/`board` 实现）
- **不要把整个 board 塞给模型**：现有 DockAgent `dockCommandPrompt` 最多取 40 条开放任务已经是一个上限；跨项目任务多时应让模型先查询/筛选，prompt 中最多带“当前视图”的摘要。
- **工具层复用**：把 `backend/mcp.ts` 内部的 `callTool(name, args)`（现在在 `createMcpServer` 闭包里）抽成可复用的 `dispatchTodoTool(name, args, ctx)` 服务模块；全局 Assistant 直接调用它，**不经过 HTTP/MCP token**，但仍走同一套读写队列与校验（与 MCP 工具保持单一行为源）。

#### 4) 会话与记忆

- **默认短会话**：最近 3–5 轮可继续追问（如“把刚才那两条改到明天”），面板关闭可清空或折叠成历史；
- **不把对话写进 library**：避免 `todo.json` / `board.json` 被临时对话污染，也不跨设备同步；可保存在本地 app store 的 `assistant.history`（限制条数/字符数），并支持“保存为 memo”成为显式持久化动作；
- **稳定偏好**：默认项目、是否朗读、是否总是先确认、允许的工具范围等放 app store / settings（host 级），不进项目历史；
- **引用留痕**：回答里用引用 chip 指向真实 `tiny-todo://` 对象，点击可跳转；模型输出必须基于工具结果，未知就说不知道，不编造任务。

### 4.4 可以做的指令 / 操作清单

按阶段给出可直接实现的动作面：

#### 阶段 0：确定性本地命令（不调用模型，零成本、毫秒级）

| 指令示例 | 动作 |
| --- | --- |
| `明天下午3点 给项目X 写周报 #工作 @planning !!` | 复用/增强 `parseQuickAdd`：解析日期/时间、项目、标签、优先级，直接建任务并给 toast + 打开选项 |
| `打开 TinyTodo`、`打开今天`、`找任务 登录` | 复用 `CommandPalette` / `navigateTodoLink` 的所有跳转 |
| `总结过期任务`、`规划明天` | 保留现有 `dockCommands` 作为快捷 prompt 模板（字面命令可本地命中） |
| 拖任务到气泡 | 将任务设为上下文，输入“改到明天 / 加标签 bug / 标为完成”等单步指令直接执行 |

#### 阶段 1：LLM 问答 + 结构化动作（单轮，有确认）

| 类别 | 指令示例 | 需要的能力 / 工具 |
| --- | --- | --- |
| **Capture** | “把‘周五前交报价单’加到项目 Acme，高优先级，拆成三条检查项” | create_task（+ checklist）；解析日期/项目/tag |
| **Query** | “今天要我做什么？”“哪些任务过期了？”“TinyTodo 这周完成了几条？”“项目 Acme 有什么卡住了（doing/review）？” | 只读 list/board/stats；引用跳转 |
| **Summarize** | “总结一下项目 TinyTodo 的当前状态”“这条调研任务的 memo 结论是什么？” | 项目/任务/提案/memo 摘要，优先摘要 + 按需取正文 |
| **Organize** | “把这三条移到明天”“把标签 #bug 的任务优先级调高”“把过期任务都改到今天” | 动作卡预览 + 确认后批量 update/move |
| **Complete** | “把‘写周报’标为完成”“重开昨天误勾的那条” | complete_task / 改 status（可撤销） |
| **Navigate** | “带我去项目 TinyTodo 的 Research 页”“打开刚建的任务” | 路由跳转 |
| **Draft** | “把刚才聊的整理成一条 memo 写到任务 X”“把这段需求写成 proposal” | create_memo / create_proposal |
| **Delegate** | “把‘重构登录页’建卡并交给 TinyTodo 的 pi”“把这张卡原样发给项目 Agent” | 建卡 + `executor: seat:pi` + 触发 autopilot；结果仍回 task chat |

#### 阶段 2：工具循环 / 主动事件（更接近 Siri）

- **多步工具循环**：模型可以连续调用只读工具再调用写工具（每步有 max steps 上限，如 6 步；只读自动执行，写操作暂停等确认）；
- **拆分 / 规划**：“把这个大目标拆成 proposal + 子任务 + 验收标准”——调用 create_proposal/create_task，展示树状动作卡；
- **主动建议（opt-in）**：到期/过期提醒气泡“要我把这 3 条排到明天吗？”；autopilot 失败气泡“要重试还是改小任务？”；遵循通知静默时段与“隐藏详情”偏好；
- **项目工作转交**：全局 Agent 不自己改代码；识别到需要仓库操作的请求时，生成一张带 dispatch prompt 的卡并交给项目绑定的 executor，后续在任务 Chat 里追踪。

#### 明确不做（默认权限边界）

- 不直接读写项目仓库、不执行 shell、不 `git push`（这些是 pi/opencode 的工作）；
- 不删除项目/批量删除任务（除非二次确认且可恢复，P2 再考虑）；
- 不读取聊天记录/agent run 作为隐式上下文；
- 不打开展示提供商 key 或 `.env`；
- 不把所有回答都自动写入 memo/chat（仅显式保存）。

### 4.5 执行架构：单轮结构化 → 工具循环

现有 `dispatchAgents` 是**单次 completion、无工具调用循环**，所以分两步走最稳：

**P0（推荐先做）：Intent + 单轮结构化输出**
1. 入口调用 `assistant:ask`（新 tiny API 或复用 `agents:dispatch` 扩展）；
2. 本地先跑确定性 router：
   - 纯本地 capture/导航/快捷命令命中 → 直接执行，不调模型；
   - 否则组装 `AssistantContext` + 当前视图摘要 + 用户输入，调用模型（复用 `chatCompletion()`，走同一 Provider 配置与计费策略；可用单独配置的 assistant model/agent）；
3. 要求模型返回结构化 JSON（或先回答文本 + 尾部 action block，可参考现有 `splitChatAction` 模式）：
```jsonc
{
  "reply": "我可以帮你把这 3 条移到明天。",
  "actions": [
    { "kind": "update_task", "id": "task_…", "patch": { "when": "2026-12-18" } }
  ],
  "needsConfirm": true
}
```
4. 前端校验白名单、权限、目标存在后渲染动作卡；用户确认 → 调 `mutateLibrary` / MCP 对应 handler 执行 → toast + 可撤销；
5. 失败降级：模型不可用/无 key 时仍保留本地 capture/导航快捷命令。

**P1：真正的工具调用循环**
- 后端新增 `backend/assistant.ts`：
  ```
  user message + context
    → model(tools 列表) → tool_calls?
    → 执行只读工具 (max 6 步) → 回填 tool result → model …
    → 写工具先返回「待确认动作」，前端确认后执行
    → 最终文本 + 引用 + action cards
  ```
- 工具 schema 来自 app 工具注册表（抽出 `dispatchTodoTool`）；模型可通过 `provider` 原生 function calling，或本地 JSON action 协议（兼容不支持 tool calls 的 OpenAI 兼容端点）；
- 每次调用仍写 `AgentRun`（`taskId: null` / `projectId: null` 已有字段）或轻量 `AssistantTurn`，便于审计/计费；`billingPolicy: strict` 下只允许免费模型或 `plan/decision` 类型（assistant 归到 `plan`/`decision` 合理）。

### 4.6 UI / 交互建议

```
            ┌──────────────────────────────────────────┐
            │  ● 当前视图: 项目 TinyTodo   ×            │
            │  ● 选中: task_eac6…（初始化冲突） ×       │
            │  ┌────────────────────────────────────┐  │
            │  │ 问点什么，或直接说“明天提醒我…”    │  │
            │  └────────────────────────────────────┘  │
            │  [今天有什么] [规划明天] [总结这个项目]  │
            │  ─────────────────────────────────────  │
            │  回答文字（可流式，引用 chip 可点击）     │
            │  ┌ 动作卡：3 条任务改到 12-18 ─────┐    │
            │  │ [应用] [取消] 可撤销              │    │
            │  └─────────────────────────────────┘    │
            └──────────────────────────────────────────┘
```

- **默认折叠为 Dock 气泡**：不工作时只显示小图标/状态点；点开或 `⌘J` 聚焦输入；`Esc` 关闭并保留最近回答可重开；
- **点击/选中即上下文**：当前打开的任务/项目自动进顶部 chips；拖拽任务到气泡 = 把该任务作为上下文；
- **回答可操作**：除了文字，尽量输出可点击动作卡/引用，不只丢一段 markdown；
- **不双开两套 Agent 入口**：建议把现有 DockAgent 的「交给它一件事」和 quick command 合并成 Global Assistant 面板，同时保留顶部 autopilot 运行状态区，避免用户面对两个 Bot；
- **快捷键**：`⌘J` 现有 dockAgent 可保持为「唤起助手」；`⌘K` 命令面板增加 assistant 入口/结果；P2 再 `tiny.hotkey` 全局唤起。

### 4.7 分阶段落地路线

| 阶段 | 内容 | 涉及文件 / 模块 | 验证 |
| --- | --- | --- | --- |
| **P0 全局文本助手** | 升级 DockAgent 为全局面板：上下文条、输入、回答、动作卡；确定性本地命令（capture/导航/快捷 prompt）不调模型；新增 `assistant:ask` 单轮结构化调用（无工具循环）；动作白名单 + 确认 | `src/shared/assistant.ts`（context/动作 schema/纯函数）；`backend/assistant.ts`；`src/components/DockAgent.tsx`（拆面板文件控制 <400 行）；`src/lib/dockCommands.ts` 扩展；`src/store/uiSlice.ts` 加 assistant 面板状态；i18n | 单测：上下文构造有界/不含敏感字段、意图解析、动作校验与确认；真实 app：⌘J 输入“明天提醒我…”建卡、问“今天有什么”回答带引用；模型无 key 时本地命令仍可用 |
| **P1 工具循环 + 会话/权限** | 抽 `dispatchTodoTool` 服务复用 MCP handlers；后端 assistant 工具循环（只读自动、写确认）；assistant 专用模型/开关设置（设备级）；最近会话本地保存；流式/停止（可复用 seat event 或 SSE）；“保存为 memo”；撤销栈与 audit | `backend/mcp.ts` 抽 dispatcher；`backend/assistant.ts`；`backend/api/assistant.ts`；`src/components/assistant/`（拆目录）；`settings` 注册分区；`shared/assistant.ts` | 工具循环单测（max steps / 只读白名单 / 写 action 不发执行直到确认）；测试批量改期确认、撤销、跨项目查询；配额/计费 strict 测试 |
| **P2 系统级与语音/主动** | `tiny.hotkey` 系统级唤起；可选独立 HUD 窗；TTS 朗读（`tiny.say`，可选）；语音 STT 调研/接入（先确认 TinyJS 或外部 STT 方案）；到期/autopilot 事件气泡（opt-in，走通知静默设置）；跨设备同步偏好（仅非敏感设置） | `backend/hotkey`/`bootstrap`；`app.openWindow` 或 overlay 路由；`shared/notifications`；TinyJS API 探测 | 全局热键权限/冲突降级；语音失败不阻塞；事件气泡遵守静默/隐藏详情；HUD 窗口多窗口同步稳定 |

---

## 五、风险与边界

1. **模型幻觉 / 误改数据**：所有写操作必须有白名单 schema + 目标存在校验 + 确认/撤销；只读查询也要在 tool result 范围内作答并带引用，不允许模型凭空编 task id。
2. **上下文泄漏与 token 爆炸**：当前库 300+ 任务、大量 memo；绝不整库序列化进 prompt；自动上下文只带视图/选中/项目摘要，其余靠工具按需取；聊天/AgentRun/prompt 默认排除。
3. **权限越界**：全局 Assistant 与 pi 的工具集必须物理隔离——Assistant 只有 app 工具，不暴露 shell/file 工具；派给项目 Agent 需沿用 project access 与 seat policy/gate。
4. **双入口混乱**：现有 DockAgent（autopilot 状态 + 建卡）与新 Assistant 面板若并存会让用户困惑；应合成一个 Dock 入口，内部区分「Ask / Hand off」。
5. **计费**：本地确定性命令不花 token；LLM 调用复用 `billingPolicy` 与模型选择；strict 策略下确保 assistant 选免费模型或允许的 taskType（plan/decision）。
6. **持久化边界**：临时对话/回答默认只存设备本地（app store），不进 `todo.json` / `board.json`，避免同步与历史快照被聊天记录污染；显式“保存为 memo”才入库。
7. **Voice 依赖**：TinyJS 目前只有 `say`（TTS）没有 STT API，语音输入作为 P2 调研项，不要把它当 P0 的验收标准。
8. **现有 `agents:dispatch` 无工具循环**：不要假设它能直接做 ReAct；P0 用单轮结构化/动作卡即可满足 80% 场景，P1 再补循环与 tool schema。

---

## 六、最终建议（一句话版）

**把现有的 DockAgent 从「Dock 上的派单输入框」升级成「应用内全局助手」：和 pi/opencode 共享模型网关、Provider、计费/权限护栏与 app 工具，但拥有独立的意图层、上下文组装器、动作确认卡和短会话存储。先做文本 + 本地确定性 capture/导航 + 单轮结构化问答 + 动作卡（P0），再做工具循环与设置（P1），最后才做系统级热键、HUD 小窗和语音/主动事件（P2）。**
