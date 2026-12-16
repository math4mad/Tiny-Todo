# Stage 63 — 路由 P1：浏览器历史、URL 状态与右侧 TaskDetail sheet

> 依据：`Research/App路由问题调研报告.md` 第七节第 2–4 条（P1）。
> Proposals 路线：`proposal_2343fe6db265`（「App 路由问题：综合建议路线」）；本 Stage 完成 P1 三张卡，P2（暂不引入 SPA 路由库）保持登记未执行。
> 基线：`7077d96`（Stage 62 P0 已提交）。

## 完成范围

1. **P1-1 浏览器 Back/Forward 联动与手势/快捷键**
   - `history.pushState` / `replaceState` 与 `popstate` / `hashchange` 接线；浏览器 Back/Forward、触控板手势（浏览器历史遍历）与 Header 按钮、覆盖层关闭共用同一历史栈。
   - `history.state` 保存 `{ __todo, index, key, from, scroll }`；支持深链初始项 canonical replace、手工改 hash 识别、程序化 back/forward/pop 的 `history.go` 镜像。
   - 新增 `⌘[` / `⌘]`、`Alt+←/→` 快捷键，并登记进 `shared/shortcuts.ts` 与设置页快捷键表（en/zh 文案）。
2. **P1-2 URL 状态收口与滚动恢复**
   - `TodoRoute` 增加 `params: TodoRouteParams`：`q`、`scope`、`date`、`status`、`tag`、`agents`、`settings`；`tiny-todo://` 与 hash 均可 roundtrip，未知 query 字段忽略。
   - Push / replace 策略：同页 search/filter/settings 分区变化 → `replace`；页面切换、项目 tab、Agents 子 tab、打开/关闭覆盖层 → `push` / 浏览器 Back / 冷深链 `redirect`。
   - Agents 子 tab 与 Settings 分区进 query；Settings 打开 push、切分区 replace、Back 关闭、冷深链可恢复、冷关闭 redirect 去 settings。
   - 滚动位置按浏览器 entry 保存在 `history.state.scroll`（`scrollRestoration='manual'` + `[data-route-scroll]` 容器 + scroll/pagehide 保存）；Back/Forward/刷新恢复，普通新页面归顶，TaskDetail sheet / Settings 打开时保留背景滚动。
3. **P1-3 TaskDetail 右侧 off-canvas sheet**
   - 新增 `src/components/ui/sheet.tsx`：Radix Dialog 语义（Portal / Overlay / Content、焦点陷阱、Esc、遮罩点击、scroll lock、sr-only title/description）+ `fixed inset-y-0 right-0`、桌面 560px、窄屏全宽、`sheet-in/out` translateX 动画、reduced-motion 兼容。
   - `TaskDetail` 改用 sheet；打开 push、关闭 X / Esc / 遮罩 / Back 走共享浏览器历史 Back，冷深链替换父路由，`history.state.from/scroll` 保留背景。
   - **Settings 评估**：保持居中 modal（配置导航 + 事务性表单，改 sheet/整页收益低），通过 `?settings=<section>` 进 URL；P2 决策不做 SPA 路由库；MemoEditor 保持整页、其它事务性 Dialog 保持 modal。

## 实现

### B1 — URL 契约与 query（`src/shared/uri.ts`、`src/store/uiSlice.ts`、`src/lib/router.ts`、`src/lib/todoLinks.ts`）

- `TodoRouteParams` + `TodoRoute` 各变体携带 `params?`；`parseTodoRoute` 拆出 query 解析，`buildTodoRouteUri` 按固定顺序编码 query；新增 `withTodoRouteParams` / `withoutTodoRouteParam` / `routeBaseKey`。
- `RouteSource` 增 `searchQuery / filter / agentsTab / settingsOpen / settingsSection`；`routeParamsFromSource` 生成参数，`selectCurrentRoute` 接入 ui。
- `routeChangeMode(prev, next)`：base 路由变化、Agents 子 tab 变化、Settings 开关 → `push`；仅 `q` / filter / `settings` 分区变化 → `replace`。
- `uiSlice` 新增 `applyRouteQuery(params)`：一次性恢复 search / filter / agentsTab / settingsOpen / settingsSection；缺省值重置默认。
- `applyTodoRoute(route, ctx, { resetQuery? })`：核心动作成功后应用 route.params（或 URL 入口强制重置 query）；现有无 params 调用动作序列不变。
- `guardFallbackRoute` 保留当前 route.params；覆盖层 fallback hook 同样保留 query。

### B2 — 浏览器历史与滚动（`src/lib/browserHistory.ts`、`src/store/routerSlice.ts`、`src/App.tsx`）

