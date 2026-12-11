# Stage 40 — 执行策略与护栏（一套抽象，五条后端）

关联：`tiny-todo://projects/tinytodo/tasks/task_3f0d85599c27`（评审改进 P3）
决定：**不**把五种传输层合成一种；只把「决策、策略、生命周期」收成一处共享模块
`src/shared/execution.ts`，传输层各自留在自己的文件里。

## 1. 梳理：现在到底有几条执行后端

| 后端 | 入口 | 传输 | 流式 | 审批门 | 会话续聊 | 选模型 | 自带工具 | 结果落地 |
|---|---|---|---|---|---|---|---|---|
| `pi` 坐席 | `backend/seatRuntime.ts` | `pi --mode rpc`，stdio JSONL | ✓ | ✓（gate 扩展） | ✓（session 文件） | ✓ | ✓ | 任务/项目聊天 |
| `opencode` 坐席 | `backend/opencodeAcp.ts` | `opencode acp`，stdio JSON-RPC | ✓ | ✓（ACP permission） | ✓（sessionId） | ✓ | ✓ | 任务/项目聊天 |
| TRAECLI | `backend/trae.ts` + `api/chat.ts` | 一次性 CLI | ✗ | ✗ | ✓（threadId） | ✗ | ✓ | 任务聊天 |
| ChatRoom A2A | `backend/rooms.ts` / `chatRoomBridge.ts` | HTTP（A2A 卡） | ✗ | ✗ | ✗ | ✗ | ✗ | 话题帖 |
| 模型网关 | `backend/modelGateway.ts` / `dispatch.ts` | OpenAI 兼容 HTTP | ✗ | ✗ | ✗ | ✓ | ✗ | `AgentRun` 行 |

两套「执行模型」：autopilot 的「一项目一坐席」（`projectId → seat`）和 Agent
Academy 的 `AgentProfile`（role + taskType + model）。两者的**问题相同**，只是
绑定的东西不同。

## 2. 收成一处的东西

`src/shared/execution.ts`（纯函数，无 React、无 IO，前后端同用）：

- **能力表** `EXECUTION_BACKENDS`：每条后端声明 `streaming / permissions /
  sessionResume / modelSelection / tools` 和结果落地位置。UI 读能力表，不再写死
  「坐席会流式、Agent 不会」。
- **护栏** `guardrailsFor({ backend, approval, projectPolicies, projectId,
  billingPolicy, queueLimit })` → `{ approval, billing, concurrency, recovery }`：
  - 审批：项目级覆盖 → 全局 → `confirm`（沿用 Stage 35 的优先级）；
    后端没有审批通道时 `enforced: false`，**不**偷偷降级成 `trust`——静默放宽
    权限正是这个抽象要防的事。
  - 并发：`singleFlightPerTask` + 每项目 1 个在跑 + 队列上限（Stage 39 的 5）。
  - 恢复：`resumeSession` 跟随后端能力；`markInterruptedOnRestart` 恒为真。
- **就绪判断** `agentBlocker()`：role/task、缺模型、模型禁用、缺 provider、付费
  策略，顺序与配置面板一致。`backend/dispatch.ts` 的 `runBlocker` 现在只是转发，
  MCP `list_agents` 与调度器不会再给出两套答案。
- **一次决策** `decideExecution(candidate, guardrails)`：先 blocker，再单飞，再
  项目并发与队列 → `start | queue | drop | skip | block`。`start` 是唯一允许开
  连接/起进程的结果。
- **生命周期**：`runPhase` / `isTerminal` / `isStaleRunning` / `interruptedPatch`
  （重启恢复那段文案只写一次）。

## 3. 接线（行为不变）

- `src/lib/autopilot.ts`：`decideAutopilot()` 保留为薄封装 → `decideAutopilotDrop()`
  → `decideExecution()`；队列上限取自 `guardrailsFor().concurrency.queueLimit`；
  遗留 `running` 行用 `isStaleRunning()` 判定，`markInterruptedRuns()` 用
  `interruptedPatch()` 落库（Stage 39 的行为逐字不变）。
- `backend/agentDispatch.ts`：每个 agent 先 `runBlocker()`，再由
  `agentDecision()`（= `decideExecution` + `guardrailsFor({backend:'agent'})`）
  决定是否真发请求；被拦下的 agent 仍然只写一条 run 行。
- `backend/dispatch.ts`：`runBlocker()` 转发 `agentBlocker()`；新增 `agentDecision()`。

## 4. 测试

- `tests/execution.test.ts`（18 个）：能力表、护栏解析（项目覆盖/默认/不可审批
  后端/计费/续聊）、决策全分支（start / block / skip×2 / queue 位置 / drop）、
  agent 拦截顺序与 strict 计费、生命周期与 `interruptedPatch`。
- 既有 `tests/autopilot.test.ts` + `tests/autopilotFlow.test.ts`（19 个）不动，
  继续锁 Stage 39 的队列与交活行为。
- `tests/seatRuntime.test.ts`（7 个）覆盖两条坐席后端的子进程与审批门。

## 5. 还没收敛（下一步）

1. ~~**传输层**三份 stdio 解析器~~ → Stage 41：抽出 `backend/lineProtocol.ts`
   （`readLines` / `readChunks` / `JsonLineWriter`），协议本身仍分开。
2. ~~**绑定模型**两套~~ → Stage 41：`src/shared/executor.ts` 的「执行者」，
   autopilot 存 `executor`（`seat:pi` / `agent:agent_x`）。
3. `trae` / `chatroom` 还没有走 `AgentRun` 行（现在是聊天消息 + 话题帖），接入后
   才能在 Runs 列表里看到全部执行历史。已开任务
   `tiny-todo://projects/tinytodo/tasks/task_a705e623f1a8`（暂不执行）。
