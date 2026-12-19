# Workbench Engineering（第 7 章）与本项目结合报告

> 来源：*Agentic Software Engineering*（`AgenticSE_Book.pdf`）§7 Workbench Engineering: Two modalities, two environments（§7.1–§7.8）
> 对照项目：Tiny-Todo（Stage 73 聚焦任务管理、pi-only；Stage 77 已落地人类信箱 P0/P1）
> 关联文档：[`Research/人类信箱调研报告.md`](./人类信箱调研报告.md)
> 结论先行：**Tiny-Todo 已经具备「任务卡 = 工作包」的底座和人类信箱雏形，真正缺的是两块：人类侧的「交付包 / 增量评审 / 计划账本 / 可寻址反馈」，以及 AI 侧的「自动证据采集 / 状态自述 / 隔离与可复现」。** 不建议照搬书里的企业级 fleet、角色路由、pipeline 编排和 N-version 对比；按「派生优先、按需落表」分 5 步补齐即可。

---

## 一、第 7 章在讲什么

### 1.1 核心命题

第 7 章认为，团队规模下**界面本身就是瓶颈和控制点**。它要求把工作台拆成两个模态、两个环境：

| 工作台 | 服务对象 | 目标 | 书里的关键词 |
| --- | --- | --- | --- |
| **人类指挥环境（Human Command Environment）** | 人 | 压缩信任决策、突出风险、渐进披露 | inbox、交付包、delta-first、计划账本、可寻址评论、直接介入 |
| **AI 执行环境（AI Teammate Execution Environment）** | Agent | 快循环、安全、自给自足 | 结构化反馈、hermetic 执行、自动证据、并行与健康监控、成本可见、安全默认 |

一句话：**人类要「决策就绪摘要」，Agent 要「hands / eyes / safe runways」；协作的默认单位是可路由、可追踪的 packet（数据包），不是聊天记录。**

### 1.2 人类指挥环境的四个硬能力（§7.2）

1. **Delta-first review**：所有评审面默认显示「自上次人工触碰以来改了什么」，代码、brief、plan、evidence 都如此。
2. **Plan review as first-class**：把概念计划（conceptual plan）与实践计划（executed plan）对比，标出偏差并链接到理由和证据。
3. **Progressive disclosure**：第一屏只放「要什么决定、风险档位、关键证据结论、最小摘要」；日志、trace、长 diff 放在钻取链接后面。
4. **Surgical, addressable feedback**：评论锚定到具体 plan step / claim / diff hunk / evidence item，可定位、有状态、有解决记录；Agent 的回应必须回链到评论并展示它带来的**具体 delta**。

外加一个常被忽略的模式（§7.2 / §7.4.7）：**drop-down intervention with traceable intent**。人可以直接下场做一次小修改（进入 IDE / 分支），但系统必须把它记成一等事件：改了什么、为什么改、如何更新 executed plan。

### 1.3 八条实践、八种模式与五个反模式

- **实践 1–2**：先定义「铺好的路」，让 packet 成为一等对象；给人类「一个对多个」的 fleet 视图和 delta 视图，支持「状态 / 意图 / 下一步风险」自述包。
- **实践 3**：用 delta-first、计划账本、可寻址反馈压缩信任决策。
- **实践 4–6**：AI 执行面要能完成「取上下文 → 改代码 → 跑测试 → 看失败 → 迭代」闭环；证据自动采集（工具输出、环境版本、依赖快照、关键 trace）；安全默认（最小权限、mission-scoped 工具、受控 secrets、高风险结构化审批）。
- **实践 7–8**：像生产平台一样运营工作台（摩擦信号、fleet 健康），以及企业级指挥中心（正在做什么、花多少钱、在哪里相关失败）。
- **模式**：工作台分离、Inbox not interrupt、N-version 对比、全工件 delta-first、计划账本与分歧图、可寻址行内评论、可追踪的直接介入、hands-off execution。
- **反模式**：Chat-as-IDE、叙事式评审/模糊反馈、工具贫困/人类复制粘贴日志、无成本与健康控制的无界并行、默认不安全的执行环境。
- **度量（§7.7）**：人类介入率、咨询包决策时长、会议负荷趋势、审批可复现率。

### 1.4 必须做的裁剪

书的前提是「多人团队 + 大量并行 AI 队友 + 企业级吞吐」。Tiny-Todo 的现实是：

- 单用户本地桌面应用，Tailnet 同步同一份库；
- Stage 73 已主动收缩为 **pi-only 坐席 + 聚焦任务管理**，删掉了 Chat / Rooms / 多模型 provider；
- 外部 Agent 通过 MCP 协作，T3 Code 目前只做只读发现；
- 现有数据已经以 Task / Memo / Proposal / AgentRun / ResolutionRecord / Stage 文档 / AGENTS.md / skills 的形式存在。

因此：**取它的产品思想与信息结构，不取它的组织架构。** 术语上，「packet」在 Tiny-Todo 里优先落到已有实体或**只读派生模型**上，不另起一套与 Task 并行的待办系统。

---

## 二、本项目现状盘点

### 2.1 已有的强基础

