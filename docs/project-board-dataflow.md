# 项目历史数据流说明：`.ProjectTask/board.json`

> 对应阶段：[`Stage/Stage67.md`](../Stage/Stage67.md)
> 相关契约：[`docs/for-agents.md`](./for-agents.md)、`.ProjectTask/project.json`

## 1. 一句话模型

**本地库是每个使用者自己的运行真相，`.ProjectTask/board.json` 是随 git 走的项目历史快照。**

- `todo.db` + `todo.json`：当前使用者的权威运行库；
- `.ProjectTask/project.json`：项目的身份与展示元信息，扫描时用来采纳项目；
- `.ProjectTask/board.json`：项目的可携带工作历史（任务含已完成、memo、proposal、被引用 tag）；
- git：把项目文件夹（包括 `board.json`）交给下一个使用者的通道。

两者不互相抢写：日常操作只改本地库，保存后由 app 把当前项目的历史写进 `board.json`；新使用者只在**第一次采纳项目**时读取 `board.json` 作为种子，之后完全以自己的本地库为准。

```
                 ┌──────────────────────────── 原使用者（A）────────────────────────────┐
 UI / MCP / 同步  ──►  Redux / Library  ──►  backend save / mutateLibrary (单写队列)
                                                 │
                                                 ├──► todo.db（SQLite 事务，本地权威）
                                                 ├──► todo.json（原子导出）
                                                 └──► .ProjectTask/board.json（项目历史快照）
                                                              │
                                                              ▼
                                                         git commit / push
                                                              │
                 └──────────────────────────────┬──────────────┘
                                                ▼
                 ┌──────────────────────────── 新使用者（B）────────────────────────────┐
 git clone ──► app 启动 / 扫描 ──► .ProjectTask/project.json（采纳新项目）
                                                │
                                                └──► 首次采纳：读取 .ProjectTask/board.json
                                                            │ applyProjectBoard()
                                                            ▼
                                                     B 的 Redux / Library
                                                            │ 450ms debounce save
                                                            ▼
                                                     B 的 todo.db + todo.json（此后权威）
                                                            │ 后续编辑
                                                            └──► B 的 .ProjectTask/board.json（不会反灌 B 的库）
                 └───────────────────────────────────────────────────────────────────────┘
```

## 2. 数据存放位置与职责

| 位置 | 内容 | 写入时机 | 权限 |
| --- | --- | --- | --- |
| `todo.db` | 整个本地 `Library`（SQLite 表 + audit） | 每次 UI/MCP/对端同步保存 | B 的本地真源 |
| `todo.json` | 整个本地 `Library` 的 JSON 导出 | 与 `todo.db` 同一次保存 | B 的本地可移植副本 |
| `<project>/.ProjectTask/project.json` | `key` / `title` / `color` / `stack` 等项目元数据 | 显式 `write_project_file` / 初始化 / 设置页写入 | 随项目文件夹 & git |
| `<project>/.ProjectTask/board.json` | 该项目的任务历史、memo、proposal、被引用 tag | 保存后/启动时由 app 刷新 | 随项目文件夹 & git |
| `todo-YYYYMMDD*.db` | `todo.db` 的每日/恢复前快照 | 启动 / 恢复 / 迁移前 | 仅本机备份 |
| app store（`store.json`） | 扫描根目录、同步 token/peers、语言等 | 本机设置 | 本机，不进库 |

## 3. 导出流：本地库 → `.ProjectTask/board.json`

### 3.1 触发点

1. **每次 `writeToStore()` 成功写完 `todo.db` 与 `todo.json` 之后**
   - `backend/api/library.ts` 的 UI `save`、`backend/storage.ts` 的 `mutateLibrary()`（MCP / peer sync）最终都进入 `writeToStore()`；
   - `writeToStore()` 用 `withStoredMemoBodies()` 补全 memo 正文后再调用 `syncProjectBoards(library, homeDir)`。
2. **app 启动完成数据库打开之后**
   - `backend/bootstrap.ts` 调用一次 `syncProjectBoards(await currentLibrary(), paths.home)`，让已有项目文件夹的 `board.json` 与库对齐（尤其首次升级到 Stage 67 时生成缺失的快照）。

导出是 **best-effort**：失败只写日志，不阻塞也不回滚已经完成的 `todo.db` / `todo.json` 保存。

### 3.2 筛选哪些项目

`syncProjectBoards()` 只处理满足全部条件的项目：

- `project.deletedAt` 为空；
- `project.repo.kind === 'local'` 且有目标路径；
- 目标目录存在，并且其中 **已经存在 `.ProjectTask/` 目录**（app 不替用户创建 marker 目录）。

