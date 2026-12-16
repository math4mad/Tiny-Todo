# 调研 App 路由问题

> 日期：2026-12-16　基线提交：`879dee1`（已包含 Stage 60/61 的 `TodoRoute`、`router` slice、hash 同步、deep link 与视图注册表）
> 对应任务：调研 App 路由问题（`tiny-todo://projects/tinytodo/tasks/task_7c377589bde6`）
> 性质：**只调研、只写报告，不修改代码**。
> 现有实现文档：[`docs/routes.md`](../docs/routes.md) · 过程记录：[`Stage/Stage60.md`](../Stage/Stage60.md)、[`Stage/Stage61.md`](../Stage/Stage61.md)

---

## 一、结论摘要

| 问题 | 结论 |
| --- | --- |
| 1. 还有哪些路由方法没考虑到 | 目前只覆盖了「把 UI 状态推导成一个 hash 路由」，未覆盖：**历史操作语义（push / replace / pop）**、**浏览器原生回退**、**关闭覆盖层回退**、**路由守卫/失效实体回退**、**滚动与历史恢复**、**可路由的筛选/搜索/设置/子 tab**、**外部链接的启动排队**。实测发现两处已可复现的回退问题（详见第三节）。 |
| 2. 是否需要引入 React SPA 路由库 | **现阶段不需要**引入 React Router / TanStack Router 等完整 SPA 路由。现有「共享 URI 契约 + 纯派生器 + 薄 `router` slice」与 desktop/web 双端、Redux 和 `tiny-todo://` 体系贴得更紧；推荐先把历史语义修清楚。只有未来出现「大量嵌套 layout / 强类型 search params / URL 驱动筛选」时再考虑 Wouter（最轻）或 React Router（生态最全）。 |
| 3. Redux 下路由整合难度 | **当前这种 `ui` 为事实源、`router` 只做镜像**的接法难度低；真正的成本在于**双事实源与覆盖层/历史语义**。继续以 Redux 为事实源、把 `record` 自动推送升级为显式 `navigate / replace / back / redirect` 是低–中成本；把 SPA 路由库作为事实源则是中–高成本（要迁移 `view / selectedTaskId / memoId / projectTabs / agentsTab / filters` 等和 53 行 `uiActions.setView/selectTask/setProjectTab/openMemo/openSettings` 直接调用点）。 |
| 4. 弹窗改右向左 off-canvas | **值得做，但只对「资源详情」类覆盖层做**。`TaskDetail` 是最适合改成 route-backed 右侧 drawer 的（它本来就是一个有独立 URI 的资源，却用居中 Dialog 且关闭后 URL 还停在 task 路由上）；Settings 可作为下一候选；CommandPalette、Provider 向导、确认/导入对话框等事务性弹窗应保留 modal；Memo 编辑器继续整页更合适。 |

---

## 二、现状盘点（Stage 60/61 之后）

### 2.1 已覆盖的能力

| 层 | 文件 | 现状 |
| --- | --- | --- |
| URI 契约 | `src/shared/uri.ts` | 有类型的 `TodoRoute` 联合 + `parseTodoRoute` / `buildTodoRouteUri` / `routeHash` / `parseRouteHash`；兼容旧 `TodoLink` / `parseTodoUri` |
| 路由派生 | `src/lib/router.ts` | `deriveTodoRoute` 从 `ui` + library 推导规范路由；顺序：`memoId > selectedTaskId > 已选 skill > project(+tab/proposal) > area/tag > static view` |
| 会话历史 | `src/store/routerSlice.ts` | `history[] / index / applySeq / booted`；`record` 去重、截断前进分支、上限 50；`back` / `forward` 移动游标 |
| 应用动作 | `src/lib/todoLinks.ts` | `applyTodoRoute` 覆盖 view / area / tag / project(+tab) / proposal / task / memo / skill / unknown；`navigateTodoLink` 给 OS / 笔记 / 聊天 / 命令面板共用 |
| App 接线 | `src/App.tsx:479-525` | 启动读 hash；`selectCurrentRoute` 变化 → `router.record`；`replaceState` 写 hash；监听 `hashchange`；`applySeq` 变化时回放历史路由；Header 有后退/前进按钮 |
| 视图注册表 | `src/router/viewRegistry.tsx` | 非任务页登记（skills/links/agents/blackboard/rooms），其余回退 `TaskList` |
| 深链 | URL 表 | 项目 tab、proposal、task、memo、skill、area、tag、静态 view 均可深链；`open:uri` 与粘贴链接共用 `parseTodoRoute` |
| 外部链接 | MCP `presentProposal.uri`、任务/memo/项目链接 | 复制链接、提案复制链接、Proposal 深链滚动高亮均已支持 |