| 能力 | 现有实现 | 说明 |
| --- | --- | --- |
| 稳定标识与深链 | `tiny-todo://` 路由、`src/shared/uri.ts`、MCP resources | packet 的「durable link」已经成立 |
| 任务卡即工作包 | `Task`（notes / checklist required / reviewAt / reviewNote / commit / machine / model / proposalId） | 验收标准、退回原因、工作落点都挂在卡上 |
| 证据门禁 | `RunVerification`（commands / tests / failures / diff / source / recordedAt）、MCP `record_verification`、`gradeTask` 四档判定、`ReviewPanel` 先证据后验收 | 已体现「证据而不是自述」，Stage 53/56/79 |
| 待决队列 | `collectDecisionItems` + `DecisionsView` + `DecisionCard`（review / run-failed / proposal-ready、结构化选项、推荐项）、健康接口 `HealthDecisions` | Stage 77 人类信箱 P0；已有「Inbox, not interrupt」雏形 |
| 决议留痕 | `ResolutionRecord`（review-accept / review-return / proposal-close，grade + 证据元数据快照）、`ResolutionTimeline`、MCP `list_resolutions` | Stage 77 P1；同步到 library / board.json，可回看 |
| 提案聚合 | `Proposal` 同源聚合、父子嵌套、`backlog / drafting / active / done / archived` 状态机 | 适合作为「mission」层的轻量载体 |
| 派单契约 | `buildDispatchPrompt`（目标 / 验收标准 / AGENTS.md / 退回原因 / 交付要求）、`reviewPromptBlock` | mission brief 已有 70% |
| 项目策略 | `ProjectPolicy`（approval: read/confirm/trust；verification: required/optional） | 已有粗粒度安全与证据门禁 |
| 执行与调度 | pi RPC 坐席（`backend/seatRuntime.ts`）、Autopilot 拖入 Doing 自动执行、单卡单项目 single-flight、FIFO 队列上限 5、超时/中断恢复、权限确认弹窗 | Stage 31/39/73 |
| 失败回流 | 退回时写入 `Stage/Lessons.md`；失败测试定位 + 返工模板 | Stage 57/79 的持续改进雏形 |
| 项目上下文 | README / AGENTS.md / Stage 文档 / Snapshots / Git tab / Code tab / 任务 commit diff（`TaskDiffDialog`） | 人在应用内能读代码与历史 |
| 知识路由 | 技能目录 + 项目挂载 + MCP `route_skills` / `read_skill`；六步法 GLOSSARY / ADR / Open Questions（`get_alignment`） | 可作为 mission brief / packet 的知识来源 |
| 可观测基础 | `/health`、Runtime status、Audit（本机 SQLite 元数据）、Blackboard 协同任务/共享状态/事件 | 运行态数据已有一部分 |
| 审计与助手 | Assistant 工具循环（只读自动、写入确认）、审计来源 `assistant`、MCP 工具治理（9 个 family、逐工具开关、annotations、`capabilities`） | 执行面已有权限边界骨架 |

### 2.2 逐项对照第 7 章

| 书里的能力 | 现状 | 成熟度 | 主要缺口 |
| --- | --- | --- | --- |
| 稳定标识 / durable linking | `tiny-todo://` 全覆盖 | ✅ 已有 | 无 |
| Human Inbox（待决队列） | `Decisions` 视图 + 结构化选项 + 计数 | 🟡 部分 | 只有 3 类：待验收、失败运行、可收尾提案；没有「进行中 / 需要咨询 / 最近决议」；无「自上次查看后的变化」 |
| Mission Brief（任务简报） | 卡片标题/备注/清单 + 提案 goal + 派单模板 + 项目规则 | 🟡 部分 | 没有显式「非目标 / 约束 / 自治边界 / 证据义务」模板；靠 prompt 拼接而非结构化字段 |
| Merge-Readiness Pack（交付包） | `ReviewPanel` 展示最新 run 证据 + 验收项；`TaskDiffDialog` 看 commit diff；`ResolutionTimeline` 看历史 | 🟡 部分 | 证据只看单次 run 元数据；任务详情 / Review / Diff / Memo / 提案仍需人自己拼；没有统一「交付包摘要」入口 |
| Delta-first review | 代码 diff 已有；`ResolutionRecord` 有时间线 | ❌ 缺失 | 没有 baseline / 「自上次评审以来」的变更清单（brief、checklist、证据、run、commit 都缺） |
| Plan Ledger（概念计划 vs 执行计划 + 分歧图） | checklist 可视为计划；run / resolution / lessons 记录执行 | ❌ 缺失 | 没有对比面；没有偏差、触发原因、批准/升级链接 |
| 可寻址行内评论 + 回链响应 | 只有 task notes / memo / 单条 `reviewNote`；MCP 可写 memo | ❌ 缺失 | 反馈无法锚定到 checklist item / evidence / evidence 项 / diff 文件；无状态、无 resolution；Agent 回复无法链接到它带来的 delta |
| Consultation Request（异步咨询） | 只有同步的权限确认弹窗、Assistant 写入确认 | ❌ 缺失 | 外部/内部 Agent 不能带选项、推荐、风险、证据链接来「问人拍板」并异步取回答案 |
| Drop-down intervention with traceable intent | 人能直接编辑任务/代码；audit 只在本机 SQLite 记元数据 | 🟡 部分 | 介入不是可同步的一等事件；未回写 executed plan；未与决议/证据关联 |
| AI 执行闭环 / hands-off | pi 在项目 cwd 运行；工具事件只收 name/status/toolCallId；队列、超时、权限门已有 | 🟡 部分 | 工具参数/结果不落证据；证据主要靠 Agent 主动调 `record_verification`；无运行清单（git sha / 环境 / 依赖 / diff 自动采集） |
| 结构化反馈 | 测试/退出码/失败定位有 schema；`gradeTask` 分档 | 🟡 部分 | 依赖 Agent 自觉回报；无自动观测；无静态检查/安全扫描/benchmark 等分类；没有「reproduce 同一检查」 |
| 安全默认 / 最小权限 | `ProjectPolicy.approval`、权限确认弹窗、MCP 工具策略、项目访问边界 | 🟡 部分 | 不是 per-run / per-task 工具范围；无 workspace 隔离（直接在项目根目录改）；审批决定不进入可同步记录；无 secrets 策略 / 回滚快照 |
| 并行与成本/健康可见 | Health 的 seats/tasks/decisions/queue、SeatBar、autopilotLive；队列上限 5 | 🟡 部分 | 无按项目/按 run 的耗时、token/成本、失败聚类；进行中的 run 不在待决队列里；无「状态 / 意图 / 下一步风险」自述 |
| 运营与度量 | `/health`、Runtime logs、Audit 设置页、`Stage/Lessons.md` | 🟡 部分 | 无人类介入率、决策时长、审批可复现率、重复失败率等本地指标 |
| N-version 对比 | 无 | ⏸ 暂缓 | 单 pi 坐席、本地单人，收益低；等真的需要多候选方案再评估 |
| Pipeline 编排 / 角色路由 / 会议度量 | Stage 73 已删 Rooms / Chat；无角色体系 | ⛔ 不做 | 与单人本地任务工作台定位不符；会议负荷不适用 |
| 架构可视化 / fleet 指挥中心 | Git tab、项目页、Blackboard 面板 | ⏸ 低优先 | 单用户下「fleet」= 少量 run，先做「运行列表 + 证据」即可 |

