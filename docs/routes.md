# 路由系统（`tiny-todo://`、hash 与浏览器历史）

> 实现：`src/shared/uri.ts`（契约 + URL query）、`src/lib/router.ts`（派生 + 守卫 + push/replace 判定）、`src/store/routerSlice.ts`（会话历史）、`src/lib/todoLinks.ts`（应用路由与 query）、`src/lib/browserHistory.ts`（浏览器历史 / 滚动状态）、`src/router/viewRegistry.tsx`（视图注册表）、`src/hooks/useOverlayRoutes.ts`（覆盖层与设置关闭）、`src/components/ui/sheet.tsx`（右侧详情 sheet）、`src/App.tsx`（hash / popstate / 队列接线）。过程记录见 [`Stage/Stage60.md`](../Stage/Stage60.md)、[`Stage/Stage62.md`](../Stage/Stage62.md)、[`Stage/Stage63.md`](../Stage/Stage63.md)。

路由状态只活在当前窗口的 Redux `router` slice、`location.hash` 与浏览器 `history.state` 中，**不进 SQLite / `todo.json`，不参与 Tailnet 同步**。`ui` slice 仍是页面状态的直接来源；`selectCurrentRoute` 把它推导成规范 `TodoRoute`（含 query 参数），App 把它同步到 Redux 历史与浏览器历史，再写回地址栏。

## URI 表

| 目标 | 规范 URI | 应用动作 |
| --- | --- | --- |
| 静态视图 | `tiny-todo://decisions`、`inbox`、`today`、`upcoming`、`anytime`、`someday`、`logbook`、`kanban`、`blackboard`、`skills`、`links` | `setView({ kind })` |
| 区域 / 标签 | `tiny-todo://areas/<area-id>`、`tiny-todo://tags/<tag-id>` | `setView({ kind: 'area'/'tag', id })` |
| 项目 | `tiny-todo://projects/<key>` | `setView({ kind: 'project', id })`（保留该项目上次 tab） |
| 项目指定 tab | `tiny-todo://projects/<key>/<tab>`，tab ∈ `board/home/list/research/proposals/chat/git/stages/skills/mcp/snapshots/code` | 项目视图 + `setProjectTab` |
| 提案 | `tiny-todo://projects/<key>/proposals/<proposal-id>` | 项目 `proposals` tab + `focusProposal`（滚动 + 高亮） |
| Stage 文档 | `tiny-todo://projects/<key>/stages/<StageN.md>` | 项目 `stages` tab + `focusStage`（打开对应 Stage 对话框，可带 `Stage/StageN.md` 相对路径） |
| 调研报告 | `tiny-todo://projects/<key>/research/<report.md>` | 项目 `research` tab + `focusResearch`（打开对应调研报告对话框，可带 `Research/<report.md>` 相对路径；文件名按 URI 编码） |
| 任务 | `tiny-todo://projects/<key>/tasks/<task-id>` 或 `tiny-todo://tasks/<task-id>` | 项目背景 + 选中任务 + 打开右侧详情 sheet |
| 备忘录 | `tiny-todo://memos/<memo-id>`（可带 `projects/<key>/tasks/<task-id>/memos/<id>` 上下文） | 关联任务背景 + 打开 memo |
| 技能 | `tiny-todo://skills/<skill-id>` | skills 视图 + 选中技能 |
| 未知 todo 路径 | 任意其他 `tiny-todo://…` | 不交给浏览器；toast `Unknown link “…”` |

**兼容别名（旧链接不回归）**

- `projectUri(project)` 仍是 `tiny-todo://projects/<key>/tasks`；解析为「项目」路由，不强制切 tab。
- `taskUri` / `memoUri` / `skillUri` 输出与旧版一致；`parseTodoUri` 继续返回旧的 `TodoLink { project, taskId, memoId, skillId }` 形状（供 MCP 资源读取、markdown 引用解析、旧调用方使用）。
- 非 `tiny-todo://` 链接：`parseTodoRoute` 返回 `null`，`navigateTodoLink` 返回 `false`（调用方继续按普通 URL 处理）。
- 旧链接/普通链接没有 query → 走默认状态（搜索为空、过滤清空、Agents=providers、Settings 关闭）；未知 query 字段被忽略。

