# Stage 62 — 路由 P0：显式历史语义、覆盖层回退、detailOpen 与守卫

> 依据：`Research/App路由问题调研报告.md` 第七节「综合建议路线」第 1 条（P0）。
> Proposals 路线：`proposal_2343fe6db265`（「App 路由问题：综合建议路线」）；本 Stage 只执行 P0 三张卡，P1 / P2 不执行。
> 基线提交：`879dee1`。

## 目标（仅 P0）

1. **P0-1 显式历史语义**：`routerSlice` 增加 `push / replace / redirect / pop`；关闭 TaskDetail / MemoEditor 走 `pop`（有历史）或 `redirect`（冷深链），不再由 `record` 自动 push 导致重复历史与 Back 重开覆盖层。
2. **P0-2 `detailOpen` 与路由一致**：派生 `TodoRoute` 时 task 路由必须同时满足 `selectedTaskId && detailOpen`；关闭详情后 hash 回到背景路由，刷新不会重新打开、关闭深链详情会替换为父路由。
3. **P0-3 路由守卫**：失效 project / task / memo / proposal 与 unknown hash 规范化回背景路由或 Today；启动完成前到达的 `open:uri` 进入 pending 队列，加载后按到达顺序应用。

## 实现

### R1 — `routerSlice` 显式动作（`src/store/routerSlice.ts`）

- 新增 `push(route)`、`replace(route)`、`redirect(route)`、`pop(fallback?)`；保留 `record(route)` 作为普通 `ui/*` 变化（Sidebar / tab / 命令面板）的派生记录降级路径。
- `redirect`：替换当前历史项并 bump `applySeq`；若前一条与目标是同一规范路由则折叠（删当前项并回退游标）；始终丢弃 forward 分支，清除失效实体留下的坏项。
- `pop`：有后退历史时 index-1；已在第一条时用 fallback 原地替换（若后一条与 fallback 相同则去掉重复 forward 项）。
- `push / replace` 不改 `applySeq`；`back / forward / pop / redirect` 递增 `applySeq`，App 监听后调用 `applyTodoRoute`。
- 既有 `back / forward`、去重、50 条上限、booted 语义保持。

### R2 — 派生与关闭覆盖层（`src/lib/router.ts`、`src/hooks/useOverlayRoutes.ts`）

- `RouteSource` 增 `detailOpen: boolean`；`deriveTodoRoute` 仅在 `selectedTaskId && detailOpen` 时输出 task 路由（`memoId` 仍最高优先）。
- `selectCurrentRoute` 接入 `state.ui.detailOpen`。
- 实体缺失时派生器保留形状化路由（缺 task → `project: null`；缺 project → `view.id` 的 project 路由），交给守卫处理，不在历史里悄悄多记一条 Today。
- 新增纯函数：
  - `backgroundRoute(view, projects, projectTabs)`：覆盖层下方的背景路由（失效项目回退 Today）。
  - `fallbackTaskRoute` / `fallbackMemoRoute`：任务关闭落到项目/记忆 tab；memo 关闭落到关联 task，否则背景视图。
  - `routeStillValid(route, sources)`：校验 project / task / memo / proposal 存在且未删除；unknown 恒为 false。
  - `guardFallbackRoute(route, sources)`：无效路由返回安全 fallback，合法返回 null。
- 新增 `src/hooks/useOverlayRoutes.ts`：
  - `useCloseTaskDetail`：`canGoBack` → `pop()`；否则 `redirect(fallbackTaskRoute(...))`；实体已消失 → `redirect(backgroundRoute(...))`。
  - `useCloseMemo`：`canGoBack` → `pop()`；否则 `redirect(fallbackMemoRoute(...))`；实体已消失 → `redirect(backgroundRoute(...))`。
- 接入点：
  - `TaskDetail`：X / Esc / 遮罩（Radix `onOpenChange`）/ 删除 / 点击项目名跳背景共用关闭逻辑。
  - `MemoEditor`：返回任务 / 删除共用 `useCloseMemo`，不再 `closeMemo` 后靠 `record` push 重复 task。
  - `Header`：详情眼睛按钮、清选择菜单项；App 菜单 `toggle-detail`、`⌘Y` 快捷键与 Escape 均复用同一 hook。
- `src/lib/todoLinks.ts`：`applyTodoRoute` 返回 `boolean`；memo 的 task 上下文失效时不再 `selectTask` 不存在的任务。

### R3 — App 接线：守卫、hash 与启动队列（`src/App.tsx`）