### 2.3 三个主缺口

1. **人类侧**：已有「待决队列」，但每个待决项还没有成为**决策就绪的交付包**——缺 delta、缺计划对比、缺锚定反馈，人仍要跨页面拼证据。
2. **Agent 侧**：已有执行与证据 schema，但证据采集仍偏「Agent 自觉」，缺少**自动运行清单、环境/依赖 provenance、结构化进度自述、隔离与复现**。
3. **协作协议层**：缺**异步咨询请求**与**可寻址评论/介入留痕**，所以外部 Agent 的「问人」和人的反馈仍容易退化成 memo 叙事或同步打断。

---

## 三、设计原则（结合本项目约束）

1. **Task card is the packet**：先把现有实体投影成 packet 读模型，不轻易建第二套待办；只有「需要独立生命周期、状态和跨端同步」的咨询/评论才考虑落库。
2. **派生优先**：`collectDecisionItems` 的模式可复制——纯函数读模型放 `src/shared/`，UI 只接 props，动作回落到现有 reducer。
3. **两个工作台分离但共享标识**：人类侧用摘要/链接/渐进披露；Agent 侧用 MCP/结构化数据；双方永远引用同一个 `tiny-todo://` 和同一份 library。
4. **隐私与元数据边界**：证据继续只存元数据（命令、退出码、测试计数、失败定位、diff 统计），不存日志正文、stack trace、secrets；截图/日志通过链接指向外部位置。
5. **单人本地 + pi-only**：不做角色路由、组织审批、会议指标；外部 Agent 经 MCP 接入（T3 Code 目前只读）。
6. **工程约束**：`src/components` 单文件 ≤ 400 行（`npm run check:size`）；en/zh 文案同步；新增实体要同步 `LIBRARY_VERSION`、SQLite schema、`board.json`、同步合并、MCP 工具治理和测试。
7. **Inbox, not interrupt**：权限确认等安全门保持同步；咨询、交付、失败、可收尾事项进入队列。

---

## 四、还需要哪些功能模块

### 4.1 模块总览

| # | 模块 | 对应书里 | 优先级 | 是否改库/schema | 核心价值 |
| --- | --- | --- | --- | --- | --- |
| M1 | **交付包 / Readiness Pack 视图** | §7.2、§7.3.5、§7.4.4 | **P0** | 否（派生读模型） | 第一屏给齐要决定什么、证据结论、缺口、链接 |
| M2 | **增量评审 Delta-first** | §7.2、§7.3.3、§7.4.4 | **P0** | 先派生；字段级 diff 再评估轻量 baseline | 只读「自上次决议/查看后的变化」 |
| M3 | **自动证据采集与运行清单** | §7.3.4–7.3.5、§7.5.3 | **P0** | 追加字段（向后兼容） | 不再靠人贴日志/求 Agent 回报；run 自带 provenance |
| M4 | **结构化咨询请求 Consultation** | §7.2、§7.3.2、§7.4.2 | **P1** | 是（新集合，或先 memo 模板实验） | 外部/内部 Agent 异步请人拍板，答案写回决议 |
| M5 | **计划账本与分歧图 Plan Ledger** | §7.2、§7.3.3、§7.4.5 | **P1** | 否（优先派生） | 对比概念计划 vs 执行计划，标出偏差与理由 |
| M6 | **可寻址评审评论 Anchored Comments** | §7.2、§7.3.3、§7.4.6 | **P1** | 是（新集合） | 评论锚到 checklist / evidence / diff 文件；Agent 回链 delta |
| M7 | **可追踪的直接介入 Intervention** | §7.2、§7.4.7 | **P1–P2** | 扩展 `ResolutionKind` 或事件流 | 人改了任务/代码也留痕，并更新执行计划 |
| M8 | **安全默认与可复现执行 Safety / Hermetic** | §7.3.4、§7.3.6、§7.4.8、§7.7.4 | **P2** | 追加 run 清单字段 | per-run 权限范围、workspace 隔离/回滚、审批留档、重放验证 |
| M9 | **运行自述 State / Intent / Next Risks** | §7.3.2、§7.4.8 | **P1** | 追加 `AgentRun` 字段 | 人类不用开终端就知道它现在做什么、接下来做什么、风险 |
| M10 | **本地度量与运营面板** | §7.3.7、§7.7 | **P2** | 否（派生） | 介入率、决策时长、失败聚类、可复现率 |

> 注：M1–M3 是「把现有半成品闭环」，建议最先做；M4/M5/M6 是第 7 章的核心增量；M7–M10 可在前面跑顺后再推进。

### 4.2 P0 模块详述

#### M1 交付包 / Readiness Pack 视图

- **问题**：已有证据、验收、diff、决议，但分散在 `ReviewPanel`、`TaskDiffDialog`、`ResolutionTimeline`、`TaskDetail`、`ProposalsPanel`；人还是自己拼「这个卡值不值得通过」。
- **实现**：
  - 新增 `src/shared/readiness.ts` 纯读模型：`buildTaskPack(library, taskId)` / `buildProposalPack(library, proposalId)`，输出固定四段：
    1. **Decision requested**：通过 / 退回 / 收尾 / 查看失败（用 `decisionChoices` 的口径）；
    2. **Risk & grade**：`gradeTask` 档位、`priority`、是否返工、等待时长、未满足必须项；
    3. **Evidence outcomes**：命令数/失败数、测试 passed/total、diff 统计、失败测试定位（`evidenceCounts` 复用）、commit / 分支 / 机器 / 模型；
    4. **Provenance & links**：最新 `runId`、`ResolutionRecord` 摘要、任务 / 提案 / diff / memo / Stage 链接。
  - UI：`DecisionCard` 增加「展开交付包」（默认折叠，符合渐进披露）；`TaskDetail` 顶部（或 ReviewPanel 上方）同样展示；项目提案收尾时聚合子卡交付包摘要（子卡通过/退回/证据缺口）。
  - 页面**不新增表、不改同步**；保持 `DecisionEvidence` 为可复用子组件，注意 400 行预算，新面板放 `src/components/decisions/` 或 `src/components/taskDetail/`。
