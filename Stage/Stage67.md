# Stage 67 — `.ProjectTask/board.json` 项目历史快照

关联任务：`tiny-todo://projects/tinytodo/tasks/task_e01f2ca65646`（项目数据独立性问题研究）、`task_ee9a52200c2d`（落地）
前置：Stage 26（`.ProjectTask/project.json`）、Stage 27/36（本地库 + 对端同步）
数据流说明：[`docs/project-board-dataflow.md`](../docs/project-board-dataflow.md)

## 需求

项目交给新使用者时，希望对方能看到之前的任务完成情况，但不影响他自己的后续使用：

- 项目历史随项目文件夹 / git 走：`<project>/.ProjectTask/board.json`；
- 当前使用者的运行数据仍在自己的 `todo.db + todo.json`（本地库是权威）；
- 新使用者首次采纳项目时导入 `board.json` 作为历史种子，之后本地库不再被文件覆盖；
- `chatMessages` / `agentRuns` 不进入快照；任务历史（含已完成任务）、memo、proposal、被引用的 tag 进入。

## 实现

### 1. 纯格式与合并 —— `src/shared/projectBoard.ts`

- `ProjectBoardFile`：`kind: 'tiny-todo-project-board'`、`version: 1`、`projectKey`、
  `exportedAt`、`libraryVersion`、`tasks`、`memos`、`proposals`、`tags`。
- `projectBoardFrom(library, projectId)`：导出该项目未删除的 tasks（含已完成）、
  挂在这些任务上的 memos（完整正文）、proposals、被任务引用到的 tags；不含
  `chatMessages` / `agentRuns` / 其他项目与全局配置。
  - 文件里的任务 / 提案 `projectId` 写 `projectKey` 占位，不写本机随机 `proj_…`；
  - tag 引用规范化为 `preset:<preset>` / `title:<tagKey>`，跨设备/语言导出保持稳定；
  - `exportedAt` 取相关实体最大 `updatedAt`（无实体时退回项目 `updatedAt`），数据没变时
    序列化结果不变，避免每次保存制造无意义 diff。
- `serializeProjectBoard()`：固定顶层字段顺序、pretty JSON、实体数组排序、末尾换行。
- `parseProjectBoard()`：校验 kind/version/projectKey，宽容解析并过滤删除态实体。
- `applyProjectBoard(library, board, projectId)`：
  - 只作用于已存在的本地项目，且 `projectKey` 必须一致；
  - 任务 / memo / proposal 的 `id` 与 `updatedAt` 原样保留，`projectId` 重映射为
    本地新项目的 id；任务 `tagIds` 指向本地匹配到的 tag；
  - tag 先按 preset / 标题匹配本地已有标签，缺失才创建新标签（新 id）；
  - 幂等：同一实体按 id + `updatedAt` 合并，重复导入不产生重复行；
  - 只合并任务、memo、proposal、tag，不触碰全局配置和聊天/运行记录。

### 2. 文件读写与同步导出 —— `backend/projectBoard.ts`

- `readProjectBoard(dir, home)`：读取 `.ProjectTask/board.json`，缺失/损坏/超过 16 MB
  上限一律返回 `null`（采纳不因坏文件失败）。
- `writeProjectBoard(dir, board, home)`：仅当项目目录与 `.ProjectTask/` 已存在时写入；
  唯一临时文件 + rename 原子写，内容相同跳过。
- `syncProjectBoards(library, home)`：遍历 `repo.kind === 'local'` 的项目，为带
  `.ProjectTask/` 的目录刷新快照；单项目失败只记日志不阻塞其他项目；无数据且从未有
  快照的项目跳过，已有快照但数据清空时写入空快照清除旧历史。
- 接入点：
  - `backend/storage.ts` `writeToStore()` 在 SQLite + `todo.json` 写完后调用（best effort）；
  - `backend/bootstrap.ts` 启动时调用一次，保证已有 `board.json` 与库一致。
  - 传给导出的库是 `withStoredMemoBodies()` 之后的完整库，不丢 memo 正文。

### 3. 首次采纳导入

- 页面：`src/lib/projectScan.ts` `scanAndAdopt()` 只对 `plan.creates`（新采纳项目）调用
  `project:board` 读取 `board.json`，用 `applyProjectBoard()` 合并后派发
  `remoteMerged`；已有项目的扫描/更新不导入文件。设置页扫描结果多显示导入任务数。
- MCP：`scan_projects` 对 `plan.creates` 读取板文件并在同一次 `store.write` 中合并，
  返回 `imported: { tasks, memos, proposals, tags }`；重复扫描不会再次导入。
- 新增 `project:board` tiny API（`backend/api/projects.ts`）；`McpOptions` 新增
  `readProjectBoard`，由 `backend/mcpService.ts` 注入。

### 4. 文档

- `docs/for-agents.md` 增加 `.ProjectTask/board.json` 的说明：app 写入、随 git 提交、
  首次采纳导入一次、之后本地库权威、不手改、不含 chat/agent runs、隐私由仓库可见性控制。

## 验证

- `npm test`：76 文件 / **783 passed**，新增 `tests/projectBoard.test.ts`（10 个）：
  导出过滤（不含 chat/run、已删实体）、稳定序列化与解析校验、首次导入重映射
  `projectId` / tag 匹配与创建、幂等与导入后再导出字节一致、key 不匹配拒绝、
  MCP `scan_projects` 仅首次导入、`board.json` 原子写 / 跳过无标记目录 / 同步与清空。
- `npx tsc -b`、`npm run build`、`npm run lint` 通过（lint 仅既有 warning）。
- `npx tsc -p backend/tsconfig.json --noEmit`：本次新增文件无新增错误（仓库既有错误与本次无关）。

## 边界

- 只有带 `.ProjectTask/` 的本地 repo 项目会写 `board.json`；无 repo 项目与 Inbox 留在本地库。
- 快照不包含 chat / agent run；删除态实体不导出。
- 导入只发生在项目首次被采纳时；之后需要从文件夹刷新历史需另做显式导入入口。
- 追踪 `board.json` 会让仓库在工作期间出现任务数据 diff，隐私由 private/public 仓库控制。
