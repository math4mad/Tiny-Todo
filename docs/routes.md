# 路由系统（`tiny-todo://` 与 hash）

> 实现：`src/shared/uri.ts`（契约）、`src/lib/router.ts`（派生 + 守卫）、`src/store/routerSlice.ts`（会话历史）、`src/lib/todoLinks.ts`（应用）、`src/router/viewRegistry.tsx`（视图注册表）、`src/hooks/useOverlayRoutes.ts`（覆盖层关闭）、`src/App.tsx`（hash / 队列接线）。过程记录见 [`Stage/Stage60.md`](../Stage/Stage60.md)、[`Stage/Stage62.md`](../Stage/Stage62.md)。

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

- **内部 → 外部**：boot 之后，App 把 `routeHash(currentRoute)` 用 `history.replaceState` 写回地址栏（不污染浏览器历史；Stage 62 仍保持 replaceState，浏览器 Back 联动是 P1）。
- **外部 → 内部**：启动时读一次 `location.hash`（等 library 加载好）；之后监听 `hashchange`。`parseRouteHash` 把 hash 变回 `TodoRoute` 再走 `applyTodoRoute`；`applyTodoRoute` 返回 `boolean`，未知 hash / 失效目标返回 `false`，App 用 `replaceState` 把地址栏恢复成当前有效路由。
- **启动前的外部链接**：`open:uri` 在 library 加载 + router boot 之前先进入 pending 队列；boot 时先应用初始 hash，随后按到达顺序 drain 队列（后者覆盖前者，最终以最后一个有效链接为准）。
- 当前在项目 `proposals` tab 且 `focusedProposalId` 存在时，派生路由是 `proposal`，所以刷新 / 后退仍能回到同一提案并重新滚动高亮。
- 空 hash `#/` 或没有 hash：保持默认 Today。启动时 stale / unknown hash 经守卫或 `replaceState` 规范化为 Today；运行中 hand-edited unknown hash 会 toast 并恢复当前路由。

## router slice

`src/store/routerSlice.ts`：

```ts
interface RouterState {
  history: TodoRoute[] // oldest → newest, 上限 50
  index: number        // history[index] 是当前记录到的路由
  applySeq: number     // back/forward/pop/redirect 递增，触发 App 应用 history[index]
  booted: boolean      // 启动 hash 已处理
}
```

- `record(route)`：由 App 在 `selectCurrentRoute` 变化时调用（外部同步 / 普通 `ui` 动作的降级路径）；用规范 URI 去重，回退后再导航会截断前进分支。**守卫判定为失效的路由不会进入 `record`**，由守卫直接 `redirect`。
- `push(route)` / `replace(route)`：显式前进 / 原地替换（不移动游标，不 bump `applySeq`）。
- `redirect(route)`：修正当前历史项并 bump `applySeq`；若前一条与目标是同一规范路由则折叠（删掉当前项并回退游标），并丢弃 forward 分支，避免失效路由留在 Back / Forward 里。
- `pop(fallback?)`：关闭覆盖层时退回上一条并 bump `applySeq`；若已经在第一条则用 `fallback` 原地替换当前项（`fallback` 与后一条相同时丢弃该重复 forward 项）。
- `back()` / `forward()`：Header 前进 / 后退，移动游标并 `applySeq += 1`；App 监听 `applySeq` 调 `applyTodoRoute`。
- 派生规则（`src/lib/router.ts` `deriveTodoRoute`，优先级从高到低）：`memoId` → `selectedTaskId && detailOpen` → skills 选中技能 → project（按 `projectTabs[id] ?? 'board'`，若 tab 是 proposals 且 `focusedProposalId` 存在则为 proposal 路由）→ area / tag → 静态 view。`detailOpen=false` 时即使还留着 `selectedTaskId` 也不会派生 task 路由。
- 实体缺失时派生器保留形状化路由（task → `project: null`；project → `view.id`），交给守卫 `guardFallbackRoute` 替换成安全背景路由，而不是在历史里悄悄多记一条 Today。
- 选择器：`selectCurrentRoute`、`selectRouterRoute`、`selectCanGoBack`、`selectCanGoForward`、`selectRouterApplySeq`、`selectRouterBooted`。

## 覆盖层关闭与路由守卫（Stage 62 P0）