- **验收**：人只看队列第一屏即可做验收/退回决策；点链接能到 diff / run / memo；所有数字来自元数据，不出现日志正文。

#### M2 增量评审 Delta-first

- **问题**：Agent 迭代快，但人每次打开都像第一次读；`reviewNote` 只保留最新一次，`ResolutionTimeline` 有历史时间点但没有「变化清单」。
- **实现（先轻后重）**：
  - **第一版派生**：以最近一次 `ResolutionRecord.decidedAt`（或本机 `reviewedAt`，先用设备级 `app.store`，不进同步）为基线，展示：
    - checklist 新勾选 / 新增项（可比较 resolution 快照中的 `grade` / 未满足项，或先只标「验收状态已变」）；
    - notes / 标题在基线后的 `updatedAt` 变化标记（不存全文 diff，只提示「已修改」并可跳转）；
    - 基线后新出现的 `AgentRun`（次数、状态、耗时）；
    - `commit` 变化；
    - 提案下新增/完成的子卡与子提案。
  - **第二版（若需要字段级 diff）**：在 Task 上追加轻量 `reviewBaseline`（如 `reviewedAt`、checklist 快照 id/done、notesHash、latestRunId、commit），随 library 同步；或存 `ReviewSnapshot` 集合。优先验证第一版是否已经够用。
  - UI：`Decisions` 卡片显示「自上次后：+2 项 / 新 run / 新 commit」；任务详情加「自上次评审以来」折叠块。
- **验收**：同一任务二次待验收时，人能在 10 秒内说出「和上次相比改了什么」；不出现整段重复正文。

#### M3 自动证据采集与运行清单（执行平面）

- **问题**：`record_verification` 依赖 Agent 自觉调用；`seatRuntime.ts` 目前只从 pi 事件里拿 `toolName / status / toolCallId`，没把工具结果、git 状态、环境版本、依赖快照写入 `AgentRun.verification`。这就是书里的 *tool poverty / human copy-paste loop*。
- **实现**：
  - **Run Manifest**（扩展 `AgentRun.verification` 为可选字段，保持旧数据兼容，`normalizeRunVerification` 兜底）：
    - `startSha` / `endSha` / `branch` / `dirtyBefore` / `dirtyAfter`；
    - `cwd`、`node` / `pi` / app 版本（后端可采集的轻量版本串）；
    - `dependencyDigest`（如 lockfile 的 sha256 前缀，不存包列表正文）；
    - `toolCalls`：名称、次数、成功/失败计数（若 pi RPC 提供命令参数摘要则只存命令名/退出码，不存 stdout/stderr 正文）；
    - `source` 扩展 `'run'`（自动采集）或保留 `auto` 标志，与 `'agent' / 'manual' / 'git'` 并存。
  - **采集点**：`backend/seatRuntime.ts` 在 pi run 开始/结束、tool_execution_end 时累计；`src/lib/autopilot.ts` 在 run 结束时调用后端 `git` 读 diff 统计（复用 `backend/git.ts`）合并写入；`record_verification` 仍可补充测试/失败定位，合并时保留自动 provenance，不互相覆盖。
  - **合并规则**：自动字段优先（git/diff/env），Agent 字段补充（tests/failures/commands），`recordedAt` 更新；空证据不再等于「没跑过」。
  - 若 pi 协议拿不到命令/退出码，至少自动拿到 git diff/环境/时长/tool 统计，并在 `ReviewPanel` 明确区分「自动观测」与「Agent 自报」。
- **验收**：在本地 repo 跑一次 autopilot，无需 Agent 调 MCP，`AgentRun` 就有 sha/diff/环境/工具统计；旧证据仍能通过 `normalizeRunVerification`；`gradeTask` 不受破坏；所有测试通过。

### 4.3 P1 模块详述

#### M4 结构化咨询请求（Consultation Request）

- **问题**：外部 MCP Agent / pi 遇到边界只能写 memo/notes 或同步弹权限窗；书里强调 *Inbox, not interrupt*，咨询应成为可异步回答的 packet。
- **实现**：
  - 最小字段：`id / projectId / taskId? / proposalId? / question / options[{id,label,tradeoff,recommended?}]（≤4）/ recommendation / riskNote / blocking / status(open|answered|canceled) / answer{optionId, note, decidedAt} / resolutionId / createdAt / updatedAt / deletedAt`。
  - 两条路线：
    - **先实验**：用约定好的 Memo 模板 + `get_alignment` 类似读模型，不落表；验证是否真有高频需求。
    - **正式版**（推荐在外部分 Agent 实际使用后）：library 新增 `consultations[]`，`LIBRARY_VERSION` 17→18，SQLite 新表，`board.json` 导出/导入，LWW + tombstone 合并。
  - MCP 工具：`ask_human`（写咨询）、`list_consultations`、`get_consultation`、`answer_consultation`（人也可走 UI）；加入 `capabilities` 的工具 family / annotations / `mcpPolicy` 开关；只读工具加入 Assistant 白名单。
  - 人类侧：`DecisionKind` 新增 `'consult'`，`DecisionCard` 显示问题、选项、推荐、风险与证据链接；回答调用 reducer 写 `ResolutionRecord`（扩展 `ResolutionKind: 'consult-answered'`），`ResolutionTimeline` 展示；`HealthDecisions` 增加计数。
  - 权限确认（pi gate）保持同步不迁移，避免把安全门异步化。
