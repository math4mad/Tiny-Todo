# Stage 60 — App 路由系统的强化：URI 契约 + router slice + 视图注册表

> 来源任务：[`App 路由系统的强化`](../docs/routes.md)（`tiny-todo://projects/tinytodo/tasks/task_eb4265000191`）与设计 memo `tiny-todo://memos/memo_0b6bd07ba620`。
> 提案：`App 路由系统的强化：URI 契约 + router slice + 视图注册表`（`proposal_4247157490a9`），7 张小卡 R1–R7。
> 使用者文档：[`docs/routes.md`](../docs/routes.md)。

## 做了什么

### R1 — URI 契约层（`src/shared/uri.ts`）

- 新增有类型的 `TodoRoute` 联合：`view`（静态视图）、`area`、`tag`、`project`（含可选 `tab`）、`proposal`、`task`、`memo`（含上下文 project/taskId）、`skill`、`unknown`。
- `parseTodoRoute` / `buildTodoRouteUri` 双向构造；`viewUri` / `areaUri` / `tagUri` / `projectTabUri` / `proposalUri` 帮助函数；`routeHash` / `parseRouteHash` 把路由与 `#/...` 互转；`todoRouteKey` 作为历史去重键。
- 保留旧 API：`parseTodoUri` 继续返回 `TodoLink { project, taskId, memoId, skillId }`（MCP 资源读取、markdown 引用、旧调用方零改动）；`projectUri` / `taskUri` / `memoUri` 输出不变；`tiny-todo://projects/<key>/tasks` 仍解析为项目路由（不强制 tab）。
- `uiSlice` 的 `ProjectTab` / `PROJECT_TABS` 改从 shared 契约导出，避免 UI 与路由 tab 列表漂移。

### R2 — router slice（`src/store/routerSlice.ts`、`src/lib/router.ts`、`src/store/selectors/router.ts`）

- 会话级 `router` slice：`{ history: TodoRoute[], index, applySeq, booted }`；`record`（按规范 URI 去重、截断前进分支、上限 50）、`back` / `forward`（移动 index 并 bump `applySeq`）、`markBooted`。
- `deriveTodoRoute` 纯函数 + `selectCurrentRoute`：从 `ui` 状态推导规范路由（memo > selectedTask > skill > project+tab/proposal > area/tag > static view）；`selectCanGoBack` / `selectCanGoForward` 给 Header 用。
- 不改既有 `ui/setView` / `selectTask` / `setProjectTab` 调用点：路由是会话镜像与导航层，不是第二份页面状态。

### R3 — 路由应用（`src/lib/todoLinks.ts`）

- `applyTodoRoute(route, ctx)` 统一处理所有路由：静态 view、area/tag、skill、project（+ tab）、proposal、task、memo、unknown；`navigateTodoLink` 走 `parseTodoRoute → applyTodoRoute`，`routeTodoLink` 保留为 legacy 包装。
- 未知 `tiny-todo://` 路径不再静默消失：toast `Unknown link “…”` 并返回 true（不交给浏览器）；非 todo URL 返回 false。
- proposal 目标校验：项目存在、提案存在且属于该项目，缺一 toast；通过后 `setView(project)` → `setProjectTab(proposals)` → `focusProposal(id)`。
- `TodoLinkContext` 增加 `proposals`；更新 App、NotesField、ChatMessageItem、MemoEditor、ProposalCard 的 ctx。

### R4 — Proposal 深链落点（`uiSlice` + `ProposalsPanel.tsx`）

- `ui.focusedProposalId` + `focusProposal(id | null)`；`setView` 清空，切到非 proposals tab 时清空。
- `ProposalsPanel` 给独立 / 父 / 子提案都加 `data-proposal-id`；进入时若目标在折叠的 closing 区则自动展开；rAF 后 `scrollIntoView({ block: 'center' })`；被路由指向的卡片保持 `ring-accent/35` 高亮直到离开。
- `deriveTodoRoute` 在项目 `proposals` tab + `focusedProposalId` 时输出 `proposal` 路由，因此刷新 / 后退仍能保持 `/proposals/<id>`（而不是 2.4s 后丢掉 id）。

### R5 — App 壳接线（`App.tsx`、`src/router/viewRegistry.tsx`、`Header.tsx`）

- 视图注册表：`SPECIAL_VIEWS` 登记 skills / links / agents / blackboard / rooms，其他回退 TaskList；App 主区渲染 `<MainView kind={viewKind} overlay={selectedCommit ? <CommitDetail/> : null} />`，memo 仍在上层覆盖。
- App 效果：
  - library 加载后读取一次 `location.hash` → `applyTodoRoute` → `markBooted`；空 / 无效 hash 保持默认 Today。
  - `selectCurrentRoute` 变化 → `router.record`；boot 后把 `routeHash` 用 `history.replaceState` 写回 hash。
  - 监听 `hashchange` 应用路由；`open:uri` 继续走 `navigateTodoLink`（支持全部新路由）。
  - 监听 `router.applySeq`，把 `history[index]` 应用回 UI（后退 / 前进）。
- Header 在搜索左侧加前进 / 后退两个图标按钮（禁用态来自 `selectCanGoBack/Forward`；i18n `header.back` / `header.forward` en/zh）。

### R6 — 命令面板改走 URI（`CommandPalette.tsx`）

- 列表视图（`viewUri`）、项目（`buildTodoRouteUri({kind:'project'})`）、标签（`tagUri`）、任务（`taskUri`）全部经 `navigateTodoLink(uri, ctx)`；无项目任务先切 smart view 再走 `taskUri(null, id)`；房间选 `selectRoom` 后走 `viewUri('rooms')`。面板排序 / section / 关闭逻辑不变。

