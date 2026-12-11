# Stage 41 — 传输层共用件 + 执行者绑定

关联：`tiny-todo://projects/tinytodo/tasks/task_3f0d85599c27`（Stage 40 收尾）
决定：协议不合并、管线合并；绑定从「坐席」升级为「执行者」。

## 1. 传输层：共用管线，不共用协议

`backend/lineProtocol.ts`（新）：

- `readLines(stream, onLine)`：字节流 → 行（LF/CRLF），EOF 时冲刷尾部残片，
  管道关闭只结束循环不抛错。pi 与 opencode 原本各有一份逐字相同的实现，现在一份。
- `readChunks(stream, sink)`：原样解码的块流，ChatRoom 子进程的日志尾巴用它
  （原来 `chatroomService.pipeTail` 自己写了一遍）。
- `JsonLineWriter`：往子进程 stdin 写「一行一个 JSON」，**串行**。pi 的
  `prompt`/`get_state`/`get_session_stats` 与 ACP 的 JSON-RPC 都靠这个顺序；
  两个 `getWriter()` 抢锁、或第二条写超过第一条，都是真 bug 的来源。管道关闭时
  释放 writer，下一次运行重新获取。

协议本身仍然分开：pi 的记录流（`message_update` / `agent_settled`）、ACP 的
JSON-RPC（`session/prompt` / `session/update` / `session/request_permission`）
各自留在 `seatRuntime.ts` / `opencodeAcp.ts`。抹平它们只会把差异藏起来。

`tests/seatRuntime.test.ts` 的 7 个集成测试直接跑在新管线上，行为未变。

## 2. 绑定：从「坐席」到「执行者」

Stage 39 的 autopilot 存的是 `{ projectId → { seat: 'pi' | 'opencode', prompt } }`，
而 Agent Academy 的 `AgentProfile` 是另一套、和项目无关。两者对项目而言是同一件
事：**一个可以交活的执行者**。

`src/shared/executor.ts`（新，纯函数）：

- `ExecutorRef` / `executorId()` / `parseExecutorId()`：`seat:pi`、`agent:agent_x`。
  kind 前缀让两类 id 不会撞。
- `executorCatalog({ seats, agents, models, providers, billingPolicy })`：坐席在前
  （带 `NO_SEAT` 标记），其后是未删除的 agent；agent 的可用性复用 Stage 40 的
  `agentBlocker()`（role/model/provider/付费），所以配置面板、MCP `list_agents`、
  调度器、autopilot 现在读的是同一套判断。
- `defaultExecutor()`：第一个能跑的执行者（坐席优先）。
- `resolveExecutor(id, catalog)`：**保留**失效绑定并给出 blocker（agent 被删、
  坐席没装），而不是静默什么都不做——失效的 autopilot 要在 UI 上可见。
- `executorCapabilities()`：转出 Stage 40 的能力表。

### autopilot 改成执行者

- 存储：`agents.autopilot` → `{ projectId → { executor, prompt } }`。
  `loadAutopilot()` 兼容旧 blob（`{ seat: 'pi' }` → `seat:pi`），无需迁移脚本。
- 运行：`maybeStartAutopilot()` 先按执行者 id 解析 backend，再走 Stage 40 的
  `guardrailsFor()` + `decideExecution()`（队列/单飞/上限逻辑一个字没改）：
  - `seat:*` → 原来的坐席路径（`seat:send` + 流式事件）；
  - `agent:*` → `agents:dispatch`（**run 行由后端写**，页面不再重复建行），
    等待返回后把 output 写成 agent 消息、把卡片交到待验收、启动队列下一张。
- `stopAutopilot()`：坐席有进程可关，agent 调用只能跑完。
- `autopilotLabel()`：`pi` / agent 的名字，给菜单和 toast 用。
- 聊天消息 meta 增加 `executor`（`seat:pi` / `agent:agent_x`），`seat` 保留给
  Stage 31 的旧消息。

### 界面

`SeatBar` 的 autopilot 行不再只列「已挂载的坐席」，而是列
`executorCatalog()` 的结果：挂载的坐席 + 库里启用的 agent。不可用的执行者置灰并
在 title 里给原因（`autopilot.blocked`，中英文都补了）。

## 3. 测试

- `tests/executor.test.ts`（11）：id 往返与非法值、目录顺序、缺坐席/缺模型/禁用/
  删除/付费拦截、`defaultExecutor`、`resolveExecutor` 保留失效绑定、能力表。
- `tests/autopilot.test.ts` +2：旧 `{ seat }` blob 迁移；agent executor 保留、
  非法 id 丢弃。
- `tests/autopilotFlow.test.ts` +2：agent 执行者走 `agents:dispatch`、页面不重复
  建 run 行、答案进聊天、卡片进待验收；被 skipped 时不交活也不卡 running。

## 4. 仍然分开的东西

- 三条传输的**协议解析**（pi 记录、ACP JSON-RPC、TRAECLI 一次性输出）。
- TRAECLI / ChatRoom 还没有写 `AgentRun` 行 —— 已开任务
  `tiny-todo://projects/tinytodo/tasks/task_a705e623f1a8`（暂不执行）。
