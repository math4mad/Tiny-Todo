## Stage 16 — 「概览」拆成独立页面 + 截图能放大

Stage 15 把项目文件夹读进了 app，但都塞在「概览」一个长滚动里：README、AGENTS、Stages、
Skills、MCP、Snapshots 六个折叠块。文档一多，Stages 就是一个几十行的折叠列表，截图在
最底下、三列小图看不清也点不开。

所以这一阶段做两件事：**把要进去看的东西各自成页**，以及**截图自己做响应式 + 点击放大**。

## 要求

1. STAGES / SKILLS / MCP SERVERS / SNAPSHOTS 从 Overview 的折叠块变成项目页自己的 tab；
2. Overview 只留「这个项目是什么」——README 与 AGENTS；
3. Snapshots：图片响应式（跟窗口宽度自动换列），点击能放大浏览。

## 实现

### tab 化（`store/uiSlice.ts` + `components/ProjectView.tsx`）

`PROJECT_TABS = ['home','list','board','git','stages','skills','mcp','snapshots']`。
Stage 12 已经把 tab 栏做成数据驱动的：这里只加四行 `TABS` + 四个分支，布局零改动；
原本就在的项目 tab 顺序不动，新页面排在后，避免打乱肌肉记忆。选中的 tab 仍按
项目记在 `ui.projectTabs`，切走再回来还是同一页。

### 数据只读一次（`hooks/useProjectDocs.ts`）

原来 `ProjectOverview` 里 90 行加载逻辑（`project:docs`、loading、error、reload、
desktop 才读的兜底）搬进 hook：页头（目录路径、project key、刷新按钮）和
repo/loading/error 三种状态由 `ProjectDocPanels` 的 `ProjectDocsPage` 统一渲染，
每个页面只写自己的内容。四个页面各自挂载、各自加载——没有跨 tab 的全局缓存，
因为真正贵的是渲染，而同一时刻只有一个 tab 在身上。

- `components/ProjectDocPanels.tsx`：`PageShell` / `Panel` / `DocBody` / `StageRow` /
  `Missing` / `ProjectDocsPage` + 四个页面组件；
- `ProjectOverview` 只剩两个 `DocSection`（README、AGENTS），折叠状态仍属于单个组件。

### 截图（`ProjectSnapshotsPanel`）

- 栅格 `grid-cols-[repeat(auto-fill,minmax(180px,1fr))]`：窗口变窄自动减少列数，
  不出现横向滚动；列容器 `max-w-[980px]`，比文档页宽一点，能放下更多图。
- 每张图 `object-contain` 装在 `4/3` 的框里：竖屏截图不会被裁掉，hover 时轻微放大；
  文件名在下方 `truncate`。
- 点图打开 radix Dialog 放大：`max-h-[80vh]`、`w-auto`、`object-contain`，外层
  `overflow-auto`，比视口大的图可以滚动；底部一条 `relative path + KB` 说明。
  Esc / 点遮罩 / 点空白即可关闭（Dialog 自带）。
- 加载失败（不是图片、> 8 MB、远程仓库）显示三角警告，不会留一个转圈的 loader。

## 验证

- `tsc -b` ✓ ｜ `npm run build` ✓ ｜ `oxlint` 无新增 error（仅沿用既有 set-state-in-effect 警告）。
- 真机（tdyjs dev，TinyTodo 项目）：
  - tab 栏 8 项：Overview / List / Board / Git / Stages / Skills / MCP / Snapshots；
  - Stages：16 行，标题与文件名对齐，点开就地渲染；
  - MCP：2 个服务器（Todo + Ollama），endpoint 截断但 title 完整；
  - 临时放两张图进 `Snapshot/` → Snapshots 页两张缩略图，`auto-fill` 布局正确；
    点第一张 → Dialog 放大（`317 KB`），点第二张 → 放大（`125 KB`），点遮罩关闭；
  - 关掉临时目录后回到空态提示文案。验证用的两张图已删除，仓库不留测试数据。

## 没做的

- Overview 里 README/AGENTS 之外再放「项目摘要」（最近提交、未完成任务数）：属于
  另一个想法，不在这次范围。
- 截图放大后左右切换（画廊翻页）、拖拽平移：图少时用不到。
- 跨 tab 共享一次 `project:docs` 结果：每个 tab 重新读一次目录（毫秒级），
  换来的是刷新按钮语义清楚，先不做缓存失效。
