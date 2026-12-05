## Project main view add  kanban

now project transit to a project manger app, so project nedd himself kanban

## 要求

1. add  project's kanban view
2. using tab switch git info view and kanban view
3. 考虑为其他功能页留下切换位置

## 实现

项目页从「任务列表 + 内嵌 Git 面板」变成一个小型工作区，顶部是功能页 tab：

| tab | 内容 |
|---|---|
| 列表 `list` | `TaskListBody`：快速添加、项目技能、分组任务列表（Git 面板从这里移走） |
| 看板 `board` | `KanbanBoard` 带 `projectId`：只读本项目（`selectProjectKanbanColumns`，走 `index.tasksByProject`），无项目筛选条 |
| Git `git` | `GitTree` 的 `variant="page"`：常开、无折叠按钮、更高的历史区；**点提交看关联待办** |

### 提交 → 待办（第二轮回补充的）

- `Task` 新增 `commit` / `machine` / `model`（`LIBRARY_VERSION` 9，老数据归一化为 `''`，不回溯、不匹配）。
- Git tab 里每一行提交可点选（`aria-pressed`），下方展开该提交的待办：按 sha 前缀双向匹配
  （`selectProjectTasksByCommit`），带模型/机器 chip，点击打开详情；没有就显示空状态。
- 若右侧正开着一个待办，面板多一个「把『x』关联到该提交」按钮，一键写入 7 位短 sha + toast。
- 待办详情的「工作」一段可改 `提交 / 模型 / 机器`，「本机」通过后端 `env:info`（`hostname`，缓存）
  填本机主机名；「在 Git 中查看」直接跳到该项目的 Git tab。
- MCP：`create_task` / `update_task` 接受 `commit`、`machine`、`model`（`null`/空串清除），
  `list_tasks` / `get_task` 返回这三个字段——agent 干完活可以直接标注。


- tab 状态按项目记忆：`ui.projectTabs[projectId]`（`setProjectTab`），离开再回来仍是同一页。
- 扩展位置：`store/uiSlice.ts` 的 `PROJECT_TABS` + `src/components/ProjectView.tsx` 的 `TABS` 一行 +\
  `content` 一个分支；tab 栏可横向滚动，加页不用改布局。
- 看板「+」沿用 `useCreateTask` 的默认项目逻辑，新卡片直接落在本项目的对应列；拖拽仍是
  `taskStageChanged`。
