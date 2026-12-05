## Stage 15 — 项目主页：把这个文件夹讲清楚

前 14 个阶段都在做「应用本身」。这一阶段的起点是一句更朴素的话：**打开一个项目，你应该能看懂它**。
但现在要理解一个项目，得离开 app 去 Finder 里翻 README、翻 `Stage/`、翻截图；而 app 里
只有待办、看板和 git。项目管理的最后一块拼图缺失——项目是什么。

同时还有一条来自实际使用的反馈：另一个 Agent 用不到十分钟照着 `src/shared` 的类型
搭出了手机端（`Tiny-Todo-Expo`）。它复用的是**数据**，不是**约定**——新项目该长什么样、
agent 进来先做什么，仍然只存在于人的脑子里。

所以 Stage 15 做两件事：**项目页读出这个文件夹**，以及**给 agent 写一份入场说明**。

## 要求

1. 项目页显示：README.md、AGENTS.MD、`Stage/` 内的阶段性任务（列表 + 详细渲染）、
   所用 skill、所用 MCP、`Snapshot/` 截图；Board 与 Git 保持现状；
2. 终端侧约定：新项目默认有 `README.md`、`AGENTS.MD`、`Stage/`、`Snapshot/`，
   初始化成带远程的 git 仓库，然后用 Tiny-Todo 的 MCP 建项目；
3. 为其他 agent 写一份使用说明。

## 实现

### 后端：读文件夹（`backend/docs.ts`，api `project:docs` / `project:image`）

- `project:docs` 一次扫完：`README.md`、`AGENTS.MD`、`Stage/*.md`、`Snapshot/`（图片清单）。
  按**大小写不敏感**匹配文件名/目录名（`readme.md` / `README.MD` 都算），因为约定是人写的。
- 每个文档读出首行标题当行标题（`Stage14.md` → “Stage 14 — 提交详情搬进右侧栏”），
  排序按文件名里的数字（`Stage2` 在 `Stage10` 前，同一数字再按名字）。
- **全部有界**：单文档 200 KB、最多 80 个文档、图片 8 MB；超了给 `truncated` 标记，
  页面提示 “preview only”。指向一个大仓库不会卡住桥。
- `project:image` 把一张图变成 data URL（webview 读不了 `file://`）。路径只允许
  `Snapshot/<文件名>` 这一层：含 `..`、绝对路径、非图片后缀一律拒绝；base64 手写
  （txiki 没有 `btoa`），已用真实 PNG 校验字节完全一致。
- 远程仓库只读 git，没有工作区 → 直接返回可读错误，页面照实显示。

### 页面：Overview（`src/components/ProjectOverview.tsx`）

项目页新增**第一个** tab「概览」，`PROJECT_TABS = ['home','list','board','git']`，
`ProjectView` 只加一行 TABS + 一个分支（这是 Stage 12 留的扩展位，正好用上）。

- 六个可折叠 section：README、AGENTS、Stages、Skills、MCP servers、Snapshots，
  标题里带数量；默认展开 README / Stages / Snapshots。
- markdown 复用 memo 的渲染器（`markdown.render` + `.memo-prose`），所以和备忘、技能预览
  同一套排版，raw HTML 依旧关闭。
- Stages 的每一行：序号、首行标题、文件名；点开就地渲染（40 KB 截断）。
- Skills 取 `skillLinks`（项目级关联）+ SKILL-ROUTE 目录，点一条直接跳到技能浏览器的详情。
- MCP 列出全局 MCP 服务器（启用状态点、传输方式、endpoint），即 agent 实际能调用的那批。
- Snapshots 三列缩略图，`ProjectOverview` 用 `key={projectId}` 挂载，折叠状态属于
  「这个项目的文档」，不会串到上一个项目。

### 约定与说明（`docs/for-agents.md`）

一份给 agent 的入场说明：目录形状（README / AGENTS / Stage / Snapshot、git + 远程）、
`ensure_project` 的最小 curl（token 从 `mcp.json` 取）、`create_task` / `update_task` /
`complete_task` 的用法与 `commit / machine / model` 标注、项目页会显示什么、以及五个坑
（key 是身份、别手改 `todo.json`、合并是实体级 LWW、文件夹必须存在、文档有大小上限）。

## 验证

- 后端直连（tjs 跑打包后的 `backend/docs.ts`）：
  - 本仓库 → README 18 555 B、AGENTS.MD、**15** 个 Stage（含 `Stage14.md` 标题正确）、
    `Stage/` 存在、无 `Snapshot/`；
  - `Tiny-Todo-Expo` → 读到 `snapshot/` 的 6 张图，取一张 `IMG_2588.PNG` 出来解码，
    与磁盘原文件 SHA-256 一致（256 865 B）；
  - 守卫：`snapshot/../../etc/passwd`、`/etc/passwd`、`snapshot/a.txt`、缺失文件
    全部拒绝；空目录 → “No README.md, AGENTS.md, Stage/ or Snapshot/…”；
    远程仓库 → “Documents are read from a local folder…”。
- 真机（本仓库 + TinyTodo 项目）：Overview 页 README 渲染、15 行 Stage 列表、
  点 `Stage14.md` 就地渲染中文标题/代码/列表；SKILLS · 10、MCP SERVERS · 2 折叠正常；
  `Tiny-Todo-Expo` 项目：无 README → 提示文案，`SNAPSHOTS · 6` 六张缩略图全部加载。
- `npm run build` ✓ ｜ 前端 `tsc -b` ✓ ｜ 后端 `tsc --noEmit` ✓ ｜ `oxlint` 0 error。

## 没做的

- 编辑：Overview 只读。在 app 里改 README / 建 Stage 笔记需要写文件权限与冲突策略，
  等真的需要再说。
- Stage 列表的搜索与「只看未完成」：15 篇以下还不需要。
- `Snapshot/` 之外的图片（比如 `dev-snapshot/`）：只认约定目录，别的目录不去猜。