- **记录过滤**：`record` effect 在 `libraryLoaded && routerBooted` 后检查 `routeStillValid`；失效路由不记录，避免删除实体时先 push 一条中间坏路由再 redirect。
- **守卫 effect**：`libraryLoaded && routerBooted` 后对 `currentRoute` 调 `guardFallbackRoute`；返回非空则 `routerActions.redirect(fallback)`。删除/同步删除当前 task、memo、project 会清选择、关闭覆盖层并替换历史。
- **hashchange**：`parseRouteHash` 为空 / unknown 或 `applyTodoRoute` 返回 false 时，用 `replaceState` 恢复当前有效路由的 hash；成功应用仍由 `record` 记入 history。
- **启动前 `open:uri` 队列**：`pendingUriRef` 收集 library / router 未就绪时到达的外部链接；boot 时先应用初始 hash，随后 drain 队列按到达顺序 `navigateTodoLink`（最后一个有效链接生效）。已就绪时直接应用。
- **覆盖层关闭**：App 菜单、快捷键、Esc 全部改走 `useCloseTaskDetail` / `useCloseMemo`，与按钮同一语义。
- `redirect / pop` 的目标经 `applySeq` 应用到 UI；`applyTodoRoute` 会清 `selectedTaskId` / `detailOpen` / `memoId`（经 `setView` 或 `setProjectTab`）。

## 验证

### 单测

- `tests/uriRoutes.test.ts` 扩到 27 例：
  - `deriveTodoRoute`：`detailOpen=false` 回退背景视图、memo 仍优先、缺失 task / project 保留形状化路由；
  - 新纯函数：`backgroundRoute` / `fallbackTaskRoute` / `fallbackMemoRoute` / `routeStillValid`（含 deletedAt）/ `guardFallbackRoute`（失效实体、unknown、背景也失效时回 Today）；
  - `routerSlice`：`push`（去重 / 截断 forward）、`replace`、`redirect`（折叠前一条 / 替换当前 / 丢弃 forward）、`pop`（回退 / 首项 fallback / 去重 forward）；既有 record/back/forward/上限测试保留。
- `tests/todoLinks.test.ts` 扩到 19 例：
  - `applyTodoRoute` 返回 `true/false`（view ok；unknown / 缺 task / 缺 project / 缺 memo 均 false + toast）；
  - memo 指向已不存在的 task 时只 `openMemo`，不 `selectTask` 死任务。
- **`npm test`：72 文件 / 740 测试通过**；`check:size` 通过（142 文件均 ≤400 行；`TaskRow` 544/550 仅提示）。
- `npx tsc -b` 通过；`npm run lint` 无新增 warning（仅既有 `MentionMenu.tsx:88`、`MemoEditor.tsx:102` 两条）；`npm run build` 通过。

### Edge headless CDP 走查（19/19 通过）

用独立临时 profile + 注入测试 library（`/api/library` GET/PUT 在页面内拦截，不写真实数据）运行 Vite `http://127.0.0.1:5173`：

1. 项目看板 boot → 打开 task（hash 到 task，dialog 打开）→ 点真实 X 按钮 → 回到 `#/projects/p0test/board`、`selectedTaskId=null`、`detailOpen=false`、dialog 消失、history 活跃项不再是 task → 刷新保持关闭。
2. 打开 task → 打开 memo（hash `#/memos/memo_p0test`）→ 点真实返回按钮 → 回到 task，`history` 不新增重复 task（仍是 `[project, task, memo]`，index=1）→ Header Back 落到 project 而**不**重开 memo。
3. 外部删除当前 task（`entities/taskDeleted`，不调关闭 hook）→ 守卫自动 redirect 到项目看板、清选择/关 dialog、history 折叠为 `[project]`（index=0，无坏项）。
4. 当前项目路由下手改 hash 到 `#/nope` → toast `Unknown link “tiny-todo://nope”`，hash 恢复 `#/projects/p0test/board`；删除当前项目 → 守卫 replace 到 `#/today`，history 仅 active Today。
5. 冷启动 `#/tasks/task_p0test` → 规范化为 `#/projects/p0test/tasks/task_p0test` 且打开详情；点 X → 无后退历史时 `redirect` 到项目看板（history 仅 `[project]`），刷新保持关闭。
6. 冷启动 stale hash `#/tasks/task_missing_xyz` 与 unknown `#/nope` → 分别 toast 缺失实体 / unknown 后规范化到 `#/today`，history 仅 Today（无坏项）。
7. 桌面桥模拟：`window.tiny` 提供延迟 350ms 的 `api.call('load')`，在 library 加载前 100ms 通过 `api.on('open:uri')` 投递 `tiny-todo://tasks/task_p0test` → 链接进入 pending，加载/boot 后应用：详情打开、hash 为该 task、toast 为空、history `[today, task]`（初始 hash 先应用，排队链接随后压入）。

## 未做 / 下一阶段

- **P1 / P2 未执行**：
  - 浏览器 Back/Forward 与 `pushState/popstate` 联动、手势/⌘[/⌘]；
  - 筛选 / 搜索 / 设置 / agentsTab 进 URL、滚动恢复；
  - TaskDetail 改右侧 off-canvas sheet（route-backed）及 Settings sheet 评估；
  - P2 决策登记（暂不引入 React SPA 路由库）已在 Proposals 建卡，未执行动作。
- 未提交 git（等待用户指示）。