### 2.2 仍由 `ui` 状态承载、但不进路由的状态

| 状态 | 位置 | 影响 |
| --- | --- | --- |
| `detailOpen` | `uiSlice` | 任务详情打开/关闭状态；但 `deriveTodoRoute` 只看 `selectedTaskId`，不看 `detailOpen` |
| `searchQuery`、`filter` | `uiSlice` | 顶栏搜索、看板/列表的项目/日期/标签筛选不进 URL，刷新丢失、不可分享 |
| `agentsTab`（providers/models/agents/mcp/runs） | `uiSlice` | Agents 页子 tab 不进 URL，刷新回到默认 Providers |
| `settingsOpen`、`settingsSection` | `uiSlice` | 设置弹窗与分区不进 URL；后退键不能关设置，设置页不可深链 |
| `selectedCommit` | `uiSlice` | 右侧 commit 详情不进 URL |
| `roomId` | `uiSlice` | 聊天室选中房间不进 URL |
| `projectPanels`、Research/文档内部折叠、CodeView 文件 | 组件/store | 刷新/回退不恢复 |

### 2.3 覆盖层（Dialog / Popover）现状

- `DialogContent` 在 `src/components` 中被 17 个文件直接使用（18 处），另有 4 处复用 `FormDialog`（约 22 个弹窗）：`TaskDetail`、`SettingsDialog`、`CommandPalette`、`LibraryItemDialog`、`ProjectInitDialog`、`ProviderWizard`、`ProviderKeyDialog`、`KeyStorageDialog`、`TaskDiffDialog`、`ForwardMessageDialog`、`LinkDialog`、`LinkCategoryDialog`、`AddAgentDialog`、`NewTopicDialog`、`NewRoomDialog`、`academy/shared` 的 `FormDialog`、`ProjectDocPanels` 等。
- `TaskDetail`：居中 `Dialog`（`w-[min(94vw,560px)] max-h-[86vh]`，带背景模糊遮罩）；打开条件 `detailOpen && Boolean(task)`（`TaskDetail.tsx:141`）。
- `MemoEditor`：不是 Dialog，而是替换主区整页显示（`App.tsx` 中 `memoId ? <MemoEditor/> : <MainView/>`）；Esc 关闭由 App 的 keydown 处理，调用 `closeMemo()`。
- `ProposalCard` 的 Layers/链接等：Popover/DropdownMenu，纯 transient，不应进路由。
- `ProviderWizard` / `SettingsDialog` / `CommandPalette`：Radix Dialog（居中/上层 modal）。

---

## 三、问题 1：还有哪些路由方法/语义没考虑到

### 3.1 页面跳转后的回退：已有两处可复现问题

用 Vite 预览 + Edge headless 实际操作 `window.__store.dispatch(...)` 复现（不改数据，仅 ui 状态）：

| 步骤 | `location.hash` | `ui` 状态 | `router.history` | 说明 |
| --- | --- | --- | --- | --- |
| 进入项目 | `#/projects/tinyjs-project/board` | view=project, task=null | `[view, project:board]` | 正常 |
| 打开 task 详情 | `#/projects/tinyjs-project/tasks/task_…` | selectedTaskId=task, detailOpen=true | `[view, project:board, task]` | 正常 push |
| 点 X / `onOpenChange(false)` 关闭详情（`TaskDetail.tsx:141-146, 225` 只执行 `setDetailOpen(false)`） | **仍停在 `#/projects/tinyjs-project/tasks/task_…`** | selectedTaskId 仍为 task，detailOpen=false | `[view, project:board, task]`（未变） | 关闭没有回退；URL 与「页面上详情已关」不一致；刷新会重新打开详情 |
| 打开该 task 的 memo | `#/memos/memo_…` | selectedTaskId=task, memoId=memo | `[view, project:board, task, memo]` | 正常 push |
| 关闭 memo（`MemoEditor` Esc / 返回 / 删除） | `#/projects/tinyjs-project/tasks/task_…` | memoId=null, selectedTaskId 仍为 task，detailOpen=false | `[view, project:board, task, memo, task]` | **关闭 push 了一条新的 task 记录**，而不是 pop 回上一条 |
| 点 Header 的 Back | `#/memos/memo_…` | **memoId 又变回 memo，memo 重新打开** | index 3 | 回退语义反了：回退变成重新打开刚关闭的 memo |

