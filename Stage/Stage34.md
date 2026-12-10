# Stage 34 — opencode 走 ACP + 坐席空闲回收

关联：Stage 31（坐席）后续清理清单的第 1、2 项。

## 1. opencode 换成 ACP

`opencode acp` 是常驻的 stdio JSON-RPC 服务。之前用的是
`opencode run --format json`（一轮一进程），拿不到权限请求、取消和切模型。

**实测协议（opencode 2.5.0，protocolVersion 1）**

| 方向 | 方法 | 说明 |
|---|---|---|
| → | `initialize` | 返回 `agentCapabilities` / `authMethods` |
| → | `session/new {cwd, mcpServers}` | → `{sessionId, configOptions(model…)}` |
| → | `session/load {sessionId, cwd, mcpServers}` | 续会话 |
| → | `session/prompt {sessionId, prompt:[{type:'text',text}]}` | → `{stopReason, usage}` |
| → | `session/cancel {sessionId}` | 中断 |
| → | `session/set_config_option {sessionId, configId:'model', value}` | 切模型（实测生效） |
| ⇠ | `session/update {update:{sessionUpdate:…}}` | `agent_message_chunk`（文本增量）、`tool_call(_update)`、`usage_update`、`session_info_update` |
| ⇠ | `session/request_permission {sessionId, toolCall, options[]}` | 选项按 `kind`：`allow_once/allow_always`、`reject_once/reject_always` |

`backend/opencodeAcp.ts`：一 thread 一进程，`Map<requestId, {allow[],reject[]}>`
保存待答权限，`respondAcpPermission()` 回
`{outcome:{outcome:'selected',optionId}}`。

**踩到的坑**：`session/load` 会把历史消息**重放**成普通的
`agent_message_chunk`，第一版把这些当成回答，于是新回复前面粘着上一轮的内容
（`OPENCODE_OKOPENCODE_OKACP_SEAT_OK`）。修法是 `current.prompting` 开关：
`session/prompt` 发出之前收到的 chunk 一律忽略。复测得到干净的 `ACP_SEAT_OK`。

## 2. 坐席空闲回收

- `reapIdleSeats(idleMs)`：pi 与 ACP 两侧都按「最后一次使用」判断；
- 主进程每 60s 调一次，空闲 15 分钟关闭子进程，会话仍在磁盘/服务端，
  下次 `--session` / `session/load` 续上；
- 关闭时会写 `todo seat: reaped N idle session(s)`。

## 3. 权限与策略

- ACP 的权限请求 → `SeatRunEvent{kind:'permission'}` → 聊天气泡里的
  允许 / 拒绝（Stage 31 已建好的 UI，不需要改动）；
- 没有人工点击时（MCP `seat_send`）默认**拒绝**，`approve:true`
  或坐席策略为 `trust` 时才放行；
- 注意：opencode **自己的权限配置**决定它何时发请求——本机默认允许 bash，
  所以那条命令没有弹窗。若要强制逐条确认，需要在 opencode 侧收紧规则。

## 验证

- `seat_send(opencode, "Reply with exactly: ACP_SEAT_OK")` → `ACP_SEAT_OK`，
  会话 `ses_da11ac37…`（与之前 `run` 路径同一条，说明 `session/load` 生效）；
- `npx vitest run` 248 passed；tsc / build / oxlint 全绿；
- `backend/opencodeAcp.ts` 的协议常量与上面的表一致（照实测写，不照文档猜）。
