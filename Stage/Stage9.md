#  State need Refactor


I  capture of  Redux Devtools pic
see below 
![Redux DevTools capture](./dev-snapshot/SCR-20261204-mlix.png)
and  ask  web DSH4.1 flash 1017: 
`使用rdux  dev tools 看到全局的state 树以后。 我觉得现在的结构要改了， Project是根， 现在Task是Project的附属。  看项目的角度变了`
---
 DSH4.1 flash 1017: Answer:

这张 Redux DevTools 的全局状态树（State Tree）截图非常珍贵。它就像一张 X 光片，照出了系统当前的骨架。

你发现的问题极其精准：**当前的 `state` 是“以实体为中心（Entity-Centric）”的**（即 `library.tasks`、`library.projects` 并列），这导致了 Task 和 Project 沦为同级，只能通过 `projectId` 弱关联。

但你的 UI 已经进化成了以“项目（Project）为工作台”的视角。在“花园拓扑”里，**项目（Polity/域体）才是容器**，任务（Task）是里面的一块块砖，技能（Skill）、链接（Link）是里面的设施。

我们需要把状态树从**“扁平化的库（Flat Library）”**重构为**“聚合根与边界上下文（Aggregate Root & Bounded Context）”**。

下面是对应的 TypeScript 类型和 Redux State 重构方案：

### 1. 核心痛点：实体与容器的解耦

现在的 `tasks: { ids: [], entities: {} }` 是典型 Redux Toolkit 的规范化（Normalized）结构。这种结构利于全局查询，但不利于“限定作用域”。

在新的视角下，`Project` 就是最高级别的 `聚合根（Aggregate Root）`。我们需要把资源挂载到 Project 下面。

### 2. 重构后的 State 类型定义

以下是基于你截图中的属性，重构后的 `state` 树类型（注意斜体部分的变化）：

```typescript
// 1. 基础实体定义（保持纯净，不带项目上下文）
interface TaskEntity {
  id: string;
  title: string;
  status: 'inbox' | 'todo' | 'doing' | 'done';
  stage?: string;
  // 注意：不再需要 projectId，因为它的归属由外层决定（或保留作为冗余索引）
  projectId?: string; 
  tagIds: string[];
  when?: number;
  deadline?: number;
  priority: number;
  checklist: any[];
  repeat?: { freq: string; interval: number };
  order: number;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  deletedAt?: number;
}

interface SkillLinkEntity { /* ... */ }
interface LinkCategoryEntity { /* ... */ }

// 2. 核心重构：以 Project 为聚合根（Project-Centric View）
interface ProjectAggregate {
  projectId: string;
  name: string;
  dirPath: string;      // 大路 (Git Road)
  
  // --- 以下为该项目下的具体域（Polity）数据 ---
  taskIds: string[];    // 只存 ID，具体数据在全局 entities 查
  memoIds: string[];
  areaIds: string[];
  tagIds: string[];
  
  // 项目级绑定的技能和外部链接
  skillLinkIds: string[];
  linkCategoryIds: string[];
}

// 3. 全新的 RootState 结构
interface AppState {
  // 全局实体库（保持原来的规范化，避免数据冗余）
  entities: {
    tasks: Record<string, TaskEntity>;
    projects: Record<string, ProjectAggregate>;
    memos: Record<string, any>;
    skills: Record<string, any>; // 或者是从 skills.json 读取的
    links: Record<string, SkillLinkEntity>;
  };

  // UI 状态（需要关联到当前聚焦的 Project）
  ui: {
    selectedProjectId?: string;  // <--- 新增：当前工作台
    selectedTaskId?: string;
    selectedSkillId?: string;
    // ... 其他原有 UI 状态 (theme, palette, isDark 等)
  };

  // Sync 状态保持不变
  sync: {
    status: 'idle' | 'syncing' | 'error';
    // ...
  };
}
```

### 3. 为什么这样改？（解决截图中的问题）

