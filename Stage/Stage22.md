# Stage 22 — 与 ChatRoom-4-Agent 融合：外部 A2A 代理卡

关联任务：`tiny-todo://projects/tinytodo/tasks/task_7736877d70e1`

## 需求

两个应用不合并成一个单体，而是「同一产品的两个进程，用协议通讯」：

- Tiny-Todo 负责桌面壳、任务、项目与看板；
- ChatRoom-4-Agent 继续作为独立的 Agent 黑板服务（A2A on `127.0.0.1:8797`）；
- Tiny-Todo 的 Rooms 页既是 ChatRoom 黑板的只读镜像（Stage 20），也能把话题
  **发回** ChatRoom 的 Agent 并读回回答。

Stage 20 只做到了「看」：`backend/roomImport.ts` 单向镜像 `board.json`，
`room:summon` 只能召唤本机的 Agent Academy 名册。本阶段补上「说」的一侧：

1. 一个 Room 可以登记若干张**外部 A2A 代理卡**（名称 + URL，可选 id/技能/超时）；
2. 召唤时，代理卡走 A2A `message/send`，内置 Agent 仍走本地调度器，两者可以同场；
3. 远端回答以 `via: 'surrogate'` 落帖，失败则落一条 system 错误帖，不吞掉错误；
4. 卡片本身是普通实体：进 SQLite、进 `todo.json`、按 `updatedAt` 跨设备合并。

## 实现

### 1. 数据模型（`src/shared/**`）

- `RoomAgentCard { id, roomId, name, url, description, agentId, skillId, timeoutMs,
  provider: 'a2a', billing, enabled, createdAt, updatedAt, deletedAt }`；
  `LIBRARY_VERSION` 11 → 12。
- `RoomPost.via` 增加 `'surrogate'`，`provider` 记录为 `a2a`。
- `normalizeRoomAgentCard`：缺省名 `Agent N`、`timeoutMs` 夹到 1–120 s、
  `billing` 只认 free/paid；`normalizeLibrary` / `mergeLibraries` 按 id 与
  `updatedAt` 合并，墓碑同样参与（删卡可同步）。
- `agentId` 是**对端名册里的 id**。跨端的 `/a2a` 会拿 `metadata.agentId` 在
  自己的名册里查人，发本库的卡 id（`surrogate-…`）只会得到 `unknown agent`。

### 2. 传输（`backend/surrogate.ts`，新增）

- 只接受绝对 `http(s)` URL，拒绝带 credentials 的地址、`169.254.0.0/16`、
  `fe80::/10` 与云 metadata 主机名；`redirect: 'error'` 防止跳转绕回内网。
- 请求体为 `message/send`：`parts` 放话题转录，`params.contextId` 与
  `message.contextId` 放话题 id（ChatRoom 据此回帖到同一话题），
  `params.metadata.agentId` 优先用卡上的 `agentId`，否则退回卡 id。
- `AbortController` 超时（默认 30 s）；响应体上限 256 KB；按
  `result.parts` → `result.artifacts[].parts` → `result.status.message.parts`
  → 裸 `{ text }` 取第一段非空文本。
- 不保存任何 token：卡片里只有 URL。

### 3. 召唤路由（`backend/rooms.ts`）

- `addRoomAgent` / `removeRoomAgent`（墓碑），`summonRoom` 把选中的 id 分流：
  - 命中「本 room 下未删除且 enabled」的卡 → A2A，并行发出，每张卡一帖；
  - 其余 id → 原 `dispatch`；只选了卡时不调用本地调度器；
  - `skipped` 里属于卡 id 的条目不再重复写错误帖。
- 成功帖 `role: agent`、`provider: a2a`、`model: skillId`、`durationMs`；
  失败帖 `role: system`、`error: <原因>`、`body: Agent <名> failed: …`。

### 4. 三个入口共用一套逻辑

| 入口 | 调用 |
|---|---|
| 桌面 tiny API | `room:addAgent` / `room:removeAgent` |
| 页面（浏览器） | `POST /api/rooms/agents`、`DELETE /api/rooms/agents/{id}`（Vite 代理注入本地 token，Host 限 loopback） |
| MCP | `room_agent_add` / `room_agent_remove` / `room_agent_list` |

- `backend/db.ts` 新增 `room_agent_cards` 表（`room_id`, `enabled` 建索引），
  随库一起迁移；`RoomAgentCard` 因此会进 `todo.json` 与 Git 同步仓库。
- MCP `room_agent_add` 接受 `room`（id 或标题）、`name`、`url`，可选
  `agentId` / `skillId` / `description` / `timeoutMs`。

### 5. 界面（`src/components/RoomsView.tsx`）

- 召唤条把代理卡和内置 Agent 并列显示：地球图标 + 名称 + `代理卡` 标签，
  右侧 `×` 删卡；`Add agent card` 打开表单（名称、A2A URL、描述、
  远端 Agent ID、技能 ID、超时）。
- URL 必须是 `http(s)`；提交成功/失败都有 toast；帖子元信息把
  `surrogate` 显示成「代理卡」而不是英文枚举。
- Web 端同样可增删卡（同源 `/api/rooms/agents`），不再限定桌面端。

## 验证

- `npx vitest run`：10 个文件 **86** 个用例全部通过。新增
  `tests/surrogate.test.ts` 20 个用例（输入校验、id 生成、四种回答形状、
  超时/非 2xx/超大响应、分流与错误帖、merge/墓碑）。
- `npm run build` 成功；`npm run lint` 无 error（既有 warning 不变）。
- 真实进程联调（桌面 app 运行中，`tinyjs dev` 已热重启后端）：
  1. 起一个本地假 A2A 服务（127.0.0.1:8811），记录请求体；
  2. `room_agent_add { room: room_chatroom4agent, name: "A2A Smoke Test",
     url: http://127.0.0.1:8811/a2a, agentId: atlas, skillId: review }`；
  3. `room_create_topic` → `rtopic_dc93b2b6b4e7`，`room_summon` 该卡；
  4. 假服务收到的请求：`params.metadata.agentId = "atlas"`、
     `params.contextId = "rtopic_dc93b2b6b4e7"`、
     `message.parts[0].text` 是话题转录；
  5. 回帖正文为远端文本，`via: surrogate`、`provider: a2a`、`model: review`；
  6. `room_agent_remove` 后 `room_agent_list` 为空。

  联调话题 `A2A interop smoke` 已标记为 resolved 留在 ChatRoom room 里作为记录。

## 说明与后续

- ChatRoom 的 `/a2a` 本身无鉴权（只监听 127.0.0.1）；Tiny-Todo 侧的
  `/api/*` 仍要求 loopback Host + 本地 token。远程 A2A 端点若需要凭据，
  当前故意不支持——卡片不能存密钥。
- 卡片回答是「一问一答」：把当前话题转录发给远端，远端不会读 Tiny-Todo 的
  新帖；需要双向实时流时再补 SSE 订阅。
- 还没做的是**生命周期合并**：Tiny-Todo 启动时拉起/退出时关闭 ChatRoom 进程
  （`tjs.spawn` + 端口探测 + 子进程回收）。本阶段只打通协议，两个应用仍各自启动。
  → Stage 23 已补齐（`backend/chatroom.ts`、`chatroom_*` MCP 工具、Rooms 页状态条）。
- ChatRoom 若对同一 `contextId` 找不到话题会新建一个；导入方向只有
  ChatRoom → Tiny-Todo，所以远端新建的话题要在下一次 Import board 后才出现。