根因：
- `routerSlice.record` 只有「和当前不同就 push」，没有「这次变化是 push 还是 replace 还是 pop」的语义（`src/store/routerSlice.ts:37-49`）。
- `deriveTodoRoute` 只看 `memoId` / `selectedTaskId`，不看 `detailOpen` 与来源（`src/lib/router.ts:36-42`）。
- 打开/关闭覆盖层的调用点只改 `ui`，App 用一个 effect 被动记录推导出的路由，无法判断「关闭 = 回到上一条」。

### 3.2 浏览器原生后退/前进完全没接上

- `App.tsx:503` 用 `history.replaceState(null, '', next)` 写 hash，**不会产生浏览器历史记录**；实测 `history.length` 始终为 1。
- 因此：
  - 网页端（Tailscale 浏览器/Safari）按浏览器 Back 会直接离开 App（回到上一页/退出），不是回上一个视图；
  - 触控板双指横扫、浏览器手势、Cmd+[ / Cmd+] 亦无效；
  - 目前只有 Header 自绘的两个按钮能回退/前进。
- `hashchange` 监听只在外部手动改 hash / 其他脚本跳转时生效；浏览器前进后退不会产生应用预期的切换。
- 反过来，`window.location.hash = ...` 的 `hashchange` 与 App 内的 `replaceState` 混用，使「浏览器历史」和 `router.history` 是两套互不知情的栈。

### 3.3 缺少显式的历史操作模型

现有只有 `record`、`back`、`forward`，缺少：

| 方法 | 用途 | 现状后果 |
| --- | --- | --- |
| `push` / `navigate` | 点链接、选任务、切视图、切 tab | 依靠派生 effect 间接产生；无法对「同路由重复点」和「重定向」做语义区分 |
| `replace` | 关闭/修正当前路由、旧别名规范化（`/tasks` → `/board`）、删除当前实体后替换 | 全部走 push，导致重复历史或脏历史 |
| `pop` / `back`（作为动作） | 关闭 drawer / memo / 详情、Esc、点击遮罩 | 关闭覆盖层没有 pop，回退会重开（3.1 已复现） |
| `redirect` | 失效实体/unknown route 重定向到安全页 | 目前只有 toast，无路由纠正 |
| `reset` / `reload` | 切换账号/重置初始路由 | 目前只能刷新窗口 |
| `state`（history state） | 保存 `from`、弹窗来源、滚动位置 | 无 |

另外，记录来自 React `useEffect`（渲染后），不是动作本身：
- 多个 `uiActions` 同步批处理时只记最终路由（通常是好事），但无法表达中间意图；
- 与外部 `open:uri`、`hashchange`、Back/Forward 应用 history 的时序互相依赖，容易出现「先应用 UI 再被 record 成新历史」的循环风险（当前刚巧被 `applySeq` + key 比较压住）；
- `router.history` 是内存态，刷新/重启只恢复当前 hash，不会恢复 back/forward 栈（上限 50）。

### 3.4 未纳入路由的页面状态

- **筛选/搜索**：`ui.filter`、`ui.searchQuery` 不进入 hash。于是：看板按项目筛选后刷新丢失、发给同事的链接无法带筛选条件、浏览器 Back 也无法回到上一个筛选。
- **设置**：`settingsOpen` / `settingsSection` 纯 `ui` 状态。设置不能通过 URL 打开（虽然命令面板能跳分区），Back 键不能关闭设置，刷新后设置弹窗消失；`CommandPalette` 的 `openSettings` 也不进历史。
- **Agents 子 tab**：`agentsTab` 不进路由（Providers/Models/... 刷新回到 Providers）；这与项目页 tab 已进路由不一致。
- **Commit / 房间 / 文档折叠/滚动**：`selectedCommit`、`roomId`、部分内部折叠/滚动状态未编码。
- **任务详情的打开状态**：`detailOpen` 不在路由；`task` 路由只表示 selectedTaskId；导致「选中但未打开」与「打开」同 URL（3.1）。
- **来源上下文**：任务/ memo 从不同背景打开（Today / 项目看板 / 提案 / 搜索）在 hash 中只有 task/memo 自身，回退/刷新后的背景由推导默认决定，不能稳定回到「打开前的那一页」。例如从 Today 打开无项目任务后关闭/刷新，会落回 `#/tasks/<id>`，背景只能是默认视图。