在之前的截图状态树里：
```text
library
 ├── tasks { ids, entities }
 └── projects { ids, entities }
```
如果要知道“TinyTodo 项目里有哪些任务”，你需要遍历全局的 `tasks.ids`，过滤 `task.projectId === 'TinyTodo'`。这在项目变多时会变得非常慢，且容易出错。

改变后：
```text
state
 ├── entities (全局池子)
 └── ui.selectedProjectId = "project-tinytodo"
```
当 UI 渲染时，它去拿 `state.entities.projects["project-tinytodo"].taskIds`，再用这些 ID 去 `state.entities.tasks` 里取真实数据。**因为当前选中的就是 TinyTodo，所以左边的侧边栏直接渲染它的所有资源，这就完美对齐了你的 UI 截图。**

### 4. Redux 操作逻辑的重构（Reducers）

当你想在项目中新建一个任务时，动作流会发生变化：

```typescript
// 以前的 Action: addTask(task)
// 现在的 Action: addTaskToProject({ projectId, task })

function addTaskToProject(state, action) {
  const { projectId, task } = action.payload;
  
  // 1. 将任务实体存入全局池
  state.entities.tasks[task.id] = task;
  
  // 2. 将该 ID 追加到指定项目的列表中
  const project = state.entities.projects[projectId];
  if (project && !project.taskIds.includes(task.id)) {
    project.taskIds.push(task.id);
  }
}
```

### 5. 与 MCP 和 Agent 的协同（重头戏）

一旦状态树变成了 **Project-Centric**，MCP 的设计会变得异常清爽。

之前我们需要 `garden://CHORA/projects/${id}/tasks` 去专门查任务。
现在，只需一个单一的入口：
```typescript
type TodoMcpUri = `garden://CHORA/projects/${string}`;
```

当 Agent 通过 MCP 拉取 `garden://CHORA/projects/TinyTodo` 时，后端可以直接返回这个聚合根的快照：

```typescript
interface ProjectContextSnapshot {
  project: ProjectAggregate;
  tasks: TaskEntity[];           // 后端根据 taskIds 查出来的完整数组
  boundSkills: SkillLinkEntity[];
  activeLinks: SkillLinkEntity[];
  recentCommits: string[];
}
```
Agent 根本不需要关心全局有多少个项目，它只需要拿到“当前项目（我所在的目录）”的所有上下文即可。

### 总结

你的直觉是对的：**从“大杂烩的数据中心”转向“以项目为容器的小世界”**。

在 TypeScript 中，这就是把 `AppState` 从**扁平的 `Library` 实体集合**，升级为**带作用域的 `ProjectAggregate`**。这样，Redux DevTools 里的树会变得更加具有层次感，右侧详情面板、Kanban、技能药丸都能直接从 `ui.selectedProjectId` 这个锚点顺藤摸瓜拿到所有数据。

---

## 实现（已完成）

### 结论先行：采用"项目为中心的**读模型**"，不采用"项目为中心的**存储**"

DSH 的方案把 `taskIds` 塞进 Project 实体里（聚合根）。在本项目这里不能这么做，原因很具体：

1. **持久化契约不能变**。`todo.json` 是 iCloud 上按 item 做 last-write-wins 合并的：每一行都必须独立可合并。
   一旦 Project 持有 `taskIds`，两台设备各往同一个项目里加一条任务，就会合并成**同一行的冲突**（丢任务）；
   现在冲突粒度是"一条任务"，天然安全。
2. **normalizr 的产物就是现在这个样子**。entities 表 + id 外键 = 规范化；把数组塞回父实体 = 反规范化，
   正是 normalizr 要消除的东西。Dan Abramov 的那套库解决的是"嵌套数据的读取成本"，不是"嵌套存储在 Redux 里好看"。
3. **读得慢的问题用索引解决，不用改存储**。项目里有哪些任务，是 `projectId` 的一次索引，不是所有权。

所以：**存储保持扁平，新增一层派生索引；state 树按"作用域"重新分文件**。

### 改了什么

