# Stage 44 — 看板上的施工反馈 + Dock 里的常驻 Agent

别名：autopilot 可见性。代码：`41ff86b`（看板条带 + 绑定进 Redux）、`Stage 44 后续`（Dock）。

## 讨论（来自卡片 `task_b47612177b9a` 的 memo）

> 「Agent 正在施工，拖动 task card 直接开工，我想 Agent 直接住在 Dock 栏里，
> 这样任务的指向性更强一点，dock 的 Agent 鼠标 hover 可显示是否在线，模型是什么。」

再读：**卡片上不需要看到「具体在改哪个文件」**，只要有「有人在干、干了多久」这种反馈就够了；
具体内容属于任务聊天。

## 实现

### 1. 看板卡片（`TaskRow` + `lib/autopilotUi.ts`）

- 跑着的卡：标题下一行 `⟳ pi 0:15 正在施工 ⏹`
  - `ui.autopilotLive[projectId] = { taskId, executor, startedAt }` 由 `lib/autopilot.ts` 在 run 开始/结束时镜像进 store；
  - 用时在卡片本地每秒 tick（`formatElapsed`），不每秒 dispatch；
  - ⏹ 直接 `stopAutopilot(projectId)`。
- 排队中的卡：`排队第 2 位`（`queuePosition`），悬停解释原因。
- 中止的卡：红字 `已中止 · 超时（300 秒没有结束）`，取自最新 `AgentRun.error`（`selectLatestRunByTask` + `failureForCard`），
  卡片离开 Doing / 交验收后自动消失。
- **不显示**工具名、命令、模型流式文本——这些留在任务聊天。

### 2. 绑定进 Redux（顺手修的老问题）

`ui.autopilotConfigs` + `setAutopilotConfigs` / `patchAutopilotConfig`；
`loadAutopilot` / `saveAutopilot` 同步 dispatch，`TaskRow` / `SeatBar` 改用 selector。
→ 绑定后卡片右键菜单立刻有「Start pi on this card」；整页刷新后项目头不再显示 `○ pi`。

### 3. Dock 常驻 Agent（`components/DockAgent.tsx`）

- Dock 最左侧一个 Agent 图标，后面是分隔线：`[🤖 | board …]`
- 待命：绿色小点；跑着：图标 accent 色 + 呼吸环 + 琥珀色状态点。
- hover 打开面板，点击钉住面板（否则面板里的按钮够不到）：
  - 待命：`● Agent 待命` / `N 个项目开着自动开工` / [智能体与模型]
  - 跑着：`⟳ pi 正在施工 1:00` / 任务标题 / 项目 · 排队 N / [打开任务] + `模型 xxx`
- 模型只在执行者是 agent（`agent:<id>`）时显示（`AgentProfile.modelId → AgentModel.label`）；坐席按自己的 CLI 配置跑，不显示模型。

## 验证

- `npx tsc -b` / `npx oxlint` 干净；`npx vitest run` **354 passed**
  - `tests/autopilotUi.test.ts`：时钟格式（含负数）、活动行、队列位次、失败行只在 Doing 显示
  - `tests/autopilotFlow.test.ts`：live 镜像只有 executor/startedAt，tool/delta 不污染；done 清条；error 留痕并在下一轮清除；绑定进 store
- 真窗口（Autopilot Sandbox）：
  - 拖 `src/format.mjs` 卡进 Doing → 卡片条 `⟳ pi 0:04 正在施工`，Dock 图标变色呼吸；
  - run 结束后卡片进 DONE，Dock 回到待命；
  - Dock 面板待命态：`Agent 待命 · 2 个项目开着自动开工 · [智能体与模型]`；
  - Dock 面板施工态：`pi 正在施工 1:00 · src/parse.mjs — 实现 parseQuery(str) · Autopilot Sandbox · [打开任务]`。

## 没做 / 后续

- **拖卡到 Dock 图标即开工**（磁吸 + 发光）：Dock 目前只显示，不接收 drop。
- 完成气泡（"✅ 做完了，点击看结果"）：现在只有右下角 toast。
- Dock 右键快捷指令库、`Cmd+Space` 直接投喂。
- 坐席的模型展示（`agents.models` 为空时无模型可显示）。
- 300 秒硬超时仍会把干完的活判 error（`task_fe51fd943e6a`）。