## Hash 格式与 URL 状态（Stage 63 / P1-2）

```
#/today
#/projects/tinytodo/board
#/projects/tinytodo/proposals/proposal_x
#/projects/tinytodo/stages/Stage84.md
#/projects/tinytodo/tasks/task_x
#/memos/memo_x
#/skills/skill_x
#/today?q=roadmap&scope=proj_1&date=week&status=open&tag=tag_1
#/agents?agents=models
#/projects/tinytodo/board?settings=general
```

| query 参数 | 来源 UI 状态 | 说明 |
| --- | --- | --- |
| `q` | `ui.searchQuery` | 顶栏搜索；任意路由可携带 |
| `scope` | `ui.filter.scope` | `unassigned` 或项目 id；`all` 省略 |
| `date` / `status` / `tag` | `ui.filter` | `any` 省略；过滤只在实际生效时有值 |
| `agents` | `ui.agentsTab` | 仅 `agents` 视图；`providers` 省略 |
| `settings` | `ui.settingsOpen` + `ui.settingsSection` | 值 = 分区 id（默认 `appearance`）；存在即打开设置弹窗 |
| `view` | `ui.agentView` | P1-5：`view=agent` 由 handoff Task URI 携带；打开后保持任务详情并保留在路由 / 刷新 / Back 中 |

- **Push / Replace 策略**（`routeChangeMode(prev, next)`）：
  - 页面路径 / 项目 tab / 打开 TaskDetail sheet 或 Memo / 打开或关闭 Settings → **push**（写入浏览器历史）；
  - 同一页面的搜索 `q`、过滤字段、Settings 内切换分区的变化 → **replace**（不刷爆 Back；URL 仍可分享/刷新恢复）；
  - Agents 子 tab 与项目 tab 一样是页面分区 → **push**。
- 关闭覆盖层（TaskDetail sheet / MemoEditor / Settings）优先走共享浏览器历史 Back；冷启动深链（无后退历史）用 `redirect` 替换为父路由 / 去掉 `settings` 的当前页，不新增历史。
- 当前在项目 `proposals` tab 且 `focusedProposalId` 存在时，派生路由是 `proposal`，刷新 / 后退仍回到同一提案并重新滚动高亮。
- 启动时读一次 `location.hash`；空 hash / 没有 hash 保持默认 Today，规范化写入 `#/today`。unknown / stale hash 经 toast 后由守卫或 `replaceState` 规范回当前有效路由。
- **启动前的外部链接**：`open:uri` 在 library 加载 + router boot 之前先进入 pending 队列；boot 时先应用初始 hash，随后按到达顺序 drain 队列（后者覆盖前者，最终以最后一个有效链接为准）。

## 浏览器历史与滚动（Stage 63 / P1-1 + 滚动恢复）

`src/lib/browserHistory.ts`：

```ts
interface TodoHistoryState {
  __todo: true
  index: number   // 对应 Redux router.history 的下标
  key: string     // 规范 todoRouteKey（含 query）
  from: string | null // 上一路由 key
  scroll?: { key: string; top: number; left: number }[]
}
```

- 路由落定且 `selectCurrentRoute` 与 `routerTarget` 一致后，App 把路由镜像进浏览器：
  - 普通新导航 → `history.pushState(state, '', routeHash)`；replace 语义 → `history.replaceState`；首屏 / 深链 canonical 化 → 首次同步用 `replaceState` 替换当前浏览器项；redirect → `replaceState`；
  - 手工改 hash / `open:uri` 已改变地址栏时，识别同 URL 并 `replaceState` 挂上元数据，不重复 push；
  - 打开 TaskDetail sheet / Settings 这类覆盖层时保留背景滚动位置，新开普通页面回到顶部。
