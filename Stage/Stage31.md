# Stage 31 — Agent 坐席：不离开 app 也能把活干完

关联任务：`tiny-todo://projects/tinytodo/tasks/task_a0e048ad6605`（想法）
方案：`tiny-todo://memos/memo_8cab1f43a5af`；S2 `task_cb9921c81602`；S3 `task_cf8e1b885ded`

## 需求（用户的想法）

1. 项目里可设「坐席」标识（标题旁），显示 CLI 状态；默认不打开，可打开；配置页选模型；
2. task 里直接 `@Agent`，走**带工具**的 CLI agent，不用无工具的 API 调用；
3. ChatRoom 代码不动；
4. task 详情里也能 @ 到；
5. Trae 先保留。

目标：**借用 pi / opencode 的上下文、系统提示词、持久化、压缩**，让用户不离开 app 完成任务。

## S1 坐席骨架

- `src/shared/seats.ts`：`SeatProbe` / `SeatState` / `seatStatus`（running / missing / login / ready）、
  `SeatPolicy`、`piArgs()` / `opencodeArgs()`（策略 → 参数的**纯函数**，可单测）；
- `backend/seats.ts`：不依赖 shell PATH 的探测（launchd 的 PATH 只有 `/usr/bin:/bin:…`），
  `--version` 5s 超时 + 强杀；deep 探测用 pi 的 `auth.json` / `opencode auth list` 判断登录；
- `tjs.api seats:info` / `seats:set`：坐席挂在 **app store**（本机，不进库、不参与 tailnet 同步）；
- `SeatBar`：项目标题旁的 chip（状态点 + 版本 + 点击就位/停用 + 刷新），任务详情同款；
- 设置 →「Agent 坐席」：版本、登录提示、模型、**权限策略三档**。

## S2 会话与 @ 路由

- `src/shared/seatChat.ts`：`parseSeatMention`（只有**开头**的 `@pi` / `@opencode` 才路由）、
  `threadKeyFor` + `threadKeyWithSeat`（`task:<id>#pi`，两种坐席各自一条会话）；
- `backend/seatRuntime.ts`：
  - **pi**：`pi --mode rpc --session-dir <data>/pi-sessions [--session <file|id>]`，
    严格 JSONL（按 `\n` 切，不碰 U+2028），单 writer + 写入串行化（并发 `getWriter()` 会抢锁）；
    `message_update` → delta、`tool_execution_*` → 工具卡片、`agent_settled` → 先取
    `get_session_stats`（拿 sessionFile）再报 done（2s 兜底），`extension_ui_request(confirm)` → 审批；
  - **opencode**：`opencode run --format json --archived [-s ses_…] [-m …]`，逐条解析
    `step_start` / `text` / `step_finish`，从事件里拿 `sessionID` 供下一轮 `-s` 续聊；
- 会话映射 `agents.threads` 存 app store；页面渲染流式气泡（**不逐 token 写库**，
  完成后才落一条 `chatMessages`，带 `meta.seat` / `meta.sessionId`）；
- MCP 新工具 `seat_send`：agent 或脚本也能把活交给坐席（默认拒绝闸门请求，`approve:true` 才放行）。

## S3 审批闸门

pi **不**逐工具询问（`docs/security.md`），所以由 app 补上：

- `backend/piGate.ts`：把一段 30 行的 pi 扩展写到 `<data>/pi-extensions/todo-gate.ts`，
  非 confirm 策略不加载；扩展在 `tool_call` 里对 bash / edit / write 调 `ctx.ui.confirm`；
- 策略：`read`（`--tools read,grep,find,ls`）/ `confirm`（加载闸门扩展）/ `trust`（都不加）；
  opencode 侧 `--auto` 只在 trust 时出现；
- 审批往返：`extension_ui_request(confirm)` → `SeatRunEvent{kind:'permission'}` →
  聊天气泡里的 **允许 / 拒绝** → `seat:respond` → `extension_ui_response{confirmed}`。

## 验证（实机，全部跑通）

```
seat_send(pi, "记住暗号 LYCHEE")            → OK，会话 01a25ee2-…
重启 app
seat_send(pi, "第二个暗号是什么？")          → **LYCHEE**（sessionPath 续上，同一 sessionId）

seat_send(opencode, "Reply OPENCODE_OK")     → OPENCODE_OK，ses_da11ac37…
seat_send(opencode, "你刚回了什么？")        → OPENCODE_OK（-s 续聊，同一 session）

seat_send(pi, "执行 echo seat-gate-ok")      → "command execution was denied"
seat_send(pi, ..., approve:true)             → **seat-gate-ok**（bash 真的执行了）
```

- `npx vitest run`：**223 passed**（`tests/seatChat.test.ts` 13 个：@ 解析、线程键、
  `piArgs` 的 resume/只读/闸门/信任、`opencodeArgs` 的 `-s` 与 `--auto`；`tests/seats.test.ts` 10 个）；
- `tsc -b`、backend tsc、`npm run build`、oxlint 全绿；app 重启后 `todo seats: pi 1.8.0 · opencode 2.5.0`。

## UI 验证（用 macOS 辅助功能驱动真实窗口）

用 `find_roots` / `observe_ui` / `act_ui` 在真实窗口里点了整套流程，发现了 3 个只有点界面才会暴露的问题：

| 现象 | 原因 | 修法 |
|---|---|---|
| 点完 chip 后两个坐席 chip **消失** | `setSeats()` 返回 `{...EMPTY}`（含 `seats: []`），调用处 `setState({...state, ...saved})` 把探测结果覆盖成空 | `setSeats` 只返回 `attached/models/policies`；调用处理只合并这三项 |
| 回复的 `meta` 存不进库（`meta= None`） | 类型加了 `seat/sessionId`，但 `normalizeChatMeta()` 只保留 `runId/modelId/errorCode` | normalize 保留新字段；新增 `tests/chatMeta.test.ts` 覆盖往返 |
| 英文界面里流式提示是中文「正在工作…」 | `chat.seatThinking` 的 en 值写成了中文 | 改回 `{{name}} is working…` |

另外把 `askSeat` 从「用缓存里的探测结果」改成**每次现取**（并区分「探测失败」），避免界面打开后切换 chip 导致的静默拒绝。

验证结果：

```
项目标题旁        pi 1.8.0 · opencode 2.5.0 两枚 chip + 刷新
点击 chip          agents.seats.attached = {proj_…: ["pi","opencode"]}
设置 → Agent 坐席  两个坐席各有 read only / ask me / act freely 三档，可切换
Chat 输入 @pi …   用户消息入库 → 气泡显示「pi is working…」→ 完成后署名 pi
库里的回复        agent | pi | META2_OK | meta={seat:"pi", sessionId:"01a25ee2-…"}
                  （与之前 MCP 用的同一 session —— 页面侧也真的在续会话）
```

## 未做（下一步）

- **opencode 的 ACP 通路**：现在是一轮一进程（`run`），不能中途打断/插话；ACP 才能拿到原生权限请求与流式中断。
- **空闲回收**：会话进程还没按空闲时间关掉（session 已落盘，关掉不丢）。
- **按项目区分的策略**：策略目前是按坐席全局，不是按项目。
- ChatRoom 未改；Trae 保留待评估。