## Stage 44 续 — Dock 从「显示」变成「入口」（commit 待记）

按卡片 memo 的顺序把剩下的四件做了：

1. **拖卡到 Dock 图标即开工**
   - `ui.draggingTaskId`（Stage 46）由 `KanbanBoard` 的 dragstart/dragend 写入，Dock 读它：图标放大、accent 描边 + 发光，上方浮出 `松手交给它开工`。
   - `onDragOver` + `onDrop`：落点即「交给它」——卡片进 Doing + `maybeStartAutopilot`，与看板 Doing 列同一条路径。
   - 纯函数 `dockDropPlan({ stage, hasBinding })` → `start | already | refuse`；没绑定不开工，只 toast 提示（否则看起来像手势失败）。
2. **完成气泡**（`ui.autopilotBubble`）
   - run 结束（成功/失败）时写入 `{taskId,title,ok,at}`，Dock 上方冒「✅ 做完了 · 点击验收」/「⚠️ 中止了 · 点击看原因」，点击打开任务，12 秒后自己淡出；面板打开时让位。
3. **右键快捷菜单 + 一句话交办（⌘J）**
   - 右键 Dock 图标：打开任务 / 停止这次运行 / 交给它一件事 / 智能体与模型。
   - `⌘J` 打开面板里的输入框，回车把这句话变成项目里的一张 doing 卡片并开工（`ui.autopilotInputOpen`）。
   - 落在哪个项目：`handOverProject()` —— 正在跑的卡 → 刚完成的卡 → 当前打开的项目 → 只有唯一绑定项目；多项目并存且都不明确时**拒绝并提示**（这条是踩出来的：最初的实现退回「第一个绑定项目」，把测试卡建到了 TinyTodo 仓库里）。
4. **坐席也显示模型**
   - agent 执行者显示绑定的 `AgentModel.label`；坐席显示它的偏好模型（`seatInfo().models`），没设置时写 `pi 默认模型`。

验证：`tsc -b` / `oxlint` 干净，`vitest run` **357 passed**（新增 `dockDropPlan`、`handOverProject`、气泡断言）。真窗口：拖卡到 Dock 开工、⌘J 交办（卡片进 sandbox 并开工）、右键菜单、`pi 默认模型` 均截图确认。

踩到的两个问题（另开卡）：
- 一个 seat run 的进程结束但页面没收到 done/error 时，`AgentRun` 会一直 `running`，只有重启才被标 `interrupted`；期间该项目的自动开工被自己挡住。
- 调试中 App 进程消失过一次（当时正在点「停止这次运行」，且有一个误建的 run 在 TinyTodo 仓库上跑），原因未确认；之后用 `tinyjs dev` 重新拉起。

## Stage 47 — Dock 快捷指令（总结过期任务 / 规划明天）

卡片：`tiny-todo://tasks/task_fd435d7e5ce9`。

- **独立路径，不建卡**：`src/lib/dockCommands.ts` 从 `ui`/store 里的未完成卡片拼一段 prompt，
  交给 `agents:dispatch`（Stage 11，已有 AgentRun 记账），答案显示在 Dock 面板里。
- 纯函数：`dockCommandPrompt(id, { today, lang, tasks })`（中英两套措辞、40 张卡上限、空清单写 `(none)`）、
  `dockCommandTasks(state)`、`firstReadyAgentId(state)`（第一个启用且模型可用的 agent）。
- 状态：`ui.quickCommand = { id, status: running|ok|error, text, error }`，**单飞**：跑着的时候再点忽略。
- 面板：可滚动答案区（`max-h-44`）+ `复制` + `再问一次`，错误红字显示；不写聊天、不建卡、不自动重试。
- 右键菜单：`总结过期任务` / `规划明天`（夹在「交给它一件事」和「智能体与模型」之间）；点它会把面板钉住，答案直接可见。
- 没有可用 agent 时 toast：`没有可用的 agent——先在智能体页绑定模型`。

验证：`tsc -b` / `oxlint` 干净，`vitest run` **364 passed**（`tests/dockCommands.test.ts` 7 条：两种 prompt、空清单、中文、上限、agent 选择）。

