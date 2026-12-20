# ONES Project 文档调研：对 Tiny-Todo 的启发

> 关联任务：`tiny-todo://projects/tinytodo/tasks/task_6371d5f6f1d1`（调研：ONES Project 文档（对 Tiny-Todo 的启发））
> 调研报告 URI：`tiny-todo://projects/tinytodo/research/ONES-Project%E6%96%87%E6%A1%A3%E8%B0%83%E7%A0%94-%E5%AF%B9Tiny-Todo%E7%9A%84%E5%90%AF%E5%8F%91.md`
> 来源：ONES 官方文档（`docs.ones.com`，见文末「来源清单」），调研日期 2026-12-20
> 对照基线：Tiny-Todo 当前实现（`src/shared/types.ts`、`src/shared/rubric.ts`、`backend/mcp/tools/*`、`docs/for-agents.md`）与既有调研 [`Research/Tiny-Todo核心边界与插件机制调研报告.md`](./Tiny-Todo核心边界与插件机制调研报告.md)、[`Research/Jira文档调研-核心边界-Agent交互与卡片组织.md`](./Jira文档调研-核心边界-Agent交互与卡片组织.md)
> 结论先行：**ONES Project 是面向研发团队的「项目—组件—工作项」管理套件，它的稳定核心是一套可定制的工作项类型/字段/工作流引擎 + 权限与审批；组件库、模板、报表、Wiki、MCP 与助手都是围绕「Issue 是团队协作基本单元」组织的外延。对 Tiny-Todo 最有价值的不是照搬它的企业级配置能力，而是四个工程习惯：① 把“当前允许执行的动作/缺失条件”做成机读契约（ONES MCP 先读类型、字段和可执行流转，再写回）；② AI 产出必须落成原生对象而不是游离文本（Issue / Wiki / 评论）；③ 写入前确认 + 规则化门禁 + 循环保护；④ 模板/布局/组件与核心 schema 分离。团队权限、多级审批、自定义层级、60+ 工具与整套 Wiki/测试套件不应照搬。**

---

## 一、ONES Project 的定位与核心边界

### 1.1 官方定位