无 repo 项目、Inbox 任务、全局配置（areas / tags 全表 / providers / models / agents / mcpServers / links / rooms 等）不进入任何 `board.json`。

若项目没有任何任务/memo/proposal 且从未有过快照，则跳过不写；若此前已有快照、现在数据被清空，则写入空快照清除旧历史。

### 3.3 导出内容与转换

由 `src/shared/projectBoard.ts` 的 `projectBoardFrom(library, projectId)` 生成 `ProjectBoardFile`：

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `kind` | 常量 `tiny-todo-project-board` | 防止误读其他 JSON |
| `version` | `1` | 文件格式版本 |
| `projectKey` | `project.key` | 跨设备身份锚点，不用随机 `proj_…` id |
| `exportedAt` | 相关实体的最大 `updatedAt`（无实体时取项目 `updatedAt`） | 数据没变时保持不变，避免虚假 diff |
| `libraryVersion` | `LIBRARY_VERSION` | 对应实体模型版本，便于后续迁移 |
| `tasks` | 该项目未删除任务，按 `order/createdAt` 排序 | 含已完成任务；`projectId` 写 `projectKey` 占位；`tagIds` 转成 tag 引用 |
| `memos` | 挂在上述任务上的未删除 memo | 完整 markdown body；排序 pinned → order |
| `proposals` | 该项目的未删除提案 | `projectId` 同样写 `projectKey` 占位 |
| `tags` | 上述任务实际引用到的未删除 tag | 规范化为 `id: preset:<preset>` 或 `title:<tagKey>` |

明确排除：

- `chatMessages`（任务/项目对话）；
- `agentRuns`（prompt、输出、验证证据）；
- 已删除实体（`deletedAt` 非空）；
- 其他项目的数据与全局配置。

### 3.4 序列化与写盘

- `serializeProjectBoard()` 固定顶层字段顺序、实体数组排序、两空格 pretty JSON、末尾换行；
- `backend/projectBoard.ts` 的 `writeProjectBoard()`：
  - 校验目录与 `.ProjectTask/` 存在；
  - 读取旧文件，内容完全相同则跳过；
  - 否则写唯一临时文件 `${board.json}.${time}-${random}.tmp`，再 `rename()` 原子替换；
  - 进程内 `writtenCache` 记住已确认的 `path → json`，后续保存无数据变化时不再读盘（文件被外部删除时会重新写出）。

因此：数据未变 → 不产生文件改动；有任务/memo/提案变更 → 只改写对应项目的 `board.json`。

## 4. 交接到新使用者：git → 首次采纳导入

### 4.1 携带方式

`.ProjectTask/project.json` 和 `.ProjectTask/board.json` 都在项目文件夹内，随正常 git 流程（commit / push / clone）走。隐私边界由仓库的 private/public 可见性控制；因此 `board.json` 不含 chat / agent run，但仍包含任务标题、notes、memo 正文，提交前应确认仓库可见性合适。

### 4.2 页面扫描采纳流程

`App.tsx` 首次加载本地库后调用 `scanAndAdopt()`（设置页「立即扫描」也走同一函数）：

```
project:scan（backend 只读扫描项目目录，找 .ProjectTask/project.json）
  └─► planScan() 计算 creates / updates / conflicts
        ├─► creates：dispatch projectCreated(project)      ← 这里产生了 B 自己的新 project.id
        ├─► updates：dispatch projectUpdated(...)
        └─► 仅对 creates 中的本地项目：
              call('project:board', { path: project.repo.target })
                └─► backend 读取并解析 .ProjectTask/board.json（≤16 MB）
                      ├─► 无/坏文件：跳过，不报错
                      └─► 有效 board：applyProjectBoard(当前库, board, project.id)
                            └─► dispatch entitiesActions.remoteMerged(新库)
```

**只有 `plan.creates`（新采纳项目）才读取并导入 `board.json`。** 已经在本地的项目（哪怕扫描到 `project.json` 更新）不会自动重新导入或覆盖本地数据。

### 4.3 MCP `scan_projects` 流程

`backend/mcp/tools/projects.ts` 与页面共用 `planScan()` / `applyProjectBoard()`：

- 对 `plan.creates` 中每个本地项目，用 `McpOptions.readProjectBoard(dir)`（由 `backend/mcpService.ts` 注入，按 home 展开）读取 `board.json`；
- 在同一次 `store.write()` 中把新项目和导入数据一起合并写入；
- 返回 `imported: { tasks, memos, proposals, tags }`；
- `dryRun: true` 只报告计划，不读盘、不导入；
- 后续再次 `scan_projects` 由于项目已存在，`plan.creates` 为空，不会重复导入。