### 3.5 路由守卫 / 失效实体 / 异步边界

- **失效实体**：当前正在看的 project/task/memo 被 MCP、同步或另一端删除后：
  - `deriveTodoRoute` 仍会推导出该实体的路由（`selectedTaskId`/`memoId` 不清）；
  - 刷新/深链会 toast `Unknown …`，但当前 UI 的 `view`/selectedId 不复位，也不替换 URL；
  - 历史栈里可能留着指向已删除实体的记录，Back 后再次 toast。
- **启动竞态**：`App` 的启动 effect 等 `libraryLoaded` 后才解析初始 hash；在加载完成前到达的 `open:uri` 事件会直接按空 `projects/tasks/memos/proposals` 执行 → 「Unknown project/to-do」toast，之后 hash 才恢复。没有「pending route」队列。
- **未知 hash**：`parseRouteHash` 给出 `{ kind: 'unknown' }` 时 `applyTodoRoute` 只 toast，`currentRoute` 未改变，hash 也不会被纠正；`hashchange` 到 unknown 后地址栏可能停在坏值。
- **外部 scheme 范围**：`tinyjs dev` 不注册 `tiny-todo://`，只有打包 `.app` 的 `open:uri` 生效（已在 docs/routes.md 注明）；桌面端 `open:uri` 与网页端 hash 的行为并不完全对等。
- **多标签/多窗口**：hash 同步依赖本窗口 `hashchange`；多窗口打开同一应用会各自维护 `router.history`，互相覆盖 hash，没有 `storage`/`BroadcastChannel` 协调。

### 3.6 体验层面的缺失

- 无键盘/手势回退（如 ⌘[ / ⌘] 或鼠标侧键映射到 `back/forward`）。
- 回退/前进时没有滚动位置恢复（列表、提案页、memo 等）。
- 没有面包屑/历史入口（Header 只有前进后退箭头 + 当前标题），深层设置/子页无法定位父级。
- 没有「关闭当前抽屉」的显式路由返回约定（见 3.1）。
- 深链切换时缺少「过渡」标记：有些操作是换页，有些是覆盖层开合，当前一律通过同一个派生 + hash 替换表现。

### 3.7 建议的修复优先级（仅建议，不在本任务执行）

| 优先级 | 项 | 说明 |
| --- | --- | --- |
| P0 | 显式历史语义 | `routerSlice` 增 `navigate / replace / pop`（或 `back` 作为关闭覆盖层的动作）；关闭 detail / memo 用 `pop` 或 `replace`，不再让 `record` 自动 push；修掉 3.1 的回退重开 |
| P0 | 路由守卫与失效回退 | 删除/失效后清 selected 状态并 `replace` 到安全父路由；unknown hash 规范化；待加载的 `open:uri` 排队 |
| P0 | `detailOpen` 与路由一致 | 任务详情关闭时联动清 `selectedTaskId` 或回退到上一路由；刷新行为与关闭行为一致 |
| P1 | 浏览器历史联动 | 关键跳转用 `history.pushState`（或 hash 赋值），并处理 `popstate/hashchange`；Header 按钮与浏览器 Back 共用同一历史；初期可保留 hash 形式 |
| P1 | 筛选/搜索/设置/agentsTab 进 URL | 用 query 参数（`?filter=…&q=…`）或子路径；决定哪些是 replace、哪些是 push |
| P1 | 滚动位置/返回上下文 | `history.state` 或 router slice 记录 scroll/来源；drawer 需要 `from` |
| P2 | 手势/快捷键/多窗口协调 | ⌘[/⌘]、鼠标侧键、BroadcastChannel 等 |

---

## 四、问题 2：有没有必要引入 React SPA App 路由软件包？

### 4.1 候选栈（npm registry，2026-12-16 查询）

| 包 | 最新版本 | 许可 | 解包体积（unpacked） | 主要依赖 | 特点 / 适配度 |
| --- | --- | --- | --- | --- | --- |
| `react-router` | 8.5.4 | MIT | ~3.1 MB | `cookie-es`、`@remix-run/route-pattern`；peer React >=19.2.7 | 生态成熟、嵌套路由/loader/action/HashRouter/MemoryRouter 都有；概念多、API 面大；v8 与 Remix 合流后偏 framework 化 |
| `@tanstack/react-router` | 1.171.0 | MIT | ~1.1 MB | `isbot`、`@tanstack/history`、`@tanstack/react-store`、`@tanstack/router-core` | 类型安全最好、search params 强、路径参数类型推导；配置/代码生成/心智负担最高；对当前小体量过重 |
| `wouter` | 3.13.0 | Unlicense | ~80 KB | `regexparam`、`use-sync-external-store` | 极轻 hooks 路由（`Switch/Route/useHashLocation`）；没有 loader/data router；适合只做「hash ↔ 路由匹配」 |