- **验收**：Agent 发起一个问题 → 队列出现待决项 → 人选项作答 → Agent 可读回答案与理由；不需要人开终端或读聊天记录。

#### M5 计划账本与分歧图（Plan Ledger）

- **问题**：现在 checklist 是「概念计划」，run / 决议 / lesson 是「执行轨迹」，但没有显式对比；书里认为这是 AI 时代新的评审面（audit the path）。
- **实现（优先派生）**：
  - `src/shared/planLedger.ts` 定义 `PlanLedger { conceptual: PlanStep[]; executed: ExecutedStep[]; divergences: Divergence[] }`。
    - conceptual：task.checklist（含 required）+ notes 中的计划段 + proposal 目标；
    - executed：最新/历史 run、verification commands/diff、commit、resolution records、rework 次数；
    - divergence 类型（先做可自动识别的）：提审时未完成但仍标记 done 的必须项；执行期间 checklist/notes 被改动；失败 run 后重试；commit diff 超出/未触及声明文件；提案范围增减。
  - 每个 divergence 带 `trigger`（证据/约束）、`resolution`（哪次 `ResolutionRecord` / 人批准 / 待升级）。
  - UI：交付包内「计划 vs 执行」折叠区；人可对每个偏差选择「接受 / 要求解释 / 退回」，接受时写一条 `ResolutionRecord`（如 `divergence-accepted`）或备注到本次决议。
  - MCP 可加 `get_plan_ledger`（只读），让 Agent 下次派单前能看到上次偏差。
- **验收**：一个「计划 3 步只做了 2 步但提审」的卡，交付包能自动标出偏差并链接到证据；人能一键接受或退回。

#### M6 可寻址评审评论（Anchored Review Comments）

- **问题**：现在反馈容易退化成 `reviewNote` / memo 叙事（书里的 *narrative review and blob feedback*）；Agent 回应也可能只是「已修改」。
- **实现**：
  - 新增轻量实体 `ReviewComment`：
    - `anchor`: `{ kind: 'checklist-item' | 'task-notes' | 'run-evidence' | 'evidence-command' | 'diff-file' | 'proposal-goal' | 'plan-step'; id/path/index; label }`；
    - `body`, `status: 'open' | 'resolved' | 'wontfix'`, `author: 'human' | 'agent'`, `taskId/proposalId/projectId`, `parentId?`；
    - 解决时必须有 `resolution`: `{ resolvedBy, resolutionNote, delta: { runId?, commit?, evidenceAdded?, checklistChanged?, planStep? } }`。
  - v1 把锚点限定到 **checklist item / evidence / diff 文件级**，不做 CodeMirror 行内评论，控制复杂度；后续再加 diff 行锚点。
  - MCP：`list_review_comments`、`add_review_comment`（Agent 可回复）、`resolve_review_comment`（必须带 delta 链接）；加入 `mcpPolicy` family/annotations。
  - UI：`TaskDetail` 的验收清单/证据区旁显示评论气泡；`ReviewPanel` / 交付包显示未解决数；Agent 回复后展示「因此改了：commit xxx / 新增证据 / checklist 勾选」。
  - 落库：新增 `reviewComments[]`（`LIBRARY_VERSION` bump、SQLite 表、board.json、同步合并），或先存在 memo 的特殊段落里做读模型验证——建议 M6 与 M4 共用一个 schema 升级窗口。
- **验收**：对某个必须项留评论 → Agent 修改并回报 commit/证据 → 人看到「评论 → delta → resolved」闭环；不再靠长段 memo 来回。

#### M7 可追踪的直接介入（Drop-down Intervention）

- **问题**：人有时直接改任务范围/清单甚至代码比写反馈更快；目前这类改动只留在 `updatedAt` / 本机 `audit`，对同步、Agent 下次派单和复盘不可见。
- **实现**：
  - 记录 `Intervention`（先作为 `ResolutionRecord` 的新 `kind: 'human-intervention'`，或 `TaskTimeline` 的同步事件）：`target`（任务/清单项/commit/notes）、`beforeHash/afterHash`、可选 `intent`（短文本）、`linkedCommentId?`、`updatesExecutedPlan` 标识。
  - 触发点：人在任务处于 Doing/待验收时修改 checklist/notes，或在 Code/IDE 工作流提交人工 commit；UI 弹一个可跳过的一句话「为什么改」输入；写回 `ResolutionTimeline` 与计划账本，下一轮派单 prompt 附带「人工介入记录」。
  - 这是「show by doing」的可追踪版本：不阻止人直接做，但让介入成为 durable guidance。
- **验收**：人工修改任务范围后，下一次派单 prompt 与该卡的交付包/时间线都能看到这次介入及其原因。

#### M9 运行自述（State / Intent / Next Risks）

- **问题**：`SeatArea` 只展示最近 run 状态和 output；人在卡片外无法知道正在做什么、下一步、风险，仍要打开多个页面或问 Agent。
- **实现**：
  - 给 `AgentRun` 追加可选 `progress: { state: 'exploring'|'editing'|'testing'|'blocked'|'finishing'; doing: string; intent: string; nextRisks: string[]; updatedAt }`（normalize 限制长度，元数据级别）。
  - 写入方式：MCP 新工具 `report_run_progress`（pi 通过扩展/指令调用；外部 Agent 可用）；也可在派单 prompt 要求每完成一个阶段回报一次（不强制每次工具调用）。
  - 人类侧：`Decisions` 增加「进行中」分区（只读展示，不算待决计数），或项目页运行列表显示 phase / doing / intent / nextRisks；超时/需要权限时高亮。
  - 不改调度逻辑；仅可观测与自述，防止「不打开终端就不知道它在干嘛」。
- **验收**：run 进行中时，队列/项目页能看到结构化状态与下一步风险；run 结束后 progress 仍可在任务详情回看。

### 4.4 P2 模块详述

#### M8 安全默认与可复现执行

