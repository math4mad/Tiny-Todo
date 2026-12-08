# Stage 24 — 移除 GitHub 同步，跨设备改走 Tailscale

## 需求

多设备此前靠两套 GitHub 仓库通讯（Stage 19/20）：

1. 私有 `todo.json` 仓库：`fetch → reset → merge → commit → push`；
2. 公开 `pages` 仓库：把项目文档 / Git 图 / 快照预生成成 `projects/` 小文件，
   网页端从 `raw.githubusercontent.com`（或 `VITE_SYNC_WEB_BASE`）读取。

现在跨设备走 **Tailscale P2P**：直接用 `https://<machine>.ts.net:8443/` 打开
dev server，`/api/library` 就能读写库。于是 GitHub 那一套只剩副作用：
网络不通时每轮同步都刷 `todo: git sync failed … Operation timed out`，
而且 pages 快照是滞后的副本。移除它，并让网页端的项目页改读 `/api`。

## 实现

### 1. 删除的部分

| 文件 / 位置 | 内容 |
|---|---|
| `backend/gitSync.ts` + `tests/gitSync.test.ts` | 私有库同步（fetch/reset/merge/commit/push、队列、状态） |
| `backend/syncBundle.ts` + `tests/syncBundle.test.ts` | `projects/` 展示包生成与公开镜像发布 |
| `src/lib/syncWeb.ts` | 前端从公开基址读 `docs.json` / `git.json` / 快照 URL |
| `backend/mcp.ts` / `blackboardApi.ts` | `sync_status` / `sync_now` 两个 MCP 工具与 `sync` 依赖 |
| `src/components/BlackboardView.tsx` | 黑板右上角的「立即同步」按钮 |
| `backend/main.ts` | `ensureGitSync`、定时器、`writeProjectBundles` / `publishWebBundles` 接线 |
| `.env`（本机，gitignore） | `TODO_GIT_SYNC_DIR`、`TODO_DEVICE_ID`、`TODO_SYNC_WEB_DIR`、`VITE_SYNC_WEB_BASE` |
| `public/projects`、`dist/projects` | 生成物（未进 Git），一并清掉 |

`todo.json` / iCloud / SQLite 这条本地同步链**未动**：设置页的「立即同步」仍走
`src/lib/sync.ts`，与 Git 无关。

### 2. 新增 `/api/project/*`（`backend/mcp.ts`）

网页端与 `/api/library` 共用同一层鉴权：只接受 loopback Host + 代理注入的
`x-todo-api-token`。

| 路由 | 返回 |
|---|---|
| `GET /api/project/docs?kind=local&target=<abs>` | `ProjectDocs`（README / AGENTS / Stage / 快照清单） |
| `GET /api/project/git?kind=local&target=<abs>` | `GitGraph`（复用 `git:graph`，remote 会 clone 到缓存） |
| `GET /api/project/image?kind=local&target=<abs>&rel=Snapshot/x.png` | 原始图片字节 + `content-type`，`<img src>` 可直接用 |

- 仓库白名单：`backend/projectAccess.ts` 的 `isKnownRepo` 只允许读取**库里已登记**
  且未删除的 `repo`，否则 404。这样 `/api` 不会退化成任意本地路径读取器。
- 图片仍然只读 `Snapshot/` 一层、只允许图片扩展名、单张 ≤ 8 MB（沿用
  `projectImage` 的校验），返回字节而不是 data URL。

### 3. 网页端改读 API

- `src/lib/projectApi.ts`（新）：`fetchProjectDocs` / `fetchProjectGraph` /
  `projectImageUrl`，统一拼 `kind + target`（含编码）。
- `useProjectDocs`：`!isDesktop` 分支改为 `fetchProjectDocs(repo)`，不再依赖
  `project.key`，也不再需要公网基址。
- `GitTree`：`!isDesktop` 分支改为 `fetchProjectGraph(repo)`。
- `ProjectDocPanels` 的快照：`<img src>` 指向 `projectImageUrl(repo, shot.rel)`，
  不再拼公开仓库 URL；桌面端仍是 `project:image` 的 data URL。

## 验证

- `npx vitest run`：11 个文件 **111** 用例全过。新增
  `tests/projectAccess.test.ts`（5：登记/未登记/kind 不匹配/墓碑/remote）与
  `tests/projectApi.test.ts`（5：URL 编码、两个 JSON 路由、错误体、非 JSON 502）。
- `npm run build` 通过；后端 `tsc --noEmit`（含 `main/mcp/blackboardApi`）无新增错误。
- 真机（Tiny-Todo dev server + ChatRoom 自动拉起）：
  - `curl 5173/api/project/docs?…tinytodo` → `ok:true`，README/AGENTS/Stage 正常；
  - `…/git` → `commits:57`，第一条就是 `feat(chatroom): start, watch and stop…`；
  - `…/image?rel=Snapshot/01-board.png` → `200 image/png`，644 792 字节，`file` 识别为
    2640×1720 PNG；
  - 未登记仓库 `target=/etc` → `404 {"error":"Unknown project repo"}`；
  - MCP `tools/list` 里已无 `sync_*`（共 64 个工具）；
  - 启动日志里不再出现 `git sync failed`。

## 说明

- 网页端项目页现在要求「dev server + 后端」同时在线（和 `/api/library` 一样）；
  纯静态 `dist` 没有后端时，项目文档/Git 图会报 `HTTP 502/404`，这是预期。
- GitHub 上的 `tiny-todo-sync` / `tiny-todo-pages` 仓库可以留着当历史备份，
  代码不再读写它们；本地 clone 也可以删。
- `.env` 是 gitignored 的本机配置，这次只在本机删了那四行；换机器初始化时不必再加。
- 旧 Stage 19/20 的文档保留为历史记录，`docs/blackboard.md` 已改成 Tailscale 说明。