- ONES.com 是 all-in-one 软件研发管理平台，围绕 **Management + Collaboration** 覆盖产品、研发、测试全生命周期（[Overview](https://docs.ones.com/)）。
- **ONES Project** 是研发项目管理与任务协作工具，也是 ONES 产品组合的核心；它与 ONES Wiki、Test Management 配合，覆盖 Scrum、瀑布、混合研发模式（[What is ONES Project?](https://docs.ones.com/ones-project/what-is-ones-project/)）。
- 官方原话：**「In ONES Project, a team's issues are managed by "Projects".」** 项目提供多种模板，真正承载体是 **Issue（工作项）**；Issue 具有相同数据结构（状态、字段、工作流），经由不同阶段走向解决（[Components](https://docs.ones.com/ones-project/components/)、[Issues](https://docs.ones.com/ones-project/issues/)）。

### 1.2 核心 / 配置 / 外延的分层

| 层次 | ONES 文档中的载体 | 性质 |
| --- | --- | --- |
| **核心实体** | Issue（工作项）：项目的基本构建块，承载状态、字段、工作流、关系、评论、附件等 | 协作基本单元 |
| **关系与层级** | 父子关系（Issue Hierarchy）、Issue Link Type、关联 Wiki 页面、代码提交/MR 关联 | 核心关系模型 |
| **流程机制** | 可配置工作流引擎：状态、转换、显示条件、流转表单、校验规则、后置函数、状态联动 | 机制在核心，状态集/规则在配置 |
| **字段与布局机制** | 工作项类型、字段类型、详情页/新建页/列表标签字段配置、全局/局部布局 | 配置层，按项目/类型裁剪 |
| **项目管理外延** | 项目模板、组件（Issue 类型组件 + Sprint/Backlog/Timeline/Project plan/Release/Report 等） | 模块化表面，可增删组件 |
| **协作与 AI 外延** | ONES Assistant、ONES MCP（60+ 工具，OAuth）、自动化规则、通知/提醒 | 接入层/工具面，调用核心能力 |
| **其他产品** | ONES Wiki、Test Management、ONES Desk、ONESBI、ONEScript、DevOps 工具链 | 套件外延，与 Project 互链 |

这张图和 Jira 调研的结论同构：**核心是「工作项关系模型 + 工作流/字段引擎 + 权限/审计」；项目模板、组件、视图、字段布局、助手与 MCP 都围绕它可配置或可替换。**

### 1.3 项目、模板与组件

- **项目**：按产品、研发项目或业务线灵活配置；用模板创建（Scrum、Waterfall、Hybrid、Kanban、产品路线图、需求管理、缺陷跟踪、工单、项目规划、任务管理共 10 类模板），模板预设组件、Issue 类型与报表；创建后可改（[Project](https://docs.ones.com/ones-project/projects/)）。
- **项目复制/自定义模板**：可复用组件配置、Issue 类型（字段/权限/工作流/通知/提醒）、部分 Issue 数据（保留父子关系）、项目计划/里程碑、附件等；可维护团队级自定义模板，减少重复搭建（同上）。
- **组件（Components）**：项目内独立功能模块，分 common（空白导航/Web 链接）、system（预设与特殊 Issue 类型组件、Sprint/Backlog/Timeline/Project plan/Milestone/Deliverable 等）、custom issue type components（自定义 Issue 类型自动生成同能力组件）。组件可从组件库拖入/移出项目导航，可在同一项目添加多次（[Components](https://docs.ones.com/ones-project/components/)）。
- **对 Tiny-Todo 的边界含义**：ONES 用「组件库 + 项目模板」把大量视图/流程能力与核心 Issue 解耦；Tiny-Todo 的稳定核心是 Task/Proposal 聚合语义与门禁，可选能力（Research 文件、Stages、Proposals、看板/列表/时间线等）可以是插件/配置，不需要在核心不断加实体。

---

## 二、关键机制解读

### 2.1 Issue 类型、字段与布局

- **Issue**：「ONES 中任何项目的基本构建块」；同一 Issue 类型的 Issue 共享同一套数据结构（状态、字段、工作流）；Issue Type Component 是对该类型处理能力的封装，可复用、可定制（[Issues](https://docs.ones.com/ones-project/issues/)）。
- **布局（Issue layout）** 分四类可配置项（[Issue layout](https://docs.ones.com/ones-project/issues/issue-layout/)）：
  1. **Detail Pages**：创建后如何组织信息；
  2. **New Pages**：新建 Issue 时团队填写的表单；
  3. **List (Tagged) Fields**：列表中高亮/可扫读的字段；
  4. **Global and Local Layouts**：跨项目统一结构或按项目定制。
  官方价值表述：清晰布局减少交接遗漏、缩短上手时间，并随流程演进调整。
- **层级（Issue hierarchy）**：可视化定义 Issue 类型间的父子层级（如 Epic → Requirement → Task、需求→系统需求→软硬件需求→Task → Sub-task；也支持 IPD 的 RR→IR→SR→AR），支持 1:n 或 n:n（部分模块只支持 1:n）；层级字段可加到布局/列表/流转表单，并用于树形视图、工时/进度向上汇总、父子状态联动；树视图支持展开/折叠与子节点视角（[Issue hierarchy](https://docs.ones.com/ones-project/issues/issue-hierarchy/)）。
- **字段与查询**：ONS 提供灵活动态字段/自定义字段、ONESQL 过滤，字段可配置是否必填、默认值、显示条件等（来自布局/工作流文档；ONESQL 文档在导航中单列）。

### 2.2 工作流：机制完整且面向“合法流转”

ONES 工作流文档把「可配置」拆得很清楚（[Issue status and workflow](https://docs.ones.com/ones-project/issues/issue-status-and-workflow/)）：

- **状态与转换**：每个 Issue 类型自带默认工作流，可按需调整；提供画布/表格/明细三种视图；有初始状态；转换连接起止状态。
- **每条转换的规则按执行顺序排列**：
  1. **Triggers（触发器）**：代码事件（commit / 建分支 / 建 MR）自动触发状态转换（需装 Code Integration）。
  2. **Display conditions（显示条件）**：决定哪些用户能看到该转换。支持操作人身份、字段值范围、父子/层级状态、关联项状态、插件规则；支持 AND/OR 嵌套最多 5 层、每条转换最多 20 条规则。条件不满足时转换菜单不显示。
  3. **Transition form（流转表单）**：执行转换时填写必填字段与控件，支持 Tab/分组、显示条件、必填、默认值、占位提示等。
  4. **Detail validation（明细校验）**：提交前执行，最多 20 条；全部通过才允许转换，失败时展示 **Unmet rules 在前、Met rules 折叠**，并保留已填值供修正；支持字段值（如测试报告链接非空、验收结论为 Passed）、父子/关联项状态、插件远程校验（可配置超时与 Block/Allow）。
  5. **Post functions（后置函数）**：转换成功后异步执行，最多 20 条顺序运行（更新字段、通知、状态联动、插件动作）；单个失败按策略重试，不阻塞后续动作也不回滚已完成的状态转换（文档明确）。
- **插件规则失效处理**：引用了禁用/卸载/降级插件的规则标记为 Invalid；显示条件视为不满足（隐藏转换）、明细校验按 Block/Allow 策略、后置函数跳过并记日志；插件重新启用后规则恢复（文档明确）。
- **状态联动（Status linkage）与循环保护**：在子 Issue/关联 Issue 的转换上配置后置函数，当所有子项/关联任务完成后自动推进父项/目标项到指定状态；**同一 Issue 的同一转换在联动链中最多执行一次，最大深度 10 层**，超过自动停止并记录日志。
- **单条/批量/移动端转换**：单条转换先按规则筛选可见项，再校验、失败时保留表单输入；批量逐一校验不因单个失败中断，并分类汇总失败（显示条件 vs 明细校验）；移动端同样执行显示条件过滤与提交前校验，失败展示不可执行页并保留选择。

> 对 Tiny-Todo 的直接启发：**门禁不仅要“拒绝”，还要能机器可读地说明「现在能做什么、缺哪条、已满足哪条、如何修正」；以及事件联动必须有幂等/深度/循环保护。**

### 2.3 审批（Issue approval）：关键节点签字与字段锁定

- **Issue approval** 给关键工作流检查点增加正式评审与字段锁定：转换到达审批规则时，必须审批通过才能前进；审批通过后相关字段自动锁定，后续要修改必须发起「变更审批」（[Issue approval](https://docs.ones.com/ones-project/issues/issue-approval/)）。
- 规则可配置：适用 Issue 类型、触发转换（从哪些状态到某状态）、审批内容（自定义字段或整个 Issue）、审批表单、审批流（审批节点 + 抄送节点）、多人审批规则（All / Any）、无审批人兜底、驳回后撤销、审批意见必填等。
- 行为细节：内容审批与转换表单分开处理（先写转换表单，再开审批，只有状态转换和后置函数等待审批）；审批中 Issue 保持原状态、锁定声明字段、显示「Approval in progress」标记；同一 Issue 同时只能有一个审批；审批完成自动进入目标状态并执行后置函数；执行失败可单独 Retry；审批控件保留完整历史与统计。
- **对 Tiny-Todo**：`reviewAt` + `reviewNote` + `ResolutionRecord` 已有「人审决定与快照」，但还没有正式的「审批后字段锁定 / 变更再审批」体系。单人本地工具不需要多级审批流、抄送和动态审批人；可借鉴的是**已接受的视图/决议快照作为基线，后续变更显式对比**（现有 `ResolutionSnapshot` / delta-first 已部分具备），不要引入审批流引擎。

### 2.4 自动化与配置

- **Automation**：项目管理员在 Configuration → Automation rules 管理团队自动化规则；支持空白模板/系统预设模板创建、启停/管理、查看运行历史（按时间倒序，记录包含动作/结果等）（[Automation](https://docs.ones.com/ones-project/automation-management/)）。
- 与工作流后置函数一起说明 ONES 把「状态变化后做什么」也当成配置化能力，而不是写死在核心。

---

## 三、Agent / MCP / Assistant：ONES 怎么把 AI 接到工作上

### 3.1 ONES MCP

- ONES 遵循开放 **MCP（Model Context Protocol）** 标准，把平台能力以工具集对外发布；任何 MCP 客户端（Cursor、Trae、Codex、Notion 等）可通过 OAuth 授权连接，在各自工作环境读取和操作 ONES 数据（[ONES MCP](https://docs.ones.com/ones-mcp/)）。
- 文档称目前提供 **60+ 个 MCP 工具**，覆盖 ONES Project、ONES Wiki、ONES TestCase、账号信息等。
- **Use cases** 明确展示了官方推崇的接入方式（[MCP use cases](https://docs.ones.com/ones-mcp/mcp-use-cases/)）：
  - 将实时 Issue 数据转成 Sprint/Backlog 状态摘要（`search_for_sprints`、`get_sprint_details`、`query_issues_by_onesql`）。
  - 创建需求/缺陷前，**先读取项目 Issue 类型与字段配置**（`search_for_issue_types`、`get_issue_fields`），确保类型和必填字段正确，状态交给工作流而不是猜（`create_new_issue`）。
  - 记录工时并推进流转：**先读可执行流转**（`get_issue_executable_workflows`）→ 只走合法转换（`execute_issue_workflow`）。
  - 由需求生成结构化测试用例并写入真实测试库。
  - 将摘要/规格/发布说明发布为 Wiki 页面（`create_page`），让文档持续跟随实时查询结果。
  - 一个 MCP 客户端同时连 ONES 与 GitLab 等仓库 MCP，完成「缺陷 → 代码 → 回写 ONES」的闭环。

### 3.2 ONES Assistant

- 内置于 ONES 平台，按 **Perceive → Reason → Act → Reflect** 的 Agent 模型，理解自然语言、识别当前模块/页面路由/用户权限并汇集上下文，再选择工具、执行操作、根据结果迭代（[ONES Assistant](https://docs.ones.com/ones-assistant-new/)）。
- 能力分三层：
  - **Context Awareness**：模块识别、权限感知、多轮对话上下文、上下文范围插入（filters/projects/Spaces）。
  - **Tool Orchestration**：检索（自然语言转 ONESQL、Wiki 语义搜索、跨项目相似 Issue）、创建数据（Issue、Wiki 页、评论）、数据分析（项目完成分析、工时统计、通知汇总、关注变更摘要）、状态转换（更新状态、推进工作流、修改字段）、知识问答（Wiki 向量检索 + 可选网页搜索）。
  - **Intelligent Decision-Making and Output**：结构化表格/列表并带详情链接；富文本报告可全屏预览并保存到 Wiki；**任何创建/修改数据的操作先展示结果供确认，再执行**。
- 官方强调 **Natively Stored Results**：AI 产出存为原生 ONES 对象（Issue 留在 ONES Project，文档保存为 Wiki 页面），不是游离在系统外的可丢弃文本；所有操作受用户权限限制并保留完整审计追踪；常用指令可存为 **Skills** 复用（如每周项目报告）。
- **对 Tiny-Todo 的启发**：
  - Tiny-Todo 的「MCP + URI + 卡片/报告/决议回写」方向与 ONES 完全一致：**Agent 接入协议稳定、产出落为原生对象、不把聊天记录当成果**。
  - ONES 的 use case 强调了 Tiny-Todo 值得补的一层：**写之前先读 schema 与合法动作**。Tiny-Todo 已有 `capabilities`、`get_alignment`、现成 MCP 工具，但可继续强化「可执行动作 / 缺失条件」的机读返回，减少外部 Agent 猜状态、猜字段。
  - ONES Assistant 的「写入前确认 + 审计」与 Tiny-Todo 现有 `assistant` 动作确认卡、`reviewAt` 门禁方向一致；外部 Agent 写回可继续走 MCP 角色/审批（对齐进行中的 Agent 平台互通提案），而不是放开无约束写入。
  - ONES Skills 验证了 `.agents/skills` 的项目级技能模式；Tiny-Todo 已有的 `tiny-todo-research` 等 skill 可以继续固化为可复用流程。
  - 不照搬：60+ 工具全量、OAuth 云端账号体系、企业 RBAC、Wiki/测试套件。

---

## 四、对 Tiny-Todo 的启发总表

| ONES Project 的做法 | Tiny-Todo 现状 | 启发 / 判断 |
| --- | --- | --- |
| Issue 是团队协作基本单元；项目通过模板/组件组织 | Task 卡是同源聚合载体；Proposal 聚合同源任务；项目下分 tab | **核心同向**：卡片是基本单位；项目模板/组件属于可选组织层，不把核心改成通用工单 |
| 模板预设组件、Issue 类型、报表；支持复制/自定义模板 | `project:init`、Stage/Research/Proposals 约定、项目初始化 | 可做**轻量项目模板**：预置标签/checklist/cardType/布局/Stage 结构；不复制整个 Issue 数据树 |
| 组件库：项目内功能模块可拖入/移出 | 视图/项目 tab 目前静态 | 借鉴**可增删的项目模块注册表**（内置插件级），避免每个项目固定长满页面 |
| 详情页/新建页/列表标签字段布局分离，全局/局部布局 | TaskDetail 固定分区 + QuickAdd 单行；结构见 Jira 调研 §八 | 值得借：布局注册表 + Quick Create 渐进披露 + 列表 chips；不做字段管理后台 |
| 可配置工作流：显示条件、流转表单、明细校验、后置函数、失败可修正 | `stage`/`status` + `reviewAt`/`reviewNote` + `gradeTask` + `ReviewPanel` | **机制在核心，规则在配置**：保留验收门禁；可借“结构化失败反馈（unmet/met）”“合法动作机读化”；不照搬完整工作流编辑器 |
| 状态联动带防循环：同一转换最多一次、深度上限 10 层、失败记录 | 现有拖到 Doing 自动 pi 开工是硬编码触发；无事件联动保护 | 直接支撑 Jira 调研 §七的 `TodoEvent`/`TriggerBinding`：**做插件事件触发时必须有幂等、深度上限、循环检测** |
| Issue approval：审批节点、字段锁定、变更审批、历史留痕 | `ResolutionRecord` + snapshot/delta-first；无字段锁定/多级审批 | 单人场景**不借审批流引擎**；保留“已验收基线/改动 delta”，不做多审批人、抄送、锁定编辑 |
| Issue hierarchy 可配置多级（1:n / n:n），树视图 + 子项汇总 | Proposal 一层父子 + Task 归属；无任意层级 | 不引入多级层级；保留轻量 Proposal 父子关系即可，额外层级以后作为只读视图插件或不做 |
| ONES MCP：60+ 工具、OAuth、先读类型/字段/可执行流转再写 | 本地 MCP server（52 工具 + resources + `tiny-todo://` URI） | 核心方向一致；补强**schema/动作前置查询与结构化校验反馈**；不扩成 60+ 工具或抄 OAuth 云端体系 |
| Assistant：上下文感知、工具编排、写入前确认、输出原生存档、Skills | 全局 Assistant 动作卡确认、`tiny-todo://` 资源、`.agents/skills` | 继续坚持“写入确认 + 原生对象 + 权限/审计 + 可复用 skill”；不建独立聊天孤岛 |
| ONES Wiki：页面树、页面模板、与项目任务互链、任务快照入 Wiki | Research/Stage Markdown 文件 + URI + MCP resources/read；memo | 强化“文档与卡片互链”即可，不造完整 Wiki 套件 |
| 自动化规则：预设/空白模板、启停、运行历史 | 无通用自动化 UI；未来事件契约插件化 | 可作为 Phase 3 以后内置插件的参考；不做可视化规则后台直到有真实需求 |
| 报表/仪表盘/工时/发布/测试管理/ONESQL | Tiny-Todo 有看板/列表/Research/Decision 等 | 不扩产品边界；这些是团队研发套件能力，偏离个人本地任务管理 + pi-only |

---

## 五、建议 Tiny-Todo 借鉴的落地优先级

> 以下为调研建议，不代表已决定实施；与既有 Jira 调研 §七/§八可衔接。

### P0：机读「合法动作 + 缺失条件」（对齐 ONES MCP 的 use cases）

- 在纯 shared 模块（如 `src/shared/actions.ts`）集中实现 `allowedTaskActions(task, policy)` 或 `taskReadiness(task, policy)`：
  - 返回当前可执行动作（进入 doing / 提交验收 / 验收通过 / 退回 / 完成 / 重开等）；
  - 每个动作附 `allowed: boolean`、`unmet: [{ id, label, reason }]`、`met: [...]`（对齐 ONES 明细校验的 Unmet/Met 反馈）。
- UI（ReviewPanel/按钮禁用态）与 MCP（`get_task` 附加字段或独立只读工具）共用同一份派生结果；外部 Agent 行动前先读，不再猜状态与门禁。
- 不新增数据库字段、不改门禁语义；现有 `gradeTask` / `canAccept` / `reviewNote` 仍为核心实现。

### P1：把「事件触发 + 规则反馈」做成可复用的轻量设施

- 延续 Jira 调研 §七的 `TodoEvent` + `TriggerBinding`，补上 ONES 的状态联动工程护栏：
  - `eventId + bindingId` 幂等；
  - 单次联动链内同一 binding/同一转换最多执行一次；
  - 最大深度上限（参考 ONES 的 10 层）与循环检测；
  - 超限/失败记录到日志/运行记录，不回滚已完成的核心状态转换。
- 把「拖到 Doing 自动 pi 开工」迁移成第一个内置 binding，保留零回归。

### P1：布局/模板轻量化

- 延续 Jira 调研 §八：布局注册表、Quick Create 渐进披露、必填 chips、命名空间扩展。
- 项目初始化/模板可作为轻量配置：预置标签、建议 checklist、cardType、Research/Stage 目录约定；不复制整棵项目数据树，不做模板中心 UI。

### P2：按真实需求考虑

- **接受后基线**：已有 `ResolutionSnapshot` / delta-first，在验收通过后把「已接受版本」更显式地展示为基线，后续修改显示差异；不做字段锁定与变更审批流。
- **文档与卡片互链**：Research/Stage URI 与 memo 已有；可继续让 MCP `resources/read` / 卡片引用更顺滑，不建 Wiki 页面树。
- **项目模块开关**：若未来项目 tab 增多，可把 Stages/Research/Proposals 等做成内置“组件”注册表，按项目启用/隐藏；保持默认可发现。
- **Skills 固化**：像 `tiny-todo-research` 一样把高频个人工作流写成项目 skill，比做自动化规则 UI 更轻。

### 不借清单

- 不做企业级空间/项目成员/角色权限、多级审批流（审批人/抄送/转交/撤回/动态审批人/字段锁定）。
- 不做可配置多级 Issue 层级（1:n / n:n 树引擎）、Issue Type 管理后台、字段/布局/工作流可视化编辑器。
- 不做 60+ 工具的全量平台 MCP、OAuth 云端账号体系；不扩为 Wiki/Test/OA/报表/工时全套套件。
- 不把 AI 助手做成独立于卡片与文档的聊天孤岛；产出仍应落为卡片、报告、memo、决议。

---

## 六、开放问题

| # | 问题 | 影响 | 初步倾向 |
| --- | --- | --- | --- |
| 1 | “合法动作 + 缺失条件”作为 `get_task` 的附加只读字段，还是新增独立 MCP 工具？ | 外部 Agent 接入复杂度、工具治理表 | 优先作为 `get_task` 的派生字段/资源，减少工具数量；需要时再加独立只读工具 |
| 2 | ONES 的「列表标签字段」如何映射到 Tiny-Todo 列表/看板？ | 卡片扫读效率 | 先用布局注册表和少量 chips（必填/研究状态/截止），不让看板行变成字段表 |
| 3 | 轻量项目模板是否需要 UI，还是用代码/skill 约定即可？ | 实现成本 | 先用 `project:init` + skill/文档约定验证；高频重复再做表单 |
| 4 | 事件联动防循环上限和日志落点？ | 与 `TodoEvent` 设计相关 | 10 层作为默认上限；执行记录进 `AgentRun.trigger`/本地审计，不建新表 |
| 5 | 是否需要「已接受基线」显式版本号/标签？ | 变更追踪成本 | 复用 `ResolutionSnapshot` 与 delta-first 即可，不新增版本实体 |

---

## 七、来源清单（均为 ONES 官方文档，访问日期 2026-12-20）

1. [What is ONES Project?](https://docs.ones.com/ones-project/what-is-ones-project/) — 产品定位、Issue 是核心、项目/组件/Issue/工作流、需求/任务/迭代/Bug/进度/发布管理概览。
2. [Overview](https://docs.ones.com/) — ONES.com 平台定位、ONES Project/Wiki/Test Management 关系。
3. [Project](https://docs.ones.com/ones-project/projects/) — 项目定义、10 类模板、项目复制、自定义模板。
4. [Components](https://docs.ones.com/ones-project/components/) — 组件类型、Issue Type Component、Scrum/瀑布/其他基础组件、增删组件。
5. [Issues](https://docs.ones.com/ones-project/issues/) — Issue 作为项目基本构建块。
6. [Issue status and workflow](https://docs.ones.com/ones-project/issues/issue-status-and-workflow/) — 状态/转换、显示条件、流转表单、明细校验、后置函数、状态联动与循环保护、批量/移动端转换。
7. [Issue layout](https://docs.ones.com/ones-project/issues/issue-layout/) — 详情页/新建页/列表标签字段/全局与局部布局。
8. [Issue hierarchy](https://docs.ones.com/ones-project/issues/issue-hierarchy/) — 可配置层级、1:n/n:n、树视图、父项状态联动、进度/工时汇总。
9. [Issue approval](https://docs.ones.com/ones-project/issues/issue-approval/) — 审批规则、字段锁定、变更审批、审批流/通知/历史。
10. [ONES MCP](https://docs.ones.com/ones-mcp/) — MCP 开放协议、OAuth、60+ 工具。
11. [ONES MCP use cases](https://docs.ones.com/ones-mcp/mcp-use-cases/) — 六个接入场景、先读类型/字段/可执行流转再写回。
12. [ONES Assistant](https://docs.ones.com/ones-assistant-new/) — Perceive/Reason/Act/Reflect、上下文感知、工具编排、写入确认、原生存档、Skills。
13. [Automation](https://docs.ones.com/ones-project/automation-management/) — 自动化规则管理与运行历史入口。

> 备注：ONES 文档为英文 Cloud 版在线指南，部分页面包含后台/企业版能力（如审批、层级、细粒度权限），其中许多配置在免费/基础版可能不可用；本报告仅据文档说明产品模型与设计思路，不对具体套餐功能做承诺。