### R7 — MCP 提案链接 + 文档

- `backend/mcp/present.ts` `presentProposal` 新增 `uri`（项目存在时 `proposalUri(project, id)`，否则 null）。
- 新增 [`docs/routes.md`](../docs/routes.md)：URI 表、hash 格式、router slice、入口、加路由步骤、边界。
- 新增本 Stage 记录。

## 验证

### 单测

- 新增 `tests/uriRoutes.test.ts`（17 例）：规范路由 URI / hash 往返（21 种路由）、帮助函数、旧 URI 别名、legacy `parseTodoUri` 形状、unknown / 非法编码、hash 空值、`TODO_PROJECT_TABS` 与 `PROJECT_TABS` 对齐、`deriveTodoRoute` 各分支（含 proposal focus）、router slice 去重 / 回退 / 前进 / 截断 / 上限 / booted、`presentProposal.uri`（含孤儿提案 null）。
- 扩 `tests/todoLinks.test.ts`（17 例）：view / area / tag / project tab / proposal 深链 / 错项目提案拒绝 / 未知 todo 路径 toast / 原有任务、memo、skill、项目路由回归。
- `npm test`：67 文件 / 698 测试通过（含 `check:size`，全部 ≤400 行；`ProposalsPanel` 338 行）
- `npx tsc -b`、`npm run lint`（无新增 warning）、`npm run build` 通过。

### 真机 / 浏览器走查

- **Edge headless（Vite `http://127.0.0.1:5173` web 模式）** CDP 实测：
  - 直接打开 `#/projects/tinytodo/proposals/proposal_b3ae42feb2bc` → 项目 `TinyTodo`、提案 tab、12 张提案、目标卡 `data-proposal-id` 存在且带 `ring-accent` 高亮，滚动到视口（targetTop 249）；hash 保留 `/proposals/proposal_b3ae42feb2bc`。
  - 改 hash `#/today` → h1 今天、hash 更新、Back 启用；点 Header 后退 → 回到 proposal 深链（hash / tab / 高亮全部恢复）；前进 → 回到 Today；改 hash `#/projects/tinytodo/board` → 项目看板 tab；硬刷新 proposal 深链 → 仍恢复提案 tab + 高亮 + hash。
  - 命令面板：打开 ⌘K → 点「收件箱」→ hash `#/inbox`、h1 收件箱；输入 `TinyTodo` → 点项目项 → hash `#/projects/tinytodo/board`、h1 TinyTodo、tab 看板。
- **真实 Todo 桌面窗口（pi-computer-use）**：Today → 侧栏点 TinyTodo（进入项目看板）→ Header Back 返回 Today；Header 前进/后退按钮可见且禁用态正确。
- Safari MCP 因 Safari 的 1Blocker 扩展对 `127.0.0.1` 弹出权限请求而阻塞页面脚本，已点「拒绝」并关闭该测试窗口（未授予权限）；改用 Edge headless 完成浏览器侧验证。
- 开发态 `tinyjs dev` 未注册 `tiny-todo://` custom scheme（`open tiny-todo://…` 只有打包 `.app` 才有 OS 投递）；`open:uri` 处理路径与测试共用 `navigateTodoLink`，已在单测覆盖。

## 自查时修正的问题

1. **Proposal id 被 hash 丢弃**：初版 derive 路由不含 `focusedProposalId`，打开深链后 hash 立刻退化成 `/proposals`，且 2.4s 定时清 focus 会让刷新丢提案。改为 `focusedProposalId` 进入派生路由（`proposal` kind），去掉定时清 focus，改用持续 ring 高亮；实测刷新恢复。
2. **proposal 项目一致性校验**：增加 `proposal.projectId === project.id` 检查，避免 `/projects/other/proposals/id` 错误打开。

## 边界 / 未做

- 没有人类信箱 / packets / decisions / proposal-queue 路由（对应产品功能尚未存在）。
- 不用 pathname history；仅 hash `replaceState`；router history 是会话内存，最多 50 条。
- `projectUri` 旧别名 `/projects/<key>/tasks` 行为保持「项目 + 记住的 tab」，规范 hash 会写成 `/projects/<key>/<tab>`。
- `open:uri` 若在 library 尚未加载时到达，仍按现状（找不到目标任务 toast）；启动 hash 路径已等待 libraryLoaded。


## 后续补充：Proposal 卡片支持复制链接

- `ProposalCard.tsx` 右上角（进度旁）新增 Link2 图标下拉，与 TaskDetail / MemoSection 同一套：
  - 「复制为链接（标题+链接）」→ `[标题](tiny-todo://projects/<key>/proposals/<id>)`
  - 「复制链接」→ 裸 `tiny-todo://projects/<key>/proposals/<id>`
- URI 由 `proposalUri(project, proposal.id)` 构造；标题里的 `]` 转义；成功 toast `已复制 …` / `Copied …`；剪贴板失败时把文本放进 toast 供手动选取。
- 每张提案卡（独立、父、子）都有按钮；i18n 新增 `proposal.copyLink` / `proposal.copyLinkMarkdown` / `proposal.linkCopied`（en/zh）。
- 验证：Edge headless 实测 12 张卡 12 个按钮；打开菜单两项文案正确；点击后剪贴板得到
  `[Learn from T3 Code：模型配置与样式采纳](tiny-todo://projects/tinytodo/proposals/proposal_b3ae42feb2bc)` 与裸 URI，toast 显示 `已复制 <同一段文本>`；`npm test` 67 文件 / 698 测试通过；tsc / lint / build / check:size 通过。
