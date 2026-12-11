# Stage 44 — 看板上的施工反馈 + Dock 里的常驻 Agent

别名：autopilot 可见性。代码：`41ff86b`（看板条带 + 绑定进 Redux）、`Stage 44 后续`（Dock）。

## 讨论（来自卡片 `task_b47612177b9a` 的 memo）

> 「Agent 正在施工，拖动 task card 直接开工，我想 Agent 直接住在 Dock 栏里，
> 这样任务的指向性更强一点，dock 的 Agent 鼠标 hover 可显示是否在线，模型是什么。」

再读：**卡片上不需要看到「具体在改哪个文件」**，只要有「有人在干、干了多久」这种反馈就够了；
具体内容属于任务聊天。

## 实现

### 1. 看板卡片（`TaskRow` + `lib/autopilotUi.ts`）

- 跑着的卡：标题下一行 `⟳ pi 0:15 正在施工 ⏹`
  - `ui.autopilotLive[projectId] = { taskId, executor, startedAt }` 由 `lib/autopilot.ts` 在 run 开始/结束时镜像进 store；
  - 用时在卡片本地每秒 tick（`formatElapsed`），不每秒 dispatch；
  - ⏹ 直接 `stopAutopilot(projectId)`。
- 排队中的卡：`排队第 2 位`（`queuePosition`），悬停解释原因。
- 中止的卡：红字 `已中止 · 超时（300 秒没有结束）`，取自最新 `AgentRun.error`（`selectLatestRunByTask` + `failureForCard`），
  卡片离开 Doing / 交验收后自动消失。
- **不显示**工具名、命令、模型流式文本——这些留在任务聊天。

### 2. 绑定进 Redux（顺手修的老问题）

`ui.autopilotConfigs` + `setAutopilotConfigs` / `patchAutopilotConfig`；
`loadAutopilot` / `saveAutopilot` 同步 dispatch，`TaskRow` / `SeatBar` 改用 selector。
→ 绑定后卡片右键菜单立刻有「Start pi on this card」；整页刷新后项目头不再显示 `○ pi`。

### 3. Dock 常驻 Agent（`components/DockAgent.tsx`）

- Dock 最左侧一个 Agent 图标，后面是分隔线：`[🤖 | board …]`
- 待命：绿色小点；跑着：图标 accent 色 + 呼吸环 + 琥珀色状态点。
- hover 打开面板，点击钉住面板（否则面板里的按钮够不到）：
  - 待命：`● Agent 待命` / `N 个项目开着自动开工` / [智能体与模型]
  - 跑着：`⟳ pi 正在施工 1:00` / 任务标题 / 项目 · 排队 N / [打开任务] + `模型 xxx`
- 模型只在执行者是 agent（`agent:<id>`）时显示（`AgentProfile.modelId → AgentModel.label`）；坐席按自己的 CLI 配置跑，不显示模型。

## 验证

- `npx tsc -b` / `npx oxlint` 干净；`npx vitest run` **354 passed**
  - `tests/autopilotUi.test.ts`：时钟格式（含负数）、活动行、队列位次、失败行只在 Doing 显示
  - `tests/autopilotFlow.test.ts`：live 镜像只有 executor/startedAt，tool/delta 不污染；done 清条；error 留痕并在下一轮清除；绑定进 store
- 真窗口（Autopilot Sandbox）：
  - 拖 `src/format.mjs` 卡进 Doing → 卡片条 `⟳ pi 0:04 正在施工`，Dock 图标变色呼吸；
  - run 结束后卡片进 DONE，Dock 回到待命；
  - Dock 面板待命态：`Agent 待命 · 2 个项目开着自动开工 · [智能体与模型]`；
  - Dock 面板施工态：`pi 正在施工 1:00 · src/parse.mjs — 实现 parseQuery(str) · Autopilot Sandbox · [打开任务]`。

## 没做 / 后续

- **拖卡到 Dock 图标即开工**（磁吸 + 发光）：Dock 目前只显示，不接收 drop。
- 完成气泡（"✅ 做完了，点击看结果"）：现在只有右下角 toast。
- Dock 右键快捷指令库、`Cmd+Space` 直接投喂。
- 坐席的模型展示（`agents.models` 为空时无模型可显示）。
- 300 秒硬超时仍会把干完的活判 error（`task_fe51fd943e6a`）。
