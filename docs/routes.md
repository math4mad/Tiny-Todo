# 路由系统（`tiny-todo://` 与 hash）

> 实现：`src/shared/uri.ts`（契约）、`src/lib/router.ts`（派生）、`src/store/routerSlice.ts`（会话历史）、`src/lib/todoLinks.ts`（应用）、`src/router/viewRegistry.tsx`（视图注册表）、`src/App.tsx`（hash 接线）。过程记录见 [`Stage/Stage60.md`](../Stage/Stage60.md)。

路由状态只活在当前窗口的 Redux `router` slice 与 `location.hash` 中，**不进 SQLite / `todo.json`，不参与 Tailnet 同步**。`ui` slice 仍是页面状态的直接来源；`selectCurrentRoute` 把它推导成规范 `TodoRoute`，App 再把它记入历史并写进 hash。

## URI 表

| 目标 | 规范 URI | 应用动作 |
| --- | --- | --- |
| 静态视图 | `tiny-todo://inbox`、`today`、`upcoming`、`anytime`、`someday`、`logbook`、`kanban`、`blackboard`、`rooms`、`skills`、`links`、`agents` | `setView({ kind })` |
| 区域 / 标签 | `tiny-todo://areas/<area-id>`、`tiny-todo://tags/<tag-id>` | `setView({ kind: 'area'/'tag', id })` |
| 项目 | `tiny-todo://projects/<key>` | `setView({ kind: 'project', id })`（保留该项目上次 tab） |
| 项目指定 tab | `tiny-todo://projects/<key>/<tab>`，tab ∈ `board/home/list/research/proposals/chat/git/stages/skills/mcp/snapshots/code` | 项目视图 + `setProjectTab` |
| 提案 | `tiny-todo://projects/<key>/proposals/<proposal-id>` | 项目 `proposals` tab + `focusProposal`（滚动 + 高亮） |
| 任务 | `tiny-todo://projects/<key>/tasks/<task-id>` 或 `tiny-todo://tasks/<task-id>` | 项目背景 + 选中任务 + 打开详情 |
| 备忘录 | `tiny-todo://memos/<memo-id>`（可带 `projects/<key>/tasks/<task-id>/memos/<id>` 上下文） | 关联任务背景 + 打开 memo |
| 技能 | `tiny-todo://skills/<skill-id>` | skills 视图 + 选中技能 |
| 未知 todo 路径 | 任意其他 `tiny-todo://…` | 不交给浏览器；toast `Unknown link “…”` |

**兼容别名（旧链接不回归）**

- `projectUri(project)` 仍是 `tiny-todo://projects/<key>/tasks`；解析为「项目」路由，不强制切 tab。
- `taskUri` / `memoUri` / `skillUri` 输出与旧版一致；`parseTodoUri` 继续返回旧的 `TodoLink { project, taskId, memoId, skillId }` 形状（供 MCP 资源读取、markdown 引用解析、旧调用方使用）。
- 非 `tiny-todo://` 链接：`parseTodoRoute` 返回 `null`，`navigateTodoLink` 返回 `false`（调用方继续按普通 URL 处理）。

## Hash 格式

```
#/today
#/projects/tinytodo/board
#/projects/tinytodo/proposals/proposal_x
#/projects/tinytodo/tasks/task_x
#/memos/memo_x
#/skills/skill_x
```

- **内部 → 外部**：boot 之后，App 把 `routeHash(currentRoute)` 用 `history.replaceState` 写回地址栏（不污染浏览器历史）。
- **外部 → 内部**：启动时读一次 `location.hash`（等 library 加载好）；之后监听 `hashchange`。`parseRouteHash` 把 hash 变回 `TodoRoute` 再走 `applyTodoRoute`。
- 当前在项目 `proposals` tab 且 `focusedProposalId` 存在时，派生路由是 `proposal`，所以刷新 / 后退仍能回到同一提案并重新滚动高亮。
- 空 hash `#/` 或没有 hash：保持默认 Today。未知 hash 会被规范化为当前实际路由。

## router slice

`src/store/routerSlice.ts`：