（以上为 npm registry 当前值；实际引入还需检查 lockfile 与依赖审计。）

### 4.2 引入 SPA 路由库能带来什么 / 代价是什么

**收益**
- 成熟的路径匹配、动态参数、嵌套 layout、可选 catch-all；
- `useSearchParams` / 强类型 search params（TanStack 更好）、loader / beforeLoad（守卫）；
- 与浏览器 History API 的完整封装（push/replace/back/forward/popstate）；
- 生态/文档/社区，新成员更熟悉。

**代价**
- 应用已经有 **两套「路由」概念**：外部的 `tiny-todo://` 资源 URI（后端 MCP、markdown 渲染、OS 协议、复制链接都用）和窗口里的 hash/历史。SPA 库擅长后者，不解决前者；引入后仍要保留 `src/shared/uri.ts` 作为域契约，于是变成「URI 契约 + SPA 路由表 + Redux 派生器」三套映射需要同步。
- Tiny-Todo 的页面绝大多数由 `ui` 状态切换（`setView`、`selectTask`、`setProjectTab`、`openMemo`…），不是「URL 是唯一真相」；直接上库要么迁移所有状态与 53 行 `uiActions` 调用点，要么用双向同步桥，反而增加耦合。
- Redux 生态里旧 `connected-react-router` 已不作为主流方案；现代做法是「router 库 + Redux 只存业务状态，路由参数从 hooks 取」，与现有 `uiSlice` 大量耦合的视图状态冲突。
- 桌面端 TinyJS webview 使用 `file://` 或自定义 origin，pathname History 不可靠；SPA 库最终多半仍用 HashRouter/MemoryRouter。
- 依赖与测试成本：目前路由纯函数 + reducer 单测简单清晰；引入库后需要测 Provider/Router 包装和浏览器集成（当前没有 DOM 测试基建）。

### 4.3 结论

**现阶段不引入 React SPA 路由库。**

理由：
1. 当前的路由复杂性主要是「历史语义 + 可路由状态收口」，不是「路径匹配能力不足」；换库不能自动解决 3.1 的回退问题，反而要额外维护 URL ↔ Redux 双同步。
2. `tiny-todo://` 契约必须继续独立于任何 UI 库；自定义 `parseTodoRoute/buildTodoRouteUri` 已覆盖全部域路由并有 34+ 单测。
3. Tiny-Todo 页面数量有限、布局以单窗口/单栏为主；没有 SSR、SEO、多租户或复杂嵌套加载需求。

**何时再考虑**（触发条件，任一成立时重新评估）：
- 需要多层嵌套 layout / 并行路由 / 路由级 loader 与错误边界；
- 搜索、筛选、视图、打开的实体都要成为可分享 URL，且希望类型安全地读 query；
- Web 端从「个人 Tailscale 预览」变成多用户/有公开路由的站点；
- 路由配置膨胀到靠手写 `parseTodoRoute + deriveTodoRoute + applyTodoRoute` 维护已经明显吃力（例如路由 > 25 条或嵌套层级 > 2）。

**如果将来必须选型**：
- 只想拿 hash 方案与 hooks：**Wouter**（体量最小、迁移成本最低，适合 hash/memory history）；
- 需要 loader/嵌套 layout/成熟生态：**React Router v8** 的 data mode + HashRouter/MemoryRouter（注意 React 19 + 包体）；
- 需要强类型 params/search 与复杂嵌套且愿意承担类型代码生成：TanStack Router（但对本项目当前阶段不推荐）。

---

## 五、问题 3：Redux 框架下路由整合的难易程度

### 5.1 当前整合方式

```
UI actions (ui/setView, ui/selectTask, ui/openMemo, ui/setProjectTab, ...)
        │
        ▼
   ui slice (view / selectedTaskId / memoId / projectTabs / …)
        │  selectCurrentRoute (createSelector)
        ▼
  deriveTodoRoute → TodoRoute
        │  App effect: dispatch(router.record)
        ▼
  router slice (history / index / applySeq)
        │  App effect: replaceState(hash)  ←→ hashchange / open:uri → applyTodoRoute → ui actions
        ▼
   Header Back/Forward → router.back/forward → applySeq → applyTodoRoute
```

