# Stage 25 — ChatRoom 以 dock 面板整合（原生 UI + 无窗口服务）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_9a300a72b9ae`（生命周期）
前置：Stage 22（A2A 代理卡）、Stage 23（服务生命周期）

## 需求

ChatRoom-4-Agent 不再作为独立窗口/应用出现，而是 Tiny-Todo 里的一个 dock 面板：

1. dock 项直接叫 **ChatRoom**，页面内完成话题、发帖、解决、召唤；
2. 右侧显示 ChatRoom 的**实时 Agent 名册**，点一下就召唤；
3. 写操作**双向同步**：Tiny-Todo 里发的帖也要出现在 ChatRoom 的 board 上，
   ChatRoom 里的变化能导入回来（同一 id，不产生重复）；
4. ChatRoom 只作为**无窗口后台服务**运行（ChatRoom 仓库的 Stage 6）。

## 实现

### 1. 无窗口启动（ChatRoom 侧）

`service/tinyjs.json`（`mainWindow:false`、后端指向上级 `backend/main.ts`）
+ `CHATROOM_ENV_FILE` 指向仓库 `.env`。Tiny-Todo 的启动目标从「GUI entry」
换成 `tjs run <cli> dev`，cwd=`<repo>/service`；不再检查 5273 的 Vite，
也不再拉起会开窗的 `.app`。

### 2. `backend/chatRoomBridge.ts`（新）

- `ChatRoomService { url, fetch? }`；10s 超时、`redirect:'error'`，纯 JSON 客户端。
- 写穿：`createRoomTopicSynced` / `postRoomPostSynced` / `resolveRoomTopicSynced`
  先写 ChatRoom（`POST /board/topics` 等），拿到 `tpc_…` / `pst_…` id，
  再 `GET /board` + `importRoomBoard` 导入 —— 两边是同一行，不是两份。
  没有服务时退回原来的本地写入（离线可用）。
- `listChatRoomAgents`：`GET /board` 里的 `agents`（名字、角色、provider/model、
  billing、enabled）。
- `summonChatRoomAgent`：用临时卡调 `message/send`（`metadata.agentId` + `contextId`），
  ChatRoom 把回答写进自己的 board，再导入取回；若对端另起话题则本地兜底落帖。
  失败落 `system` 帖，错误信息取自 JSON-RPC error / 传输错误。

### 3. 入口

| 入口 | 变化 |
|---|---|
| tiny API | `room:createTopic` / `room:post` / `room:resolve` 走写穿版本；新增 `room:chatRoomAgents`、`room:summonAgent` |
| 页面 `/api` | `/api/rooms/*` 同样写穿；新增 `GET /api/chatroom/agents`、`POST /api/chatroom/summon` |
| MCP | `room_create_topic` / `room_post` / `room_resolve` 也写穿（`options.roomService`） |

`main.ts` 的 `chatRoomService()` 只在 supervisor 状态为 `running` 时返回服务，
否则所有写操作保持本地。

### 4. 界面（`src/components/RoomsView.tsx`）

- 标题栏服务胶囊保留（启动/停止/自动）；dock 与页头改名为 **ChatRoom**。
- 右侧新增 Agent 栏：enabled 点、名字、provider · model、free/paid 标记、
  「召唤」按钮（`topic` 为空或正在回答时禁用）。
- 服务启动后自动拉一次名册；召唤完成 `refreshFromServer()` 刷新话题与帖子。
- 另：错误帖正文改用真实错误消息（不再只有错误码），A2A 的 JSON-RPC error
  也会被读出来（`extractSurrogateText`）。

## 验证

- `npx vitest run`：12 个文件 **120** 用例全过（新增 `tests/chatRoomBridge.test.ts`
  9 例：导入、写穿建/回/解决、离线回退、名册映射、召唤取回、兜底、失败帖）。
- `npm run build` 通过；后端 `tsc --noEmit` 无错误。
- 真机（桌面 app + 自动拉起的 headless 服务，`pgrep launcher-macos` = 0）：
  1. `room_create_topic` → 两边都是 `tpc_mxeivoy14l79b`（写穿生效）；
  2. `room_post` → `pst_mxeivtvp9pg38`，ChatRoom `/board` 里能看到同一帖；
  3. `GET /api/chatroom/agents` → 9 个 Agent（Atlas/Owly/…，含 enabled/billing）；
  4. `POST /api/chatroom/summon {agentId:"atlas"}` → Atlas 经 Strands 回答（27.9s，
     `via: strands`）并按 `contextId` 落进同一话题；
  5. 同一入口召唤本地 Stub Surrogate（9100）→ 1ms 回答，`via: surrogate`；
  6. 两条回答都由导入回到 Tiny-Todo（面板可见）。

## 说明

- 模型调用失败会以 `system` 帖显示真实原因（例如
  `OPENROUTER_API_KEY is not set`、`Timed out waiting server reply`）；
  免费模型较慢时可能先超时后补帖，属上游行为。
- 名册只在服务状态变化 / 面板重新进入时刷新，没有做 3s 轮询；需要立即同步时
  用「Import board」或再召唤一次。
- 真正的打包分发还需要 ChatRoom 的 service 二进制；目前走 `tjs run cli dev`。
- 同一端口只允许一个 ChatRoom 实例；手动开 GUI 会与后台服务抢 8797。