- **已有**：`ProjectPolicy.approval`（read/confirm/trust）+ pi 权限确认弹窗 + single-flight + 超时中断 + MCP 鉴权/工具策略。
- **缺口与建议**：
  1. **运行清单与审批记录**：把 pi 的 permission request/decision（tool 名、标题、allow/deny、谁批准、时间）写入 `AgentRun.manifest.approvals`（只元数据），不再只停留在 UI toast；同步后可在交付包回看。
  2. **workspace 隔离 / 回滚**：现在 pi 直接在项目 cwd 改文件。可评估每次 autopilot run 使用临时 git worktree / 分支或 pre-run snapshot（依赖 TinyJS 后端 spawn git），run 成功后合并或产出 patch；至少提供「运行前 dirty 检查 + 可回滚快照」。先做 spike 验证 pi session cwd 与 git worktree 兼容性，再决定是否默认开启。
  3. **mission-scoped 权限**：为单次 run/任务生成工具白名单（结合 `mcpPolicy`、项目策略、任务声明的命令范围），高风险命令（删除、推送、发布、联网）必须结构化确认并记录。
  4. **secrets 边界**：环境变量只注入白名单；证据/运行清单中禁止写入 key/token/日志正文（复用现有元数据清洗规则）。
  5. **审批可复现率**：对 `ProjectPolicy.verification` + `ProjectConfig.commands` 中声明的安全命令（如 `test` / `lint`）提供「重新验证」按钮：在隔离环境/同一 commit 重跑并比对结果；不要自动重放 Agent 任意命令。
- **验收**：一次 run 的所有审批决定可追溯；失败运行可回滚到运行前状态；抽样审批可一键重放声明的检查并得到等价结果。

#### Worktree 现状验证（2026-12-19，`Agent-Self-Evolve` linked worktree 实测）

- **已有**：Stage 37 的只读展示可用——`backend/git.ts` 的 `gitWorktrees` 读取 `git worktree list --porcelain` 并逐树算 dirty；`GitTree` 在多树时显示 chips，点选后切换 `git:graph` 的仓库目录。当前仓库实际有 3 棵树：主树 `Tiny-Todo`（`main`）、`Tiny-PM`（`work-by-trea`）、linked worktree `TIny-Todo-Agent-self-evolve`（`Agent-Self-Evolve`，`.git` 为指向主树 `.git/worktrees/...` 的文件）。
- **实测缺口 1 — 项目扫描冲突**：`scan_projects({ roots: ['/Users/mac/Programming/TinyJS/Tiny-Todo-Projects'], dryRun: true })` 把主树和 linked worktree 都识别为 key=`tinytodo`（worktree 共享 `.ProjectTask/project.json`），`conflicts` 同时列出两个路径；linked worktree 应被识别为同项目工作树并跳过/映射，而不是产生冲突噪音。
- **实测缺口 2 — 管理能力缺失**：没有创建 / 删除 / prune worktree，也没有「分支已被检出」等错误处理；`prunable` 只展示不能一键清理；没有 ahead/behind 或未合并冲突状态。
- **实测缺口 3 — 任务 / 运行未关联**：`Task` 没有 `branch` / `worktree` 字段，pi autopilot 的 cwd 始终是项目主树的 `repo.target`，并不在任务自己的 worktree 中；GitTree chips 只显示分支或短 sha（路径在 title 中），detached / 同名场景辨识弱。
- **对应落点**：已拆到 P2 提案的 `M8b Worktree 管理落地与扫描冲突修复`、`M8c 运行隔离与回滚` 两张卡。

#### M10 本地度量与运营面板

- **度量映射**（单人本地版）：

| 书里的度量 | Tiny-Todo 本地化定义 | 数据来源 |
| --- | --- | --- |
| Human intervention rate | 需要人补录证据 / 重跑命令 / 手动修正才能验收的 run 占比；以及 manual source 证据占全部证据比 | `AgentRun.verification.source`、`ResolutionRecord`、audit |
| Time to decision | 待验收 `reviewAt` → `resolution.decidedAt` 的中位数/P90；提案 ready→close 时长 | `Task.reviewAt`、`ResolutionRecord.decidedAt` |
| Meeting load trend | **不适用**（单人应用），明确不做 | — |
| Reproducibility rate of approvals | 抽样/一键重放通过的审批占比 | M8 的 replay 结果 |
| 补充：失败聚类 | 同项目/同 `errorCode`/同失败测试 name 的重复失败次数；退回原因关键词聚类 | `AgentRun`、`ResolutionRecord`、`Stage/Lessons.md` |
| 补充：待决等待时长 | 队列每项 `waitingSince` 分布、最久等待 | `collectDecisionItems` |

- **呈现**：`Settings → 运行状态` 增加「评审与执行度量」只读区块，或项目「概览」小卡片；不新增服务端遥测，数据不出本机。M1–M9 完成后度量自然可算，前期不必先做空面板。

---

## 五、分步骤落地路线图

> 每一步按项目现有节奏落成 `Stage/` 文档 + 任务卡/提案；下面给出依赖关系、交付物和验证方式。

### Step 0 — 契约与边界确认（0.5 Stage，可并入下一步）

- **做什么**：把本报告中的术语（packet / 交付包 / 决议 / 咨询 / 评论 / 计划账本 / 介入）写成简短术语表（可放进项目 memo 或 `docs/`）；确认三个边界：
  1. 不新增第二套 todo / inbox；
  2. 证据只存元数据，不存日志正文；
  3. 咨询/评论/介入按需落表，先派生验证。
- **产出**：ADR/术语 memo；在 `tinytodo` 项目建 P0 提案与任务卡（若继续用 Todo 跟踪）。
- **验收**：团队/Agent 对「什么算 packet、什么必须落库」有一致口径。

### Step 1 — 人类侧闭环：M1 交付包 + M2 增量评审（1–2 Stages）