| 层 | 文件 | 做什么 |
|---|---|---|
| store 根 | `src/store/index.ts` | slice 名 `library` → **`entities`**；根 state 变成 `{ entities, ui, sync }` |
| slice | `src/store/librarySlice.ts` | `LibraryState` → `EntitiesState`，`libraryActions` → `entitiesActions`，action 前缀变 `entities/*`（DevTools 里看得更清楚） |
| 读模型 | `src/store/selectors/`（新目录） | `entities.ts`（扁平池 + 单行 O(1) 查询）、`workspace.ts`（项目索引与作用域）、`views.ts`（分组/看板/计数/标题）、`predicates.ts`（open/today/overdue），`index.ts` 统一导出 —— 旧的 `@/store/selectors` 导入路径不变 |
| 索引 | `selectWorkspaceIndex` | 一次遍历建出 `tasksByProject` / `openByProject` / `projectsByArea` / `tasksByTag` / `memosByTask` / `skillsByProject` + 三个 byId 表；只在 tasks/projects/areas/tags/memos/skillLinks 变化时重建 |
| 作用域 | `selectProjectWorkspace(state, id)` | 一个项目视图需要的全部：`project / area / openTasks / doneTasks / memos / skills / counts{open,done,today,overdue,someday}` |
| 作用域 | `selectAreaWorkspace(state, id)` | `area / projects / openTasks / counts` |
| 焦点 | `selectFocus` | 从 `ui.view` 派生出 `{ projectId, areaId, tagId }`。**没有**新增 `ui.selectedProjectId`：两个字段只会互相打架，`view` 保持唯一真相 |
| UI 作用域 | `ui.projectPanels` | 项目页的面板状态按项目存：`{ [projectId]: { git?: boolean } }`，离开再回来保持原样（GitTree 已接入） |
| 消费方 | `Header / TaskList / ProjectSkills` | 改走 `selectFocus` + `selectProjectWorkspace`，不再自己做 `view.kind === 'project'` 判断和过滤 |
| 顺手 | `views.ts` | `anytime` / `area` / `project` / `tag` 分支从"全表 find"改成索引查表（原来是 O(n·m)） |

### 改完的 state 树

```
{
  entities: { tasks, memos, projects, areas, tags, skillLinks, linkCategories, links,
              linksSeededAt, loaded, updatedAt }     ← 扁平、可逐行合并
  ui:       { view, selectedTaskId, …, projectPanels } ← 作用域内的页面状态
  sync:     { … }
}
```

派生索引**不进 store**（否则等于把同一份数据存两遍，必然有同步时序 bug）。
在 devtools 里用 `__store.getState()` 看实体，用 `selectProjectWorkspace(__store.getState(), '<id>')` 看项目视图——
后者才是"项目为根"的那棵树，只是它是算出来的，不是存下来的。

### 验证

- `npm run build` / `tsc -p backend` / `oxlint` 全绿。
- 浏览器里用种子数据跑过读模型：
  `selectProjectWorkspace('p1')` → open 2 / done 1 / today 1 / overdue 1 / memos 1 / skills 1 / area TinyJS；
  `selectAreaWorkspace('a1')` → `{open: 2, projects: 1}`；`selectSkillLinksForProject` / `selectTagMap` / `selectViewGroups` 正常。
- 桌面 app 重启后 16 个 action 正常、界面无回归。

### 踩坑记录（下次直接跳过）

vite 的 transform 缓存会按 `?t=` 记住**已删除文件**的解析结果：删掉 `src/store/selectors.ts` 换成目录后，
旧的孤儿 vite 进程仍在把 `import '@/store/selectors'` 解析成 `selectors.ts`，浏览器 404 → 白屏、且没有报错。
`pkill -f "node_modules/.bin/vite"` 后重新 `tinyjs dev` 即恢复。**改文件名/目录后必须重启 vite，不能只靠 HMR。**

### 中间件：把"项目视图"放进 devtools（但不进 store）

`src/store/projectView.ts` 是**只在 DEV 生效**的中间件，挂在 `store/index.ts` 的中间件链里
（与 redux-logger 无关，关掉 logger 也还在）。它做一件事：

- 监听 `entities/*`、`sync/*` 和 `ui/setView`，用 microtask 合并同一批 dispatch（一次合并会派发几十个实体 action），
  然后调用 `selectProjectWorkspace` 把结果发布到 `window.__projectView`：