- 优点：改造面小（Stage 60 只新增 `router` slice + 纯函数，没有重写所有页面调用）；路由推导与业务状态同源；Redux DevTools / redux-logger 能看到 `router/record`、`router/back` 等动作。
- 代价：**“记录”来自渲染后的 effect**，动作没有显式历史意图（3.1/3.3 的根因）；「路由」是 `ui` 的影子而不是有语义的导航入口。

### 5.2 三种整合路线难度对比

| 路线 | 做法 | 难度 | 主要工作 / 风险 |
| --- | --- | --- | --- |
| **A. 保留 Redux 为事实源 + 自定义 router slice（推荐）** | `router` slice 增加显式 `navigate / replace / back / redirect`（可由 action creator/thunk 或 listener middleware 统一执行）；把当期由 effect `record` 自动推断的 `push` 改为按动作语义更新；hash/history 用同一个动作来源 | **低–中（约 0.5–1.5 人日可修 P0 语义 + 单测）** | 需要梳理哪些 ui action 是 push / replace / pop（关闭 detail/memo、点链接、切 tab、删除后跳转）；处理外部 `hashchange`/`open:uri`；补守卫；迁移 `record` 调用；纯函数易测 |
| **B. 引入 SPA router 作为 URL/历史事实源，Redux 只存业务状态** | 用 React Router/TanStack 的 RouterProvider 管 URL；`ui` 里 `view、selectedTaskId、memoId、projectTabs、detailOpen…` 迁移到 `useParams/useSearchParams` 或 `router.state`；`uiActions.setView/selectTask/...` 改成 `navigate(...)` 并让组件从路由读值 | **中–高（约 3–6 人日 + 回归）** | 53 行直接 `uiActions` 调用点、3 个主要 slice 的耦合、`deriveTodoRoute` 需废弃/转为兼容层；App 的启动 hash / open:uri / redo 需重写；`file://` 下 HashRouter/MemoryRouter 决策；需要新增 Router 测试基建；期间两套导航并存容易出 bug |
| **C. SPA router 只做匹配/渲染，Redux 仍是事实源** | 引入 Wouter 之类轻量路由只负责解析 location 与渲染 `<Route>`；动作仍走 Redux，另写 hook 做双向 sync | **中（约 1.5–3 人日）** | 相比 A 并未消除 effect 双向同步；比 B 多一层库依赖但拿不到 loader/数据路由收益；只有当想统一用 `useParams/useSearchParams` 时才值得 |

**难度判断结论**：
- 「把当前 `router` slice 与 Redux 接起来」本身非常容易（纯 reducer + selector，已有 `router/record`、`router/back` 日志动作，且不触碰 SQLite/同步）；
- 「在 Redux 下把**历史语义、浏览器回退、可路由覆盖层**做对」是中等工作量，需要把「自动 mirror」改成「显式动作驱动」，但不需要换框架；
- 「用 SPA 路由库替代 Redux 路由」难度中–高，由于当前大量 UI 状态不是 URL 参数，收益与成本不匹配。

---

## 六、问题 4：弹窗改成右向左 off-canvas 的评估

### 6.1 当前弹窗/覆盖层分类

| 类型 | 代表 | 是否应该路由化 / drawer 化 |
| --- | --- | --- |
| **资源详情覆盖层** | `TaskDetail`（中心居中 Dialog，`w 560`，打开条件 `detailOpen && task`） | **最适合** route-backed 右侧 drawer：有稳定 URI，用户想保持列表上下文，Back/X/Esc 都应关闭 drawer |
| 长文编辑器 | `MemoEditor`（整页替换，不是 Dialog） | 保持整页（或宽屏下右侧大 panel 可选）；已有独立 `#/memos/<id>` 路由与 Back 行为 |
| 设置弹窗 | `SettingsDialog`（居中 Dialog，宽 820，含左侧分组导航 + 搜索） | 适合后续做路由化：右滑 sheet 或整页 `/settings/<section>`；需要把 `settingsOpen/settingsSection` 换成路由，Back 关闭；当前属于「像页面的弹窗」 |
| 命令面板 | `CommandPalette` | **保留 modal**（临时搜索/跳转层，不应进 URL；打开状态不应产生历史记录） |
| Provider 向导 / 密钥弹窗 / 表单确认 | `ProviderWizard`、`ProviderKeyDialog`、`KeyStorageDialog`、`ForwardMessageDialog`、`LinkDialog`、`Room dialogs`、`TaskDiffDialog` 等 | **保留 modal**：事务性、表单型、需要遮罩保护未保存输入；只有向导步骤若很长才考虑页面化 |
| 轻量菜单 / 气泡 | `ProposalCard` Layers、DropdownMenu、日期选择等 | 保留 Popover/Menu，不进路由 |