- 监听 `popstate` + `hashchange`：命中已有 `history[state.index]` 时 `routerActions.sync(index)` 移动游标并应用路由；否则按 `parseRouteHash` 应用；无效时恢复当前有效 hash。`router.lastNav` 区分 push / replace / redirect / pop / back / forward / sync；程序化 `back/forward/pop` 也会通过 `history.go(delta)` 镜像到浏览器（忽略回声 popstate）。
- **Header 后退 / 前进、关闭覆盖层、`⌘[` / `⌘]`、`Alt+←/→` 全部走同一浏览器历史**；`router.back()/forward()` 仅在无浏览器状态时作为 fallback。
- **滚动**：`history.scrollRestoration = 'manual'`；带 `data-route-scroll` 的主要滚动容器（任务列表、项目文档/列表、提案页、Agents、链接架、技能浏览器、聊天/git、看板横向滚动、Settings 内容区）的 `scrollTop/scrollLeft` 持续保存进当前浏览器 entry 的 `state.scroll`（`pagehide` 再存一次）；Back/Forward/刷新恢复到目标 entry；`redirect` / 新页面重置为顶部；`replace` 保留当前滚动。滚动容器未带标记的内部面板不恢复。

## router slice

`src/store/routerSlice.ts`：

```ts
interface RouterState {
  history: TodoRoute[] // oldest → newest, 上限 50
  index: number        // history[index] 是当前记录到的路由
  applySeq: number     // back/forward/pop/redirect/sync 递增，触发 App 应用 history[index]
  booted: boolean      // 启动 hash 已处理
  lastNav: 'none' | 'push' | 'replace' | 'redirect' | 'pop' | 'back' | 'forward' | 'sync'
}
```

- `record(route)`：由 App 在 `selectCurrentRoute` 变化时调用（`push` / `replace` 由 `routeChangeMode` 决定）；用规范 URI 去重，回退后再导航会截断前进分支。**守卫判定为失效的路由不会进入 `record`**，由守卫直接 `redirect`。
- `push(route)` / `replace(route)`：显式前进 / 原地替换（不移动游标，不 bump `applySeq`）；命中变化时更新 `lastNav`。
- `redirect(route)`：修正当前历史项并 bump `applySeq`；若前一条与目标是同一规范路由则折叠（删掉当前项并回退游标），并丢弃 forward 分支，避免失效路由留在 Back / Forward 里。
- `pop(fallback?)`：关闭覆盖层时退回上一条并 bump `applySeq`；若已经在第一条则用 `fallback` 原地替换当前项（`fallback` 与后一条相同时丢弃该重复 forward 项）。
- `back()` / `forward()`：Header / 快捷键 fallback，移动游标并 `applySeq += 1`；`sync(index)`：浏览器 Back/Forward 落点同步游标。
- 派生规则（`src/lib/router.ts` `deriveTodoRoute`，优先级从高到低）：`memoId` → `selectedTaskId && detailOpen` → skills 选中技能 → project（按 `projectTabs[id] ?? 'board'`，若 tab 是 proposals 且 `focusedProposalId` 存在则为 proposal 路由；若 tab 是 stages 且 `focusedStage` 存在则为 stage 路由）→ area / tag → 静态 view；最后附上 `routeParamsFromSource` 的 query 参数。
- `detailOpen=false` 时即使还留着 `selectedTaskId` 也不会派生 task 路由。实体缺失时派生器保留形状化路由（task → `project: null`；project → `view.id`），交给守卫 `guardFallbackRoute` 替换成安全背景路由（保留 query 参数），而不是在历史里悄悄多记一条 Today。
- 选择器：`selectCurrentRoute`、`selectRouterRoute`、`selectRouterLastNav`、`selectCanGoBack`、`selectCanGoForward`、`selectRouterApplySeq`、`selectRouterBooted`。

## 覆盖层关闭与路由守卫（Stage 62 P0 + Stage 63）

- `src/hooks/useOverlayRoutes.ts`：
  - `useCloseTaskDetail`：有后退历史 → 浏览器 Back（fallback `routerActions.pop()`）；冷启动深链（无后退）→ `redirect(fallbackTaskRoute(...))`（项目 / 记忆 tab，保留 query 参数；无项目则背景视图）；实体已消失 → `redirect(backgroundRoute(...))`。随后应用目标路由会清 `selectedTaskId` / `detailOpen`。
  - `useCloseMemo`：同上，优先浏览器 Back；无历史时 `redirect(fallbackMemoRoute(...))`（关联 task 路由或背景视图），不再 `closeMemo()` 后靠 `record` push 重复 task。
  - `useCloseSettings`：有后退历史 → 浏览器 Back（回到打开设置前的 entry）；冷深链无历史 → `redirect(withoutTodoRouteParam(currentRoute, 'settings'))`。
  - `TaskDetail`（X / Esc / 遮罩 / 删除 / 去项目）、`MemoEditor`（返回 / 删除）、`SettingsDialog`（X / Esc / 遮罩）、`Header` 详情按钮与清选择、App 菜单 / 快捷键 / Esc 共用这些 hook。