- `src/hooks/useOverlayRoutes.ts`：
  - `useCloseTaskDetail`：有后退历史 → `routerActions.pop()`；冷启动深链（无后退）→ `redirect(fallbackTaskRoute(...))`（项目 / 记忆 tab，无项目则背景视图）；实体已消失 → `redirect(backgroundRoute(...))`。随后应用目标路由会清 `selectedTaskId` / `detailOpen`。
  - `useCloseMemo`：同上，优先 `pop()`；无历史时 `redirect(fallbackMemoRoute(...))`（关联 task 路由或背景视图），不再先 `closeMemo()` 再由 `record` push 一条重复 task。
  - `TaskDetail`（X / Esc / 遮罩 / 删除 / 去项目）、`MemoEditor`（返回 / 删除）、`Header` 详情按钮与清选择、App 菜单 / 快捷键 / Esc 共用这两个 hook。
- `src/lib/router.ts`：
  - `routeStillValid(route, sources)` 校验 project / task / memo / proposal 仍存在且未删除；unknown 恒为 false。
  - `guardFallbackRoute(route, sources)` 在无效时返回 `backgroundRoute(...)`（失效项目的背景回退 Today）。
  - `backgroundRoute` / `fallbackTaskRoute` / `fallbackMemoRoute` 是纯函数；App 在 library ready + booted 后守卫 `selectCurrentRoute`，失效时 `redirect`。
- 守卫后 `TaskDetail` / `MemoEditor` 的实体级删除（含 MCP / 同步另一端删除）也会清选择并回落到背景路由；刷新与关闭语义一致（关闭后 hash 不再停在 task / memo）。

## 入口

| 入口 | 走法 |
| --- | --- |
| OS `open:uri` | library + boot 前入 pending 队列，boot 后按序 `navigateTodoLink` → `parseTodoRoute` → `applyTodoRoute`；已加载时直接应用 |
| notes / memo / chat 里的链接 | 同上（`navigateTodoLink`，普通 URL 才 `openExternal`） |
| 提案来源链接 | `ProposalCard` 同上，ctx 带 `library.proposals` |
| 命令面板 | 列表 / 项目 / 标签 / 任务构造规范 URI 后走 `navigateTodoLink` |
| Sidebar / 项目 tab / 任务详情 | 沿用既有 `ui/*` actions；App 的派生记录器自动同步 history 与 hash（失效路由不经 `record`，由守卫 `redirect`） |
| 关闭 TaskDetail / MemoEditor | `useCloseTaskDetail` / `useCloseMemo`：有历史 `pop()`，冷深链 `redirect(父路由)` |
| Header 后退 / 前进 | `routerActions.back()/forward()` → `applySeq` → `applyTodoRoute` |
| 手动改 hash / 同窗口链接 | `hashchange` → `applyTodoRoute`；失败或 unknown 时 `replaceState` 回当前有效路由 |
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

- **P0 已完成**（显式历史语义、覆盖层 pop/redirect 关闭、`detailOpen` 进派生、路由守卫、unknown hash 规范化、启动前 `open:uri` 排队）；**P1 / P2 尚未执行**：仍用 `replaceState` 写 hash，浏览器 Back / 手势 / ⌘[/⌘] 还未与 Header Back/Forward 共用浏览器历史；筛选 / 搜索 / 设置 / agentsTab 未进 URL；TaskDetail 仍是居中 modal（未改右侧 off-canvas sheet）；不引入 SPA 路由库（决策见 Proposals P2 卡）。
- 未实现（也刻意不造）人类信箱 / packets / decisions / proposal-queue 等路由；`proposals` 指现有项目提案页。
- `pop()` 保留 forward 分支（类似浏览器 Back 后仍可 Forward 重开覆盖层）；`redirect()` 会丢弃 forward 分支并折叠重复前一条，避免历史里残留失效实体。
- 只做 hash 同步，不用 pathname `pushState`（tinyjs webview 与 `file://` 下 hash 最稳）。
- 会话历史仅内存态，重开窗口从当前 hash 的单一路由开始；最多 50 步。
- 开发态应用（`tinyjs dev`）不注册 `tiny-todo://` scheme，`open tiny-todo://…` 只对打包后的 `.app` 生效；开发时通过 hash / 内置链接 / 测试验证同一条 `applyTodoRoute` 路径。
- `proposal` 深链的高亮会一直留在被路由指向的卡片上，直到切走 tab 或打开别的路由（`setView` / 非 proposals 的 `setProjectTab` 会清 `focusedProposalId`）。
