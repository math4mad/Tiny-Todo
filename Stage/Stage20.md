# Stage 20 — 网页端项目文档与 GitTree 同步

> Stage 24 已移除这套「同步仓库 + 公开 pages 镜像」：网页端改为 Tailscale 直连
> 本机 dev server，经 `/api/project/*` 实时读取。下面是当时的实现记录。

关联任务：`tiny-todo://projects/tinytodo/tasks/task_6965dcca3bad`

## 背景

网页端（`npm run dev` 的浏览器模式）没有文件系统与 `.git`：

- `useProjectDocs` / `GitTree` 在 `!isDesktop` 时直接返回 `git.needDesktop`；
- 同步仓库此前只有 `todo.json`，没有项目文档、快照与提交图；
- 后端 `project:docs` 只读本地目录，remote 仓库直接报错。

因此网页端打开项目的 Overview / Stages / Snapshots / Git 页时看不到内容。

## 实现

### 1. 同步时预生成项目展示包（不复制 `.git`）

后端每轮 Git 同步（`GitSync.writeExtra`）把每个项目写成小文件，随 `todo.json` 一起提交：

```
projects/index.json
projects/<key>/docs.json        # README / AGENTS / Stage 文本，去掉本机绝对路径
projects/<key>/git.json         # 复用 git:graph 的提交图
projects/<key>/snapshots/*.png  # 快照图片
```

- 新增 `backend/syncBundle.ts`（纯函数 + 注入 IO，便于单测）与 `src/shared/syncBundle.ts`。
- `GitSyncOptions` 新增 `writeExtra` / `extraPaths`；提交时一并 `git add -- todo.json projects`。
- 单个项目失败只跳过该项目，不阻断整轮同步。

### 2. 私有数据与公开展示分离

私有同步库（`TODO_GIT_SYNC_DIR`）仍含 `todo.json`（个人任务/备忘），**不公开**。
另建只含 `projects/` 的公开仓库：

| 环境变量 | 说明 |
|---|---|
| `TODO_SYNC_WEB_DIR` | 公开镜像仓库工作副本；每轮 `rsync -a --delete` 后 commit/push，只发布 `projects/` |
| `VITE_SYNC_WEB_BASE` | 前端读取基址，如 `https://raw.githubusercontent.com/<you>/tiny-todo-pages/main` |

### 3. 网页端读取

- 新增 `src/lib/syncWeb.ts`：`fetchBundleFile(key, 'docs.json' | 'git.json')`、`bundleAssetUrl(key, name)`。
- `useProjectDocs`：`!isDesktop` 时改为拉取 `docs.json`，失败显示具体 HTTP 错误。
- `GitTree`：`!isDesktop` 时拉取 `git.json`。
- 快照：网页端直接用公开图片 URL，桌面端仍走 `project:image`。
- 桌面端行为不变。

## 配置

```bash
# 私有数据库
TODO_GIT_SYNC_DIR=/Users/mac/tiny-todo-sync
TODO_DEVICE_ID=macbook-m2

# 公开展示镜像（只含 projects/）
TODO_SYNC_WEB_DIR=/Users/mac/tiny-todo-pages
VITE_SYNC_WEB_BASE=https://raw.githubusercontent.com/math4mad/tiny-todo-pages/main
```

## 验证

- `vitest`：`tests/syncBundle.test.ts` 2 例通过（生成 docs/git/snapshots/manifest；单项目失败隔离）。
- `npm run build` 成功；`lint` 0 error。
- 真实同步：`sync_now` → 4 个项目包（tinytodo / tiny-mapm / tin-todo-expo / tiny-game），
  含 18 个 Stage、5 张快照、46 条提交；同步库提交 `7a7087a`（去绝对路径后）。
- 公开镜像：`tiny-todo-pages` 提交 `d0ebb96 sync: project bundles`；
  raw 访问 `projects/tinytodo/docs.json`、`git.json`、`projects/index.json` 均 **200**。

## 已知限制

- 公开仓库只应包含 `projects/`；不要把含 `todo.json` 的私有库设为 public。
- 同步发生在桌面端运行时；网页端读的是最近一次同步快照（最长约一个同步间隔）。
- `docs.json` 的正文本身可能提到本机路径（README/Stage 原文），已移除结构化 `path` 字段，正文未做改写。