- `routerSlice` 增 `lastNav`（none/push/replace/redirect/pop/back/forward/sync）与 `sync(index)`；browser 落点通过 sync 移动游标并 bump applySeq。
- App 新路由同步链：
  - `record` 按 `routeChangeMode` 派发 `record`（push）或 `replace`；
  - settled 后按 `lastNav` 调 `pushState` / `replaceState`；首屏与已有 hash 用 `replaceState` 规范化；覆盖层 push 保留背景滚动；
  - `popstate`/`hashchange` 统一处理：已知 entry → `sync`；同路由 / 新路由 → apply；失败恢复有效 hash；
  - 程序化 `back/forward/pop` 通过 `history.go(delta)` 镜像并抑制回声；
  - 滚动监听（capture scroll + rAF + pagehide）写 `state.scroll`，恢复带重试帧。
- `Header` / `useOverlayRoutes` / `useCloseSettings` 优先 `browserBack()/browserForward()`，无浏览器状态时 fallback Redux router 动作。

### B3 — Sheet 与 UI（`src/components/ui/sheet.tsx`、`src/components/TaskDetail.tsx`、`src/components/SettingsDialog.tsx`、`src/index.css`）

- 新增 `Sheet` / `SheetContent`；keyframes `sheet-in` / `sheet-out`；`TaskDetail` 从居中 Dialog 换为右侧 Sheet（行数 381 → 378）。
- `SettingsDialog` 关闭走 `useCloseSettings`，内容区加 `data-route-scroll="settings"`。
- 主要滚动容器加 `data-route-scroll="main"`：TaskList、PageShell（项目概览/调研/能力页）、ProposalsPanel、AgentAcademy、LinkBoard、SkillBrowser、ProjectView chat/git、Blackboard、TopicThread、CodeView、KanbanBoard 横向滚动。
- 快捷键表新增 `back` / `forward`（⌘[ / ⌘]）；App 同时支持 Alt+←/→。

## 验证

### 单测

- `tests/uriRoutes.test.ts`（33 例）：新增 query roundtrip / 非法 query 丢弃 / base key / without param / derive query 参数 / `routeChangeMode` push-replace / guard 保留 query / router `sync` 与 `lastNav` / `ui.applyRouteQuery`。
- `tests/todoLinks.test.ts`（20 例）：带 params 路由追加 `ui/applyRouteQuery`；`resetQuery` 在无 params 时也重置 query。
- `tests/shortcuts.test.ts`：新增 `back` / `forward` 解析与标签断言（⌘[、⌘]）。
- **`npm test`：72 文件 / 746 测试通过**（含 `check:size`，143 文件均 ≤400 行；`TaskRow` 544/550 提示）。
- `npx tsc -b`、`npm run build` 通过；`npm run lint` 无新增 warning（仅既有 MemoEditor / MentionMenu 两条）。

### Edge headless CDP 实测

- **P1 专项 34/34 通过**（临时 profile + 注入测试库，不写真实数据；Vite `127.0.0.1:5173`）：
  - Sheet：桌面 560px 全高右侧（top=0、right=innerWidth、height=innerHeight）、窄屏 420px 全宽；背景列表滚动 300 保持；X / Esc / Header Back / `⌘[` 均通过共享历史关闭，`⌘]` / Header Forward / 浏览器 Forward 重开；关闭后恢复列表滚动 300；刷新后滚动恢复 240。
  - 查询状态：搜索 `q=Scroll+01`、过滤 `scope/date/status` 以 replace 更新 URL（浏览器 history 长度与 index 不变）；切到 Inbox push 并只携带过滤（搜索清空）；浏览器 Back/Forward 恢复各自 query 与 UI；刷新恢复 search + filter。
  - Agents：`#/agents` → `#/agents?agents=models` push；Back/Forward 切换子 tab；刷新恢复 models。
  - Settings：打开 push `?settings=appearance`；切分区 replace 为 `?settings=general`；Back 关闭并去掉 query；Forward 重开该分区；X 通过历史关闭；冷深链打开 `settings=general`，冷关闭 redirect 回 `#/today`（index 0）。
  - 浏览器历史状态：`history.state` 含 `__todo/index/key/from/scroll`；Header Back/Forward 与浏览器 Back/Forward 光标一致；快捷键事件正常。
- **P0 回归 19/19 通过**：原 `tests` 之外重跑 P0 Edge headless 脚本（关闭 TaskDetail/Memo、删除实体守卫、unknown/stale hash、冷深链、`open:uri` 启动前排队）全部保持通过。

## 未做 / 下一阶段

- **P2**：暂不引入 React SPA 路由库（决策卡保留登记；无代码动作）。
- 尚未进 URL：`selectedCommit`、`roomId`、Research 内部筛选、文档折叠、CodeView 文件等；滚动恢复不含看板列内部 / Memo 分栏 / TaskDetail 正文；Settings 未改 sheet/页面化。
- 工作区改动尚未提交 git（等待指示）。