**真窗口验证（2026-12-12 上午）**：
- 右键 → `Summarise what is overdue`：面板显示「asking…」→ ~1s 出答案（Owly / `AgentRun status=ok`），列出 `Tiny-Todo Init` 已过期 2 天、`Migrate to Obsidian` 临近、今天那张 Dock 卡；
- 右键 → `Plan tomorrow`：给出带理由的有序建议；
- 两次前后任务总数 178 / open 50 **不变**——确实没建卡；答案可滚动、有复制/再问一次。
- 修掉两个日期 bug：`today` 原来用 UTC（07:30 CST 会算成昨天）→ 改用 `dayKey()`；"明天"的日期现在写进 prompt（模型原先按 today 推断，说成“明天 2026-12-12”）。

## Stage 48 — 链接形态的复制 + app 内跳转

卡片：`tiny-todo://tasks/task_947799af6817`「拷贝Task或者 memo内容为链接形式，app内跳转」。

- **`src/lib/todoLinks.ts`**：把原来只活在 `App.tsx` 的 `open:uri` 路由搬出来，
  `navigateTodoLink(href, ctx)` / `routeTodoLink(link, ctx)`；OS 交进来的链接和 app 内点击走同一条路。
  - 顺手修正：先校验目标再切视图（原来「项目存在但任务不存在」会先跳项目再报错）；项目视图只切一次。
- **app 内点击**：`MemoEditor` 预览的锚点处理改成「todo 链接 → 内部导航，其他 → `openExternal`」。
- **复制为链接**：
  - 任务右键新增「复制为链接（标题+链接）」→ `[标题](tiny-todo://projects/…/tasks/…)`；原来的裸 URI 还留着给 agent 用。
  - **卡片详情头部**（补充）：右上角加了链图标下拉，和右键菜单同样的两项——卡片打开时才是真正阅读一张待办的地方，此前只能回列表/看板右键。原「创建副本」图标从 `Copy` 换成 `CopyPlus`，不再和复制链接混淆。
  - **卡片内的 memo 行**（补充）：hover 时行尾浮出链图标下拉，可直接复制 `[memo 标题](tiny-todo://memos/…)` 或裸 URI，不必先打开 memo（编辑器头部原有同款按钮保留）。
  - memo 头部新增同款按钮（标题或正文首行作为链接文字）。
  - **提示里带上内容**：`task.linkCopied` 改成 `已复制 {{uri}}` / `Copied {{uri}}`，任务三处（右键裸 URI、右键标题+链接、卡片头部）都传实际文本；复制失败时不再谎报成功，直接把文本放进 toast 供手动选取。
- 测试：`tests/todoLinks.test.ts` 7 条（任务/备忘录/带任务的备忘录/skill/按 key 或 id 找项目/失效链接只 toast/忽略非 todo 链接）。

真窗口验证（2026-12-12）：
- 在“Tiny-Todo Init”卡片下建了 memo，正文四条链接；预览里点「Autopilot Sandbox 那张 math 卡」→ 应用切到 Autopilot Sandbox 项目并打开 `src/math.mjs — 实现 sum(nums)` 的任务详情，memo 关闭。
- 卡片内复制（headless Chrome 走 CDP 驱动真实库，`task_5e96cc5a9d18`，无项目、3 条 memo）：
  - 头部菜单两项 `复制为链接（标题+链接）` / `复制链接` 都在；前者剪贴板得到 `[TinyJS-Sync-Architecture](tiny-todo://tasks/task_5e96cc5a9d18)`，后者得到 `tiny-todo://tasks/task_5e96cc5a9d18`，toast 都是 `已复制 <同一段文本>`。
  - memo 行 3 个链按钮；点第一条得到 `[Talk with DSH4.1 flash 1017](tiny-todo://memos/memo_dd3d16bdfee6)`，toast 同样带内容。

## Stage 49 — 项目页默认落在看板