- **依赖**：仅现有 `decisions.ts` / `resolutions.ts` / `rubric.ts` / `review.ts`。
- **改动范围**：
  - `src/shared/readiness.ts`（新纯函数）+ tests；
  - `src/components/decisions/DecisionPack.tsx`（或同名子目录），`DecisionCard` 接入；
  - `TaskDetail` / `ReviewPanel` 上方加交付包摘要；
  - M2 baseline 先放设备级 `app.store` / `ui`，或从最近 resolution 派生；暂不 bump schema；
  - i18n en/zh；ensure `check:size`。
- **验收**：
  - 待决项一屏回答「要决定什么 / 关键证据 / 缺口 / 链接」；
  - 二次待验收显示自上次决议后的变化摘要；
  - 现有 `decisions` / `reviewEvidence` / `resolutions` 测试全绿。
- **为什么先做**：零 schema 风险，直接放大 Stage 77 的投入产出；并为 M5/M6 提供展示宿主。

### Step 2 — 执行侧补数据：M3 自动证据 + M9 运行自述（1–2 Stages）

- **依赖**：Step 1 的交付包能消费新证据字段。
- **改动范围**：
  - `src/shared/types.ts`：`RunVerification` 追加可选 provenance/manifest 字段；`AgentRun` 追加 `progress`；`src/shared/library.ts` normalize；
  - `backend/seatRuntime.ts`：采集 tool 事件计数/名称、permission 审批记录（可与 M8 共享结构）、run 起止环境信息；
  - `src/lib/autopilot.ts` + 后端 `git` API：run 结束时补 git sha/branch/diff stats、env 版本、dependency digest；
  - `backend/mcp/tools/runs.ts`：新增 `report_run_progress`（可选）并更新 `record_verification` 合并逻辑；
  - `ReviewPanel` / 交付包区分「自动观测 / Agent 自报」；`Decisions` 或项目页增加进行中自述展示；
  - `health` 可选增加 running 计数；测试覆盖合并规则与旧数据兼容。
- **验收**：autopilot 跑完一张卡，即使 Agent 没调 `record_verification`，交付包也有 git diff / 环境 / 工具统计；有 progress 时人类无需看终端即可知道状态/下一步/风险。

### Step 3 — 协作协议层：M4 咨询 + M6 可寻址评论 + M7 介入留痕（2–3 Stages，可拆）

- **依赖**：Step 1 的 Decisions/TaskDetail 宿主、Step 2 的 run manifest。
- **建议拆分**：
  - **3a（M4）**：先以 memo 模板/MCP 约定做最小实验；若外部 Agent（T3 Code 等）确认使用，再做 `consultations` 集合、MCP 工具、`DecisionKind: 'consult'`、`ResolutionKind: 'consult-answered'`。同期 bump `LIBRARY_VERSION` / SQLite schema / board.json / 迁移快照。
  - **3b（M6 + M7）**：`reviewComments` 集合（checklist item / evidence / diff 文件级锚点）；Agent 回复必须带 delta 链接；`ResolutionKind` 扩展 `'human-intervention'`（或独立事件）；TaskDetail/ReviewPanel/交付包/时间线接入；MCP 工具注册到 `mcpPolicy` / `capabilities` / Assistant 只读白名单；同步、合并、tombstone、导出测试；
  - `src/components` 拆子目录与 `use*.ts`，保持 ≤400 行；i18n。
- **验收**：Agent 能异步问人并拿回答案；人在验收清单/证据上留言，Agent 回复能显示「改了哪个 commit / 哪条证据」；人工修改任务范围后下一次派单能看到介入原因。

### Step 4 — 计划与安全：M5 计划账本 + M8 安全/隔离/可复现（2–3 Stages）

- **依赖**：Step 2 的 manifest、Step 3 的决议/介入记录。
- **建议顺序**：
  - **4a M5**：先做 `planLedger.ts` 派生读模型与交付包折叠区、偏差接受/要求解释动作；不先落表；MCP `get_plan_ledger` 可选。
  - **4b M8**：先做审批记录持久化（低成本）；再做 git worktree / snapshot 回滚 spike（验证 pi session cwd 与 TinyJS spawn git 的可行性）；最后做声明命令的「重新验证」（复用 `project.json commands` / `ProjectPolicy.verification`，不重放任意命令）。
- **验收**：交付包能看到 concept vs executed 的偏差及处理结果；run 审批决定可回看；失败 run 可回滚；抽样审批能重放声明检查。

### Step 5 — 运营复盘：M10 度量 + 评估暂缓项（持续）

- **依赖**：M1–M9 产生的数据。
- **做什么**：
  - 实现本地度量读模型与只读面板（介入率、决策时长、失败聚类、可复现率；会议负荷不做）；
  - 用 2–4 周真实使用数据评估是否真的需要 N-version 对比 / pipeline 模板 / 架构可视化；如无明确痛点则保持不做。
- **验收**：能回答「待决是否变快、Agent 是否更少需要人补证据、哪些失败在重复」。

### 路线图一览

| 阶段 | 模块 | 是否改 schema | 主要风险 | 价值 |
| --- | --- | --- | --- | --- |
| 0 | 契约与边界 | 否 | 口径漂移 | 对齐 |
| 1 | M1 + M2 | 否（优先） | UI 行数预算、diff 口径 | 立刻降低评审认知负荷 |
| 2 | M3 + M9 | 追加字段 | pi RPC 能拿到多少工具细节 | 切断复制粘贴循环 |
| 3 | M4 + M6 + M7 | 是（集合/枚举） | 迁移与同步复杂度、评论锚点范围 | 可扩展的异步协作 |
| 4 | M5 + M8 | 少量追加 | worktree/回滚在 TinyJS 的可行性 | 安全与可审计路径 |
| 5 | M10 | 否 | 数据量不足 | 持续改进 |

---

## 六、数据、MCP 与 UI 影响清单

### 6.1 数据模型