### 6.2 为什么 Dialog 与路由不匹配（以 TaskDetail 为例）

1. **URL 与视觉状态错位**：`TaskDetail` 已进入路由（`#/projects/<key>/tasks/<id>`），但 Dialog 的关闭只改 `detailOpen`，`selectedTaskId` 仍然保留，导致关闭后 URL 仍指向 task、刷新又打开（3.1 实测）。
2. **历史没有「关闭」语义**：居中 Dialog 的 X/Esc/遮罩通常意味着「取消/关闭返回」；路由应用 `back()`，而不是把当前视图换成另一条新记录。
3. **上下文丢失**：居中 Dialog 遮罩盖住列表，用户看不到「任务在哪个列表/哪张卡旁边」；列表滚动位置、选中上下文被遮挡。
4. **与「URL 是页面」的心智不符**：可分享任务是页面，详情却像临时弹窗；窄屏/宽屏都居中，占 560px 但两侧浪费，且切到 memo 又变成整页，交互层级不统一。

### 6.3 改成右向左 off-canvas 的方案评估

**建议形态**
- 右侧滑出 sheet：桌面宽 `min(92vw, 560px)`（与现有 TaskDetail 同宽即可，后续可 `clamp(420px, 34vw, 620px)`），高度 `inset-y-0 right-0`，内部 header 固定 + content 独立滚动；移动/窄 Web `<768px` 可全宽或 `min(100vw, 560px)`。
- 动画：`translateX(100%) → 0`，约 180–240ms `cubic-bezier(0.2, 0.9, 0.3, 1)`；关闭反向；适配 `prefers-reduced-motion` / `data-reduce-motion`（现有设置 P1-5 已有）。
- 遮罩：半透明 scrim + 可点击关闭；或桌面宽屏用非模态（保留左侧列表可滚动/可点击）需要更谨慎的焦点管理，建议先做 **模态 sheet（遮罩 + focus trap）**，改动最小、语义最稳。
- 可访问性：复用 Radix `Dialog`（`role="dialog"`、`aria-modal`、FocusScope、Esc 关闭、焦点归还）只改 `DialogContent` 定位样式和动画；或新增 `ui/sheet.tsx` 包装 Radix Dialog，不破坏现有居中 `Dialog` 用户（CommandPalette 等）。
- 路由联动：
  - 打开任务 = push（`#/projects/<key>/tasks/<id>` 或带 `?from=`/history.state.from 保存来源视图、滚动位置）；
  - 关闭（X/遮罩/Esc/浏览器 Back/Header Back）= 若由本应用 push 进入则 `router.back()`/`history.back()`；直接深链进入且无历史时 `replace` 到父列表（或背景项目页）；
  - 刷新深链：先渲染背景路由（项目页/列表，来自 `from` 或从 task 的 projectId 推导），再打开 drawer；关闭后清 `selectedTaskId` 或恢复到父路由；
  - 从 drawer 再打开 memo 时需要定义层级（当前 Memo 是整页，建议 Memo 仍整页或缩为主区编辑，不让两个右侧 sheet 无限叠加；若叠加，路由需支持 `?memo=` 或嵌套 overlay）。
- 视觉/交互细节：drawer 顶部保留项目面包屑 + 标题 + 复制链接/归档/删除/关闭；内容 padding 可沿用当前 `TaskDetail`；背景列表在遮罩下仍可见方位；打开/关闭时回到触发元素（focus return）。

