# Todo App Stage 3 — MCP

Branch: `Stage3-MCP`

## 目标

把 tiny-todo 变成一个可被 AI Agent 读写的本地应用：Agent 通过
[MCP](https://modelcontextprotocol.io) 看到同一份数据，创建/修改/移动/完成/删除任务，
窗口里立刻看到变化。第三阶段只做 MCP，不在 Dock 里做 UI 之外的入口。

## 架构

```
Agent (Claude Desktop / Codex / pi …)
        │  JSON-RPC over HTTP (127.0.0.1 only)
        ▼
backend/mcp.ts ── tools/resources ──► McpStore
        │                               │ read  = merge(页面最近一次保存, 磁盘)
        │                               │ write = 队列 → merge → 原子写 → push
        ▼                               ▼
   tjs.serve(7317)                todo.json (iCloud Drive)
                                        ▲
                              page (Redux) ◄── 'sync:remote'
```

- 服务跑在 tinyjs 后端（txiki.js），不经过页面，所以窗口隐藏/最小化时 Agent 依然能读写。
- `McpStore.read()` 取「页面最后一次保存 + 磁盘」的合并结果，比直接读磁盘新；
  `McpStore.write()` 复用页面保存的同一个 `enqueue` 队列、同一个
  `mergeLibraries`（逐实体 LWW）和原子写（临时文件 + rename）。
- 写完后后端 `app.push('sync:remote')`，页面 `handleRemote` 合并并刷新 UI；
  页面随后自己的 debounce 保存又会把结果写回磁盘，两条链路不会互相覆盖。

## 协议

| 端点 | 用途 |
| --- | --- |
| `POST /mcp` | streamable HTTP：JSON-RPC 进，JSON 出（支持批量、通知返回 202） |
| `GET /sse` + `POST /messages?sessionId=` | 旧版 HTTP+SSE 传输，`event: endpoint` 指向消息地址 |
| `GET /health` | 无鉴权的探活，设置面板用它确认端口 |

方法：`initialize`（协议版本协商 2025-06-18 / 2025-03-26 / 2024-11-05）、
`ping`、`tools/list`、`tools/call`、`resources/list`、`resources/read`、
`prompts/list`；未知方法返回 `-32601`。

鉴权：`Authorization: Bearer <token>`，SSE 也可以用 `?token=`（EventSource 不能设请求头）。
令牌首次启动随机生成（36 hex），存在 `app.store`（`~/Library/Application Support/com.todo.desktop/store.json`），
可在设置里重置；重置会重启服务让旧令牌立刻失效。除 `/health` 外一律 401。

绑定：`tjs.serve({ listenIp: '127.0.0.1', port: 7317 })`。端口被占用时改用随机端口，
并把实际端口写回 store；设置面板始终显示真实 URL。

## 工具

| 工具 | 说明 |
| --- | --- |
| `list_tasks` | 按 view / stage / status / project / tag / query / limit 过滤 |
| `get_task` | 单条完整信息 |
| `create_task` | 标题 + notes / when / deadline / priority / project / tags / stage，缺的标签自动创建 |
| `update_task` | 打补丁；`project: null` 回收件箱，`stage: 'done'` 等价完成 |
| `complete_task` | 完成 / 取消完成 |
| `move_task` | 看板列间移动 |
| `delete_task` | 软删除（墓碑，跨设备同步） |
| `list_projects` / `create_project` / `delete_project` | 项目；删除时其任务回到 Inbox |
| `list_tags` / `delete_tag` | 标签 |
| `board` | 四列看板 JSON |

资源：`todo://library`、`todo://board`。

语义细节：
- 日期一律 `YYYY-MM-DD` 本地日键，`when` 额外接受 `today` / `tomorrow` / `someday`；
  `deadline: null` 清空。
- `stage` 与 `status` 保持一致：`done ⇔ completed`；移到 `inbox` 会清空 project 和 when，
  给 inbox 里的卡片设了 project / when 会自动落到 `todo`。
- 工具错误（找不到 id、项目名不匹配）以 `isError: true` + 可读文本返回，Agent 可以自纠。

## 设置面板

「设置 → MCP · AI 代理」：运行状态、端点、令牌（掩码 + 复制）、重置令牌、
复制客户端 JSON 配置、调用次数与最近调用时间、总开关（`mcp.enabled` 持久化）。

## 已知边界 / 下一步

- 只有 App 运行时 MCP 才在线；未做后台常驻或 launchd 拉起。
- 未做 `resources/subscribe` 推送，Agent 需要主动读。
- 没有 stdio 传输：只支持本机 HTTP；如需 stdio，可加一个 30 行的 shim 二进制。
- 端口固定 7317（被占用则随机），后续可在设置里让用户显式指定并校验。
- 未做写入审计日志；`mcp:activity` 事件目前只驱动设置面板里的计数。

## 项目链接（project key ↔ code project）

同一次提交补上的双向通道：

- `Project.key`：稳定的 slug（默认由标题生成，可在项目对话框里改；旧库在
  `normalizeProject` 里补，`normalizeLibrary` 保证全局唯一）。URI 形式：

  ```
  tiny-todo://projects/<key>/tasks
  tiny-todo://projects/<key>/tasks/<task-id>
  ```

- 页面：项目右键「复制项目链接」、任务右键「复制链接」；`App` 监听
  `open:uri` → 切到该项目、必要时选中任务并展开详情。
- 深链接：`tinyjs.json` 的 `urlScheme: "tiny-todo"`，后端 `onOpenUrl` 先
  `activate(app)` 再把 `{ url }` 推给页面。**只有 build 出来的 .app 才会向
  LaunchServices 注册 scheme**，`tinyjs dev` 不注册。
- MCP：工具按 `id | key | 标题 | tiny-todo:// 链接` 解析项目；任务/项目返回值带
  `uri`；`resources/templates/list` 声明
  `tiny-todo://projects/{projectKey}/tasks[/{taskId}]`，`resources/read` 同时接受
  `tiny-todo://` 与 `todo://` 前缀。
- 新增 `ensure_project`（幂等）：按 key/标题匹配已有项目，缺 key 时补上，都没有才创建。
- 「初始化项目时预留项目ID」的落地：项目根放 `tiny-todo.json`
  （`projectKey`/`title`/`notes`/`area`/`color`），跑 `npm run todo:init`
  （`scripts/todo-init.mjs`）。令牌与端口从 tinyjs 的 store 读取，也可用
  `TODO_MCP_TOKEN` / `TODO_MCP_PORT` 覆盖，App 必须运行。

## 验证记录

- `node scripts/todo-init.mjs` → `Linked project tiny-todo (proj_6e3…)`
  （已存在的 TinyTodo 项目被补上 key，没有重复创建）。
- `list_projects` 返回全部项目的 key/uri；`resources/read
  tiny-todo://projects/tiny-todo/tasks` 返回该项目 3 条未完成任务。
- `create_task` 的 `project` 传 URI、`update_task` 传 `"hmdd"` 均解析成功，返回的
  `uri` 随项目变化。
- `tinyjs build` 后的 `dist/Todo.app` 中 `CFBundleURLSchemes = tiny-todo`；
  `open tiny-todo://projects/tiny-todo/tasks` 切到项目，
  `…/tasks/task_fea4e47bada8` 选中该任务并展开详情。