- **优先不改库**：M1 / M2 第一版 / M5 / M10 均可从现有 `Library` 派生。
- **追加字段（向后兼容）**：
  - `RunVerification`: provenance / manifest（git、env、dependency、tool 统计、approvals）；
  - `AgentRun`: `progress`；
  - `Task`（可选，仅当 M2 第二版需要同步 baseline）: `reviewBaseline`。
  - 归一化函数必须对旧数据缺字段兜底；SQLite 仍是 payload JSON + 索引列，不需要列迁移；`board.json` 导出/导入需同步新字段。
- **新增集合（需完整迁移流程）**：
  - `consultations`（M4）、`reviewComments`（M6）；
  - `LIBRARY_VERSION` bump、`backend/db.ts` 新表 + 索引 + schema bump + 迁移前快照、`src/shared/library.ts` normalize/merge、`projectBoard.ts` 导出/导入、peer sync 测试、`scripts/backend-smoke.mjs` 期望更新；
  - `ResolutionKind` 扩展（consult-answered / human-intervention / divergence-accepted）同样要更新 `resolutions.ts`、normalize、导出/导入、Timeline 文案与测试。

### 6.2 MCP 与治理

- 新增工具建议按 family 归类，并同步登记到 `backend/mcp/dispatch.ts` / 工具 registry：
  - `report_run_progress`（runs，写，非破坏）；
  - `ask_human` / `list_consultations` / `get_consultation` / `answer_consultation`（新 family 或 proposals/runs，按语义定）；
  - `list_review_comments` / `add_review_comment` / `resolve_review_comment`；
  - `get_readiness_pack` / `get_plan_ledger`（只读，可选）；
  - 所有工具加标准 `annotations`、`mcpPolicy` family/逐工具开关、`capabilities` 描述；需要给全局 Assistant 用的只读工具加入 `ASSISTANT_READ_ONLY_TOOLS`。
- 现有 `get_alignment` / `list_resolutions` / `record_verification` / `list_runs` / `get_run` 保持兼容；新增可选字段不改变现有返回语义。

### 6.3 UI 入口

- **待决页**（`DecisionsView`）：保留三类现有卡片，增加交付包展开、delta 徽标、后续增加 consult 分区与「进行中」只读分区。
- **任务详情**（`TaskDetail`）：交付包摘要、自上次评审以来、计划 vs 执行、评论/介入时间线（复用 `ResolutionTimeline` 样式）。
- **项目页**：提案收尾聚合交付包；可选「运行」页签展示 run 列表 / 自述 / 证据（若加 tab，记得更新 `TODO_PROJECT_TABS`、`TABS`、路由与测试）。
- **设置 → 运行状态 / 审计**：度量只读区块；审批记录。
- 约束：组件拆到同名子目录（`decisions/`、`taskDetail/`、`project/`），hooks 收状态；`npm run check:size` 必须通过；en/zh 同步；深链补充 `tiny-todo://` 路由（若新增页面）。

---

## 七、如何验证这套工作台真的变好

1. **功能验收**：每个模块按上面「验收」项写 Vitest 用例；MCP 工具写 `tests/mcpTools.test.ts` / 新测试；schema 变更跑 `npm run smoke:backend` 与 `npm test`。
2. **产品度量**（M10 完成后可自动算）：
   - 待验收决策时长中位数下降（目标：随吞吐上升而保持有界）；
   - 自动证据覆盖率上升、`manual`/缺失证据比例下降；
   - 需要人补录/重跑的 run 比例下降（human intervention rate）；
   - 重复失败（同 errorCode / 同失败测试）在 `Lessons.md` 中减少；
   - 抽样审批重放成功率（reproducibility rate）可观测。
3. **反模式自检**：
   - 是否又出现「去聊天记录里找上下文」→ 检查是否都落到卡/包/决议；
   - 评审第一屏是否出现长日志/长 diff → 必须折叠到钻取链接；
   - Agent 是否仍在要求人贴日志/命令输出 → 用自动证据字段消除；
   - 是否为了做 M4/M6 建了过重的通用 packet/角色/审批引擎 → 回到派生优先。

---

## 八、明确不建议现在做的部分

| 书里的做法 | 本项目判断 |
| --- | --- |
| 通用 `packets` 表 + 六类工件 + 生命周期 + 角色路由 | ❌ 不做。单人本地用现有实体 + 少量专用集合（咨询/评论）即可 |
| 企业 fleet 指挥中心 / 多角色审批 / 会议负荷趋势 | ❌ 不做。单用户无会议协调场景；保留轻量运行列表与本地度量 |
| Pipeline / Runbook 编排器、Rooms | ❌ 不恢复。Stage 73 已主动删除 Rooms/Chat，聚焦任务管理；现有派单/队列足够 |
| N-version 多方案并行对比 | ⏸ 暂缓。pi-only、本地成本有限；等真实出现「两个方案要选」再做轻量对比视图 |
| 完整架构可视化 | ⏸ 低优先。Git 树 / 代码视图 / 黑板已够用，先补证据与评审面 |
| 把权限确认改成异步 inbox | ❌ 不。高风险权限门保持同步即时确认；异步咨询只用于非阻塞判断 |
| 把原始日志/trace/环境变量全文存入 library | ❌ 不。保持元数据 + 外部链接，避免同步膨胀和泄密 |

---

## 九、下一步建议

1. **先做 Step 1（M1 + M2）**：作为下一个提案/Stage，纯读模型 + UI，无 schema 风险，能立刻把 Stage 77 的待决队列变成「决策就绪的交付包」。
2. **并行开 Step 2 的技术验证**：确认 pi RPC 事件里能拿到哪些工具/命令/退出码信息，以及后端 git 能否在 run 结束后自动采 diff —— 这决定 M3 的自动化上限。
3. **把 M4–M10 登记为提案/backlog**（按 P1/P2），不要一次拉满；等 M1–M3 在真实使用中验证后，再决定 M4/M6 的集合设计与 schema 升级窗口。
4. **每次实现遵守**：`npm test`（含 `check:size`）、`npm run build`、`npm run lint`、后端 `tsc` / `smoke:backend`（若动 schema/MCP），并写对应 `Stage/StageN.md` 记录需求、实现、验证。