```ts
interface RouterState {
  history: TodoRoute[] // oldest → newest, 上限 50
  index: number        // history[index] 是当前记录到的路由
  applySeq: number     // 仅 back/forward 递增，触发 App 应用 history[index]
  booted: boolean      // 启动 hash 已处理
}
```

- `record(route)`：由 App 在 `selectCurrentRoute` 变化时调用；用规范 URI 去重，回退后再导航会截断前进分支。
- `back()` / `forward()`：移动游标并 `applySeq += 1`；App 监听 `applySeq` 调 `applyTodoRoute`。
- 派生规则（`src/lib/router.ts` `deriveTodoRoute`，优先级从高到低）：`memoId` → `selectedTaskId` → skills 选中技能 → project（按 `projectTabs[id] ?? 'board'`，若 tab 是 proposals 且 `focusedProposalId` 存在则为 proposal 路由）→ area / tag → 静态 view。
- 选择器：`selectCurrentRoute`、`selectRouterRoute`、`selectCanGoBack`、`selectCanGoForward`、`selectRouterApplySeq`、`selectRouterBooted`。

## 入口

| 入口 | 走法 |
| --- | --- |
| OS `open:uri` | `App` 监听 → `navigateTodoLink` → `parseTodoRoute` → `applyTodoRoute` |
| notes / memo / chat 里的链接 | 同上（`navigateTodoLink`，普通 URL 才 `openExternal`） |
| 提案来源链接 | `ProposalCard` 同上，ctx 带 `library.proposals` |
| 命令面板 | 列表 / 项目 / 标签 / 任务构造规范 URI 后走 `navigateTodoLink` |
| Sidebar / 项目 tab / 任务详情 | 沿用既有 `ui/*` actions；App 的派生记录器自动同步 history 与 hash |
| Header 后退 / 前进 | `routerActions.back()/forward()` → `applySeq` → `applyTodoRoute` |
| MCP | `presentProposal` 返回 `uri`（`tiny-todo://projects/<key>/proposals/<id>`）；`presentTask/Memo/Project` 仍是旧构造器 |
| 提案卡片 Link2 按钮 | 复制 `[标题](tiny-todo://projects/<key>/proposals/<id>)` 或裸 URI；成功 toast 带内容，剪贴板失败时 toast 展示文本供手选 |

## 视图注册表

`src/router/viewRegistry.tsx`：`SPECIAL_VIEWS` 登记独立整页视图（`skills` → SkillBrowser、`links` → LinkBoard、`agents` → AgentAcademy、`blackboard` → BlackboardView、`rooms` → RoomsView）；其余任务型 view（inbox/today/…/project/area/tag/kanban）回退 `TaskList`。App 主区只渲染 `<MainView kind={viewKind} overlay={…} />`，memo 编辑器仍是上层覆盖。新增整页只需在注册表加一行。

## 如何新增一条路由

1. `src/shared/uri.ts`：在 `TodoRoute` 加变体，`parseTodoRoute` 解析，`buildTodoRouteUri` 反向构造（保证 roundtrip）。
2. `src/lib/todoLinks.ts`：`applyTodoRoute` 加分支；需要新 UI action 时在 `uiSlice` 加字段/action。
3. 若该状态由既有 ui 状态派生：在 `src/lib/router.ts` 的 `deriveTodoRoute` 补分支，并更新 `selectCurrentRoute` 的输入。
4. 加测试（`tests/uriRoutes.test.ts` / `tests/todoLinks.test.ts`），并跑 `npm test`。

## 边界与已知限制

- 未实现（也刻意不造）人类信箱 / packets / decisions / proposal-queue 等路由；`proposals` 指现有项目提案页。
- 只做 hash 同步，不用 pathname `pushState`（tinyjs webview 与 `file://` 下 hash 最稳）。
- 会话历史仅内存态，重开窗口从当前 hash 的单一路由开始；最多 50 步。
- 开发态应用（`tinyjs dev`）不注册 `tiny-todo://` scheme，`open tiny-todo://…` 只对打包后的 `.app` 生效；开发时通过 hash / 内置链接 / 测试验证同一条 `applyTodoRoute` 路径。
- `proposal` 深链的高亮会一直留在被路由指向的卡片上，直到切走 tab 或打开别的路由（`setView` / 非 proposals 的 `setProjectTab` 会清 `focusedProposalId`）。