- `ProjectView.TABS` 把「看板」提到第一位（其次是概览、列表），`PROJECT_TABS`（`store/uiSlice.ts`）同步顺序。
- 默认页签从 `home` 改成 `board`：还没为该项目记过页签时，打开项目直接是看板；用户手动切过的项目仍记住上次那一页（`ui.projectTabs` 逻辑不变，`openProjectChat` 依旧落到 `chat`）。
- 校验：`tsc -b`、`oxlint`、`vitest run`（390 passed）、`npm run build` 全部通过。

## Stage 50 — memo 正文按需加载（摘要 + `memo:get`）

卡片：`tiny-todo://projects/tinytodo/tasks/task_ef4af7a22bfc`（调研见 memo `memo_0f763b6a7b80`）。
问题不是「正文没进数据库」——它一直在 `todo.db` 里；问题是**整库全量读写**：`load`/`save`/`sync:remote`
每次都把 74 条 memo（payload 207 KB，单条最大 8.7 KB）连同任务一起搬来搬去。

- **模型**：`Memo` 增 `bodyLoaded` / `excerpt`（`LIBRARY_VERSION` 12 → 13）。
  库里/DB 里始终是整条；跨 tiny API 到页面的只有**摘要**（标题 + `excerpt` + `bodyLoaded: false`）。
  `normalizeMemo` 认 `bodyLoaded`（缺省为 true，兼容老库与导出）；摘要行即使混进 body 也会被丢掉，不会带着半截正文满世界跑。
- **摘要**：`memoExcerpt(body, 160)`（`src/shared/library.ts`，纯函数，页面与后端算出同一个串）：
  去围栏代码、图片、链接目标、标题/列表/引用标记与强调符，折行后截断加 `…`。
  `MemoSection`、`ResearchPanel`、复制链接的文字都用它，不再为了 88 字预览去解析整篇 markdown。
- **按需取正文**：新 tiny API `memo:get({ id })`；页面 `src/lib/memoBodies.ts` 的
  `ensureMemoBody(id)` 拉一次并写回 entity（`memoBodyLoaded` reducer，**不动 `updatedAt`**——读不算改）。
  打开 `MemoEditor` 时自动取；取到之前编辑区显示「正在加载备忘录…」，工具栏按钮在此期间不生效。
- **保存不再回涨**：`save` 回包用 `withMemoSummaries(merged, incoming)`——页面已经有正文的那几条原样返回，
  其余的裁成摘要。于是页面送 `A` 就读回 `A`，`flush()` 的 `serialize()` 比较不会每存一次都判定“远端变了”。
- **正文不会被摘要写没**（三个入口都堵住）：
  1. `mergeLibraries` 的 memo 走 `mergeMemos`：时间戳更新的摘要行赢元数据，但**输家的 body 被收养**，
     不会用 `''` 覆盖磁盘上的正文；
  2. `writeToStore` 前 `withStoredMemoBodies`：仍是 `bodyLoaded: false` 的行，从 SQLite 现存 payload 里
     把正文补回来（导出被裁、或页面第一次就只带摘要时，这是唯一的正文来源）；
  3. DB 侧不需要特判——写进去的永远是补全后的整条。
- **`todo.json` 仍保留正文**：它是 `openDatabase` 数据库损坏时的重建源，裁掉就等于把“DB 挂了就丢正文”
  写进设计。导出体积不变（615 KB），换来的是恢复路径完好；页面内存、IPC、MCP 侧才是这次省的。
- **其他正文读者**：卡片「创建副本」先 `ensureMemoBody` 再复制（否则复制出空 memo）；
  Research 的「生成跟进任务」先取正文再起草。研究面板的引用仍只读 `excerpt`。
- 测试：新增 `tests/memoBodies.test.ts` 11 条（摘要剥离/截断、摘要行不被 normalize 造出正文、
  `withMemoSummaries` 只裁调用方没有的那几条、合并时“更新的摘要不覆盖更旧的正文”）。
  `scripts/backend-smoke.mjs` 补 7 条真后端断言：`save` 回显正文与 `excerpt`、`load` 只给摘要、
  `memo:get` 取回正文、**只带摘要的 save 不把磁盘正文清空**、未知 id 返回 null。

校验：`tsc -b`、`oxlint`（1 个既有 warning：`MemoEditor` 同步远端改动的 effect 里 setState）、
`vitest run` **401 passed**、`npm run build`、`npm run smoke:backend` 全绿。
