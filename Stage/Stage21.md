# Stage 21 — 网页端任务列表跨设备同步

## 背景

网页端（浏览器）此前 `load` / `save` 只读写 `localStorage`，换设备任务为空；
桌面端已有 SQLite + `todo.json` + `mergeLibraries`，但浏览器拿不到。

## 实现

### 1. 后端同源读写接口

`backend/mcp.ts` 新增（只监听 127.0.0.1）：

- `GET /api/library` → 当前库（`store.read()`，会合并磁盘导出）
- `PUT /api/library`，body `{ library }` → `store.write(() => incoming)`，
  复用桌面端合并与持久化，返回 `{ library: merged }`

### 2. Vite 把 `/api` 代理到后端

`vite.config.ts` 增加 `todo-api-proxy` 中间件：每次请求从
`~/Library/Application Support/com.todo.desktop/mcp.json` 读取当前后端端口再转发。
同源访问，不需要 CORS，也不把 MCP token 暴露给浏览器。

### 3. 浏览器桥接改为服务优先

`src/lib/bridge.ts`（`!isDesktop`）：

- `load`：先 `GET /api/library`，成功后缓存到 `localStorage`；失败时退回本地。
- `save`：先写 `localStorage`，再 `PUT` 到后端，并用后端返回的合并结果覆盖。

静态部署（无后端）时行为与之前一致。

### 4. 网页端轮询合并

`src/lib/sync.ts` 在 `!isDesktop` 时每 4 秒 `load` 一次，用 `mergeLibraries`
合并远端，若有变化则 `remoteMerged` + 延迟回写；桌面推送事件路径保持不变。

## 验证（Safari + Tailscale）

- `https://m1pro-32-512.tailb66df7.ts.net:8443/` 打开网页端，显示桌面端的
  13 个项目、领域与任务（"整理Book 阅读列表" 等），不再是本地空库。
- 网页端新建「跨设备同步测试-1208」→ `GET /api/library` 查到
  `task_4ff245d2c109`（网页 → 后端）。
- 通过 MCP `create_task` 新建「跨设备同步测试-来自桌面」→ 网页端项目列表
  4 秒内出现（后端 → 网页）。
- 两条测试任务已删除。
- `npm run build` 成功，`lint` 0 error。

## 说明

- 需要用 Mac 上的 dev server 提供网页端与 `/api`；纯静态部署仍走 localStorage。
- 写入采用「服务端合并」，不做整库覆盖，避免多设备互相清空。