### 4.4 `applyProjectBoard()` 的合并规则

输入：本地 `library`、解析后的 `board`、本地新建的 `projectId`、可选 `now` / `makeTagId`。

1. **项目校验**：本地必须存在未删除的该 `projectId`，且 `project.key` 与 `board.projectKey` 一致；否则原样返回。
2. **标签映射（`tags`）**：
   - 先按 `preset:<preset>` 匹配本地同 preset 的未删除 tag；
   - 再按 `title:<tagKey>` 匹配本地同规范化标题的未删除 tag；
   - 找到则复用本地 tag id，不重复创建；
   - 找不到才创建新 tag（新本地 id），并保留原 tag 的元信息。
3. **任务 / memo / proposal**：
   - `projectId` 统一改写为本地新项目 id（忽略文件里 `projectKey` 占位）；
   - `id`、`updatedAt`、`createdAt`、`deletedAt`、checklist、notes、memo 正文、任务间的 `sourceTaskId` / `sourceMemoId` / `proposalId` 引用保持不变，旧链接仍可定位；
   - `task.tagIds` 通过标签映射改写为本地 tag id。
4. **合并回库**：
   - 只合并 `tasks` / `memos` / `proposals` / `tags`，不动全局配置、聊天、运行记录；
   - 同 id 实体按 `updatedAt` last-write-wins，相同时间保留本地；memo 摘要不会覆盖本地已有正文；
   - 结果经 `normalizeLibrary()` 规范化并将 `updatedAt` 置为当前时间，触发页面保存。

重复执行同一份 `board` 是幂等的，不会产生重复任务/memo/提案/标签。

### 4.5 B 导入后的保存

页面收到 `remoteMerged` 后，普通保存订阅在 450ms debounce 后触发 `save`：

```
Redux 新库 → backend save → merged → todo.db 写入 → todo.json 写入 → syncProjectBoards(B 的库)
```

这次导出由 B 的本地库重新生成 `board.json`；由于 `projectId` 占位为 `projectKey`、tag 用规范引用、`exportedAt` 取自实体最大 `updatedAt`，在没有跨语言标签标题等差异时，B 首次保存生成的内容与源快照一致，不会凭空产生大 diff。此后 B 的任何编辑只改 B 的本地库和 B 自己的 `board.json`，不回写 A 的库或仓库（除非 B 自己 commit/push）。

## 5. 关键边界与失败行为

| 场景 | 行为 |
| --- | --- |
| `board.json` 不存在 | 新项目正常创建；不导入历史 |
| `board.json` 损坏 / 超大（>16 MB）/ kind 或 version 不匹配 | `readProjectBoard()` 返回 `null`，采纳成功但不导入 |
| 项目目录不存在 / 没有 `.ProjectTask/` | 导出跳过，不创建 marker 目录 |
| 单个项目导出失败（权限、磁盘） | 记录日志并跳过该项目；`todo.db` / `todo.json` 已保存成功 |
| 已有本地项目再次扫描到文件变化（如 `git pull`） | 不自动导入；本地库保持权威（需要另做显式导入入口才会合并） |
| 项目没有本地 repo / Inbox 任务 / 全局配置 | 留在本地库，不写进 `board.json` |
| 已删除任务、memo、proposal 或 chat / agent run | 不进入快照 |
| 仓库 private/public | 由使用者控制；`board.json` 含任务标题/notes/memo 正文，提交前自行确认 |

## 6. 相关代码索引

| 模块 | 职责 |
| --- | --- |
| `src/shared/projectBoard.ts` | 纯格式：`projectBoardFrom` / `parseProjectBoard` / `serializeProjectBoard` / `applyProjectBoard` |
| `backend/projectBoard.ts` | 文件层：`readProjectBoard` / `writeProjectBoard` / `syncProjectBoards` |
| `backend/storage.ts` | `writeToStore()` 末尾触发导出 |
| `backend/bootstrap.ts` | 启动时刷新本地项目快照 |
| `backend/api/projects.ts` | 新增 `project:board` 读取接口 |
| `backend/mcp/tools/projects.ts`、`backend/mcpService.ts` | `scan_projects` 首次采纳时导入并返回 `imported` 计数 |
| `src/lib/projectScan.ts` | 页面扫描采纳时读取并导入 `board.json` |
| `src/components/settings/ProjectSettings.tsx` | 扫描结果显示导入任务数 |
| `docs/for-agents.md` | 对 agent 说明 `board.json` 的归属与不要手改 |
| `tests/projectBoard.test.ts` | 导出过滤、稳定序列化、导入重映射、幂等、MCP 首次导入、文件读写与同步测试 |