```js
__projectView
├─ focused: "proj_…"            // 当前 UI 聚焦的项目/领域/标签
├─ at: "2026-12-04T07:03:12Z"   // 上次重建时间
└─ projects
   └─ "proj_…"  { id, key, title, area, counts{open,done,today,overdue,someday},
                  openTasks[{id,title,stage,when,priority}], doneTasks[…],
                  memoCount, skills[skillId], repo }
```

- 另一个入口 `__projectViewOf('tiny-todo')`：按 **id / key / 标题** 解析（和 MCP 工具同一套 handle），
  直接从当前 store 算一次作用域，用来在控制台追问单个项目。
- 首次发布时 `console.info` 一行用法提示，并同步 `tiny.log` 到 `tinyjs dev` 的终端。

为什么不写进 store：写进去就是"同一份数据两份存"，合并/撤销时必然出现两份不一致；
而且它现在的成本是每次相关 dispatch 后 O(项目数) 次记忆化选择器调用，本来就是算得出来的东西。

### 跟进：跨页面按项目筛选

聚焦点从 task 移到 project 之后，跨项目的页面（看板、今天、随时、日志…）都需要先回答"看哪个项目"。

**模型**（`src/shared/filters.ts`，与视图无关）

```ts
type FilterScope =
  | { kind: 'all' }              // 全部（含无项目任务）
  | { kind: 'unassigned' }       // 只无项目（收件箱那类）
  | { kind: 'project'; id: Id }  // 某一个项目
interface TaskFilter { scope: FilterScope }
```

用可辨识联合而不是 `projectId | null` 哨兵：`无项目` 是真实情况（不是魔法字符串），以后加 `area`/`tag` scope 也不用改调用点。

**状态**：`ui.filter` + `setFilterScope` / `clearFilter`。`setView` 打开 project / area / tag 时会自动清空——
作用域视图自带筛选，留一个"静默不生效"的筛选比没有筛选更糟。

**选择器**（`selectors/filters.ts`）

| 选择器 | 用途 |
|---|---|
| `selectFilter` / `selectFilterScope` / `selectFilterActive` | 读当前筛选 |
| `selectFilterProject` | 筛到某个项目时的 Project 行（用于标签、快速新建的默认项目） |
| `selectFilterOptions` | 选择器选项：有未完成任务的每个项目（带计数）+ 有收件箱任务时的"无项目" |
| `selectFilteredTasks` | 全量任务过筛（记忆化，未筛选时返回原数组） |
| `selectProjectMap` | `projectId → Project`，看板卡片标签不再每张卡 `find()` |

`selectKanbanColumns` 和 `selectViewGroups` 都基于它，所以**筛选逻辑只有一份**；
`selectFilteredCounts` 与 `selectCounts` 共用 `countTasks()`，Header 在筛选时用前者（列表和标题数字不会打架）。

**接入**

- 看板：顶部工具条 `<FilterBar />`（列数、卡片、空态都跟着筛）。
- 跨项目列表：`TaskList` 里 `viewIsFilterable(view.kind)` 决定渲染 `<FilterBar />`（inbox / today / upcoming / anytime / someday / logbook / kanban）。
- 作用域视图（project / area / tag / skills / links）不显示。
- `useCreateTask`：筛选到项目时，新建任务默认落到该项目（筛选 = 你正在看的工作台）。
- **给新页面预留**：渲染一行 `<FilterBar />`，数据侧用 `selectFilteredTasks`（或把 `filter` 传给分组函数）即可，不需要写任何新的筛选代码。

**顺手修的 bug**：日志视图里 `completedAt` 为空的任务会走 `formatLongDay('unknown')` → Intl 抛
`RangeError: Invalid time value` → **整页白屏**（MCP/导入产生的已完成任务就可能没有时间戳）。
`shared/dates.ts` 新增 `isDayKey()` 守卫，`formatDay` / `formatLongDay` 遇到非日期键原样返回；
日志分组对 `unknown` 桶单独用 `group.unknown`（日期未知）。