- `src/lib/router.ts`：
  - `routeStillValid(route, sources)` 校验 project / task / memo / proposal 仍存在且未删除；unknown 恒为 false。
  - `guardFallbackRoute(route, sources)` 在无效时返回带原 query 的 `backgroundRoute(...)`（失效项目的背景回退 Today）。
  - `backgroundRoute` / `fallbackTaskRoute` / `fallbackMemoRoute` 是纯函数；App 在 library ready + booted 后守卫 `selectCurrentRoute`，失效时 `redirect`。
- 守卫后 `TaskDetail` / `MemoEditor` 的实体级删除（含 MCP / 同步另一端删除）也会清选择并回落到背景路由；刷新与关闭语义一致（关闭后 hash 不再停在 task / memo）。

## TaskDetail 右侧 sheet（Stage 63 / P1-3）

- `src/components/ui/sheet.tsx`：基于 Radix Dialog（`Portal` / `Overlay` / `Content`，保留焦点陷阱、Esc / 遮罩 dismiss、scroll lock 与 sr-only title/description）；`fixed inset-y-0 right-0`，桌面 `560px`、窄屏 `w-full`；`sheet-in` / `sheet-out` keyframes 横向滑入滑出，`motion-reduce` 与全局 `data-reduce-motion` 关闭动画。
- `TaskDetail` 改用 `Sheet` / `SheetContent`；打开 push 浏览器 entry、关闭 X/Esc/遮罩/Back 走共享历史 Back，冷深链替换为父路由；`history.state.from` 记录背景 key、`scroll` 保留背景列表滚动。
- **Settings 评估**：Settings 仍是居中 modal（配置导航、事务性表单，改 sheet/整页收益低），但已通过 `?settings=<section>` 进 URL：打开 push、分区切换 replace、Back 关闭、深链可恢复；其它事务性 Dialog（ProviderWizard、密钥、确认、导入、CommandPalette 等）保持 modal；MemoEditor 保持整页。

## 入口

| 入口 | 走法 |
| --- | --- |
| OS `open:uri` | library + boot 前入 pending 队列，boot 后按序 `navigateTodoLink` → `parseTodoRoute` → `applyTodoRoute`；已加载时直接应用 |
| notes / memo / chat 里的链接 | 同上（`navigateTodoLink`，普通 URL 才 `openExternal`） |
| 提案来源链接 | `ProposalCard` 同上，ctx 带 `library.proposals` |
| 命令面板 | 列表 / 项目 / 标签 / 任务构造规范 URI 后走 `navigateTodoLink` |
| Sidebar / 项目 tab / 任务 sheet | 沿用既有 `ui/*` actions；App 的派生记录器按 `routeChangeMode` push/replace 同步 history 与 hash（失效路由不经 `record`，由守卫 `redirect`） |
| 关闭 TaskDetail / MemoEditor / Settings | `useCloseTaskDetail` / `useCloseMemo` / `useCloseSettings`：有历史走浏览器 Back，冷深链 `redirect` |
| Header 后退 / 前进 · `⌘[/⌘]` · `Alt+←/→` | `browserBack()/browserForward()` → popstate → `routerActions.sync` → `applyTodoRoute`；无浏览器状态时 fallback `routerActions.back()/forward()` |
| 手动改 hash / 同窗口链接 | `popstate` + `hashchange` → 已知 entry `sync` / 新路由 `applyTodoRoute`；失败或 unknown 时 `replaceState` 回当前有效路由 |
| MCP | `presentProposal` 返回 `uri`（`tiny-todo://projects/<key>/proposals/<id>`）；`presentTask/Memo/Project` 仍是旧构造器；`resources/read` 支持 `tiny-todo://projects/<key>/stages/<file>`（返回 markdown 正文） |
| 提案卡片 Link2 按钮 | 复制 `[标题](tiny-todo://projects/<key>/proposals/<id>)` 或裸 URI；成功 toast 带内容，剪贴板失败时 toast 展示文本供手选 |

