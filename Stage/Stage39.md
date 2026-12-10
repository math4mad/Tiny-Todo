# Stage 39 — 自动开工（拖进 Doing 就有人干活）

关联：`tiny-todo://projects/tinytodo/tasks/task_ed01e2bf1812`（想法）
决定：策略默认 `confirm`；一个项目默认绑**一个**执行者但可切换；
完工进「待验收」（Stage 38），不直接 Done。

## 实现

### 1. 绑定（每个项目一个坐席）

- `src/lib/autopilot.ts`：`{ projectId → { seat, prompt } }`，存 app store
  `agents.autopilot`（坐席是本机的 CLI + 本机策略，跟着库同步没有意义）；
- 项目标题旁出现 **AUTOPILOT ○ pi / ⚡ pi**：点一下就绑定/解绑该项目的执行者；
- 绑定后旁边有 **✎**：点开编辑项目级提示词（留空 = 默认模板，✎ 变 accent 表示
  自定义了）；Esc 取消，⌘↵ / 保存落库（`setAutopilotPrompt`）。
- 提示词留空时用默认模板（读 AGENTS.MD / README / Stage/init.md → 做最小一步 →
  写备注 + `update_task` 的 commit/machine/model → 不确定就先问）。

### 2. 触发

- **拖进 Doing**（`KanbanBoard.drop`）→ `maybeStartAutopilot(taskId)`；
- 卡片右键 **Start pi on this card** 走同一条路（拖拽之外的第二入口）。

### 3. 一次运行做什么

1. 写一条 user 聊天消息（任务聊天里看得见问的是什么）；
2. 建一条 `AgentRun`（`agentName` = 坐席 id，Runs 列表里如实显示 `pi`）；
3. 用**任务 Chat 的坐席会话**发送（`seat:send`，带 `projectId` → 项目策略）；
4. 流式事件累积文本；`done` 时：写一条 agent 聊天消息（带 `meta.seat/sessionId`）、
   关闭 run（output/duration）、**把卡片交到待验收**（`taskReviewRequested`）。

### 4. 护栏

- 任务已在待验收、或已有 running 的 run、或同一项目已有 run 在跑 → 不启动；
- 项目没有本地文件夹 → 不启动；
- 失败只标红 + toast，**不自动重试**；
- 审批不代替人：`confirm` 策略下 pi 要写文件时会弹**原生确认框**
  （`tiny.dialog.confirm`，因为这条 run 不在聊天气泡里），并 toast 指向任务聊天；
- **重启恢复**：`markInterruptedRuns()` 在启动时把遗留的 `running` 标成
  `error: interrupted (app restarted)`，否则那张卡会被永远卡住。

## 验证

- `npx vitest run` 268 passed（新增 `defaultPrompt` 2 个、`setAutopilotPrompt` 3 个），
  `npx tsc -b` 与 `oxlint` 通过；
- 提示词编辑器：只改 `prompt` 不动 `seat`；`''` 保留为「用默认模板」；未绑定时
  `setAutopilotPrompt` 返回 null 且不写库（上述三条即单测覆盖）。UI 本身未做窗口
  实测（`SeatBar` 在非桌面环境返回 null，浏览器里看不到），留给下一轮真实回合一并观察；
- 真实窗口（探针项目 `/tmp/autopilot-probe`，AGENTS.MD 写明「不要改文件」）：
  - 绑定后 store 出现 `agents.autopilot = { project: { seat: "pi" } }`，头部显示 `⚡ pi`；
  - 右键 **Start pi on this card** → 卡片进 Doing、`AgentRun` 变 running、
    任务聊天出现提示词消息、`pi --mode rpc` 子进程启动；
  - 重启 app → 遗留的 running run 被标成 `interrupted (app restarted)` ✅
- **未观测到**：一次完整的「跑完 → 自动进待验收」。两次尝试都被我改代码触发的
  HMR/重启打断；拖拽手势也没能通过辅助功能驱动（HTML5 DnD 不接受合成鼠标事件）。
  收尾时探针项目、卡片、绑定都已清理。

## 待办

- 用真实项目跑一次完整回合（人工确认也能跑通）；
- 排队（同一项目多个卡片同时进来）；
- 提示词编辑器的窗口实测（数据与 UI 已就位，尚未在真实窗口里点过）；
- opencode 作为执行者同样可用（未单独验证）。