**代价与风险**
- 需要把 `TaskDetail` 关闭行为从 `setDetailOpen(false)` 改为路由动作（涉及 `TaskDetail`、`App` 快捷键、`WorkSection`、`TaskDetail` 跳项目按钮等调用点）；修改时需同步更新 `detailOpen` 与 `selectedTaskId` 的语义。
- 需要选择「模态 vs 非模态」：模态保留现有焦点陷阱与遮罩逻辑最省事，但列表操作需先关 drawer；非模态更像 IDE 检查器但焦点/键盘/Escape 冲突更多、移动端不可用。
- 需要的路由基础：Route-backed overlay 需要「当前页 + overlay」的嵌套路由概念（目前 `deriveTodoRoute` 是单一路由，`selectedTaskId` 直接覆盖背景；`?from=` 或 `history.state` 可先轻量实现）。
- 右侧 drawer 宽度与内容：TaskDetail 含可编辑 notes/memo/work sections，560px 够用（当前 Dialog 也是 560px），但若未来分栏/并排预览需要更宽。
- 快捷操作/键盘：Esc 关闭需与 CommandPalette/Settings 等 modal 的 Esc 分层（Radix FocusScope 可处理；App 全局 keydown 需避免抢事件）。

**结论**：**右向左 off-canvas 对 `TaskDetail` 是明显更契合的形态，值得作为路由重构后的首个 UI 改造；不建议把所有 Dialog 一刀切改成 drawer**。Settings 可以后续作为 route-backed sheet/页面；事务性弹窗保留 modal。

---

## 七、综合建议路线（暂不执行）

1. **先修历史语义（P0，改代码最小）**
   - `routerSlice` 增显式动作：`navigate(route, { mode: 'push' | 'replace' })`、`pop()`、`redirect()`；`record` 仅在外部同步/降级时使用；
   - `TaskDetail` 关闭：清 `selectedTaskId` 或 `router.back()`；`MemoEditor` 关闭：`router.back()`/replace 到上下文而不是 push；`detailOpen` 纳入派生或与路由统一；
   - 失效实体守卫：删除/同步后检测当前 route 是否仍可解析，redirect 到父路由；启动时把 pre-load 的外部 URI 入队；unknown hash 规范替换。
2. **让浏览器 Back 可用（P1）**
   - 关键导航用 `history.pushState`（或改变 `location.hash`），监听 `popstate/hashchange` 驱动 `applyTodoRoute`；Header Back/Forward 与浏览器共享同一 history；`history.state` 存 scroll/from。
   - 给 Header 按钮补 ⌘[ / ⌘] 或鼠标侧键快捷键（可选）。
3. **补 URL 状态（P1，按需要）**
   - 搜索/筛选：`?q=&scope=&tag=&...`（replace 语义）；Agents 子 tab、Settings section 可进路由；Proposal focus 已有。
   - 滚动位置恢复（列表/提案页）。
4. **TaskDetail 改右侧 off-canvas（P1，依赖 1）**
   - 新建/改造 `ui/sheet.tsx`（Radix Dialog + 右侧动画）；`TaskDetail` 用 sheet；路由用 `from` 或 history.state 记住背景；关闭=back。
   - 再评估 Settings 的 sheet/页面化和 Memo 是否保留整页。
5. **暂不引入 SPA 路由库**；若后续触发条件出现，再按「Wouter（轻）→ React Router（生态）→ TanStack（强类型复杂）」评估。

---

## 八、调研方法、证据与局限

- 阅读了当前基线（`879dee1`）的 `src/shared/uri.ts`、`src/lib/router.ts`、`src/store/routerSlice.ts`、`src/store/selectors/router.ts`、`src/lib/todoLinks.ts`、`src/App.tsx`、`src/components/TaskDetail.tsx`、`src/components/MemoEditor.tsx`、`src/components/SettingsDialog.tsx`、`src/components/CommandPalette.tsx`、`src/components/ui/dialog.tsx` 以及 17 个直接使用 `DialogContent` 的组件；检查了 `tests/uriRoutes.test.ts`、`tests/todoLinks.test.ts` 与 `docs/routes.md`。
- 用 Vite 预览 + Edge headless 通过 `window.__store.dispatch` 实测了 3.1 的 task/memo 回退轨迹（只改 `ui` 状态，不写库、不改代码）；确认 `history.length` 不增长、关闭详情后 hash 不变、关闭 memo 后 `router.history` 出现重复 task 且 Back 重开 memo。
- 用 `npm view` 查询了 React Router / TanStack Router / Wouter 的当前版本、许可、unpacked 体积与依赖（2026-12-16）；unpacked 体积不是最终 bundle gzip 大小，仅供选型量级参考。
- 局限：未做 Safari/真机触控板手势验证；未统计各弹窗的精确代码行数（只统计 `DialogContent` 文件分布）；未对本报告建议做实现或性能测试。**本任务按要求没有开始执行改动。**