## 视图注册表

`src/router/viewRegistry.tsx`：`SPECIAL_VIEWS` 登记独立整页视图（`skills` → SkillBrowser、`links` → LinkBoard、`agents` → AgentAcademy、`blackboard` → BlackboardView、`rooms` → RoomsView）；其余任务型 view（inbox/today/…/project/area/tag/kanban）回退 `TaskList`。App 主区只渲染 `<MainView kind={viewKind} overlay={…} />`，memo 编辑器仍是上层覆盖。新增整页只需在注册表加一行。

## 如何新增一条路由

1. `src/shared/uri.ts`：在 `TodoRoute` 加变体（必要时在 `TodoRouteParams` 加 query），`parseTodoRoute` 解析，`buildTodoRouteUri` 反向构造（保证 roundtrip）。
2. `src/lib/todoLinks.ts`：`applyTodoRoute` 加分支；需要新 UI action 时在 `uiSlice` 加字段/action。
3. 若该状态由既有 ui 状态派生：在 `src/lib/router.ts` 的 `deriveTodoRoute` / `routeParamsFromSource` 补分支，更新 `selectCurrentRoute` 输入，并在 `routeChangeMode` 标明 push/replace。
4. 加测试（`tests/uriRoutes.test.ts` / `tests/todoLinks.test.ts` / `tests/shortcuts.test.ts`），并跑 `npm test`。

## 边界与已知限制

- **P0 + P1 已完成**（显式历史语义与覆盖层回退、`detailOpen`、路由守卫、unknown hash、启动前 `open:uri` 排队；浏览器 Back/Forward 与 Header/快捷键共享历史、`history.state` 保存 from/scroll、搜索/筛选/Agents/Settings 进 URL、滚动恢复、TaskDetail 右侧 sheet）。**P2 未执行**：决策登记为暂不引入 React SPA 路由库（见 Proposals P2 卡）。
- 未进 URL 的状态：`selectedCommit`、`roomId`、Research 内部筛选、项目文档折叠 / CodeView 文件等；搜索/筛选的 query 只覆盖现有 `TaskFilter` 字段（无 priority 字段）。这些刷新仍按旧行为复位。
- 滚动恢复只覆盖带 `data-route-scroll` 的主要滚动容器；看板各列内部滚动、MemoEditor 分栏滚动、TaskDetail 正文滚动未按 entry 保存。
- Settings 保持居中 modal（仅 query 进 URL），未改成 sheet/整页；其它事务性 Dialog 与 CommandPalette 仍为 modal；Popover / Dropdown 不进路由；MemoEditor 保持整页。
- 未实现（也刻意不造）人类信箱 / packets / decisions / proposal-queue 等路由；`proposals` 指现有项目提案页。
- `pop()` 保留 forward 分支（类似浏览器 Back 后仍可 Forward 重开覆盖层）；`redirect()` 会丢弃 Redux forward 分支并折叠重复前一条；浏览器 forward 中残留的旧 entry 若被点到会按当前有效路由 / 守卫规范化。
- 浏览器 entry 的 `state.index` 与 Redux 内存历史下标绑定；**刷新后 Redux history 仅从当前 hash 单一路由重建**，更早的浏览器 entry 再 Back 时走 fallback 应用 + 重建历史（不是完整会话恢复）。历史上限 50（Redux）。
- 开发态应用（`tinyjs dev`）不注册 `tiny-todo://` scheme，`open tiny-todo://…` 只对打包后的 `.app` 生效；开发时通过 hash / 内置链接 / 测试验证同一条 `applyTodoRoute` 路径。
- `proposal` 深链的高亮会一直留在被路由指向的卡片上，直到切走 tab 或打开别的路由（`setView` / 非 proposals 的 `setProjectTab` 会清 `focusedProposalId`）。
