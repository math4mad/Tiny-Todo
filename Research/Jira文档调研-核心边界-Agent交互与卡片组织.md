# Jira 文档调研：核心边界、Agent 交互与卡片内容组织

> 关联任务：`tiny-todo://projects/tinytodo/tasks/task_f2a41d11b7fa`（调研：Jira 文档（核心边界、Agent 交互与卡片内容组织））
> 调研报告 URI：`tiny-todo://projects/tinytodo/research/Jira%E6%96%87%E6%A1%A3%E8%B0%83%E7%A0%94-%E6%A0%B8%E5%BF%83%E8%BE%B9%E7%95%8C-Agent%E4%BA%A4%E4%BA%92%E4%B8%8E%E5%8D%A1%E7%89%87%E7%BB%84%E7%BB%87.md`
> 来源：Atlassian 官方文档（见文末「来源清单」），调研日期 2026-12-20
> 对照基线：Tiny-Todo 当前实现（`src/shared/types.ts`、`src/shared/rubric.ts`、`backend/mcp/tools/*`、`docs/for-agents.md`、[`Research/Tiny-Todo核心边界与插件机制调研报告.md`](./Tiny-Todo核心边界与插件机制调研报告.md)）
> 结论先行：**Jira 官方文档把「work item（工作项）」当作人机协作的共享上下文与状态载体；其核心不是卡片长什么样，而是「工作项关系模型 + 可配置工作流/字段机制 + 权限与审计」。Agent 交互（分配、@提及、流转/列触发、草稿→人审→发布）与卡片内容组织（Quick Create 渐进披露、work type/字段/屏幕分离）是建在这个核心上的可配置表面。Tiny-Todo 应借鉴的是「卡片即共享上下文 + 机读契约 + 人审门禁 + 渐进披露」，而不是 Jira 的多级层级、字段/屏幕管理后台或团队权限体系。**

---

## 一、证据口径与先纠正三个术语

Atlassian 文档正在把术语从旧称迁移到新称：**issue → work item（工作项）、project → space（空间）**。本文按官方现用词写，但引用旧页面时保留原词。官方明确说明这不会改变已有 JQL / API 的 `summary` 等字段。

本次实际读取的官方页面分三类：

1. **产品入门页**（用户给的原始链接）：[Get Started with Jira: A Comprehensive Beginner's Guide](https://www.atlassian.com/software/jira/guides/getting-started/introduction)（官网标注 dateModified 2026-12-17）。它同时是产品介绍页，给出了 Jira 对自身定位、AI/Agent 与 MCP 的官方表述。
2. **Work item / 创建 / 类型文档**：[Create a work item and a subtask](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/)、[What are work types?](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-types/)。
3. **Agent 协作文档**：[Collaborate on work items with AI agents](https://support.atlassian.com/jira-software-cloud/docs/collaborate-on-work-items-with-ai-agents/)（2026-02-25 发布，页面持续更新）。

**先给结论**：Jira 文档里真正稳定的是「work item 是团队协作和 Agent 协作的单位」；具体 Agent 入口和字段排布都服务于这个单位。

---

## 二、Jira 文档里的「核心」是什么

### 2.1 官方原话与核心层次

入门页对 Jira 与简单待办清单的区分很直接：

> "A to-do list tracks individual tasks. Jira tracks work in context: who owns it, how it connects to other work, how it maps to a larger goal, and how it is progressing over time."
> "Jira includes AI features that work with the context already in your work items, and it acts as the system of record for both human and AI-agent work."

拆开看，Jira 的「核心」可以分四层：

| 层次             | 官方载体                                                             | 性质（机制 / 配置 / 外延）                           |
| -------------- | ---------------------------------------------------------------- | ------------------------------------------ |
| **工作项本身**      | Work item（旧称 issue）：标题、描述、类型、状态、负责人、字段、评论、附件、子项、链接               | **核心实体与协作单位**；所有协作围绕它组织                    |
| **工作项之间的关系模型** | 父子层级、工作类型（Epic / 标准项 / Subtask）、关联工作项、所属空间、标签、组件等                | **核心机制**：父子关系不绑定具体类型名（Subtask 除外，只能做子项）    |
| **工作流与字段机制**   | 可配置状态机、字段体系、字段上下文、屏幕/布局、权限方案                                     | **机制在核心，具体形态在配置**：工作类型、字段、工作流、屏幕都可按空间/团队配置 |
| **外围能力**       | 看板/列表/时间线/日历视图、报表与仪表盘、自动化规则、Marketplace 集成、Rovo Agent / AI / MCP | **外延/视图/集成层**：同一份工作项换不同视图或触发方式             |

### 2.2 核心 / 配置 / 视图 / 集成的边界

```text
核心层（稳定机制）
  Work item + 关系/层级模型 + 工作流引擎 + 字段机制 + 权限/审计 + 可配置方案

配置层（管理员/团队可改）
  Work types、字段定义与布局（screens/field schemes）、工作流状态与转换、字段上下文

协作表面（可切换入口）
  Quick Create / Full Form、Board 列触发、Workflow 转换触发、评论 @mention
  Agent Picker、Agents 区域、Rovo Chat / MCP

外延层（可插拔/可替换）
  视图、报表、自动化规则、Marketplace apps、第三方 Agent / 外部 MCP
```

这正好印证上一份调研的结论：**平台的核心不是「字段和展示的全集」，而是「工作项关系 + 状态机机制 + 数据/扩展契约」；字段集、工作流形态、Agent 入口和视图都是可配置或可替换表面。**

### 2.3 Jira 核心边界给 Tiny-Todo 的校准

| 问题 | Jira 的答案 | 对 Tiny-Todo 的校准 |
| --- | --- | --- |
| 卡片是不是核心？ | 是。所有协作围绕 work item 组织，Agent 也挂在 work item 上 | 一致：Tiny-Todo 的 Task 卡是聚合载体，不应把卡拆成靠外键拼的实体 |
| 工作项类型/层级是不是核心？ | 类型可配置、层级默认 3 层；父子关系是机制，类型名不是 | Tiny-Todo 核心保留「Proposal ↔ Task、父 Proposal ↔ 子 Proposal」基础关系；额外层级/卡片类型应走扩展，不写死进核心 |
| 工作流具体状态集是不是核心？ | 状态机引擎是核心，状态/转换配置化 | Tiny-Todo 核心保留门禁与合法转换（`reviewAt`、`reviewNote`、验收判定）；六步模板、看板列语义可外移 |
| Agent 是核心吗？ | Agent 是 work item 上的协作者/执行者，不改工作项本体；权限沿用既有体系 | Tiny-Todo 核心保留「交接契约 + 任务状态 + 运行证据 + 人审决议」；具体 Agent 适配、入口、聊天表面是插件/UI |

---

## 三、重点一：Jira 如何与 Agent 交互

### 3.1 官方给出的四种协作入口

Support 页面 *Collaborate on work items with AI agents* 明确列出，当一个 Agent 加入空间后，有四种协作方式：

1. **在 work item 上通过 Agents 按钮/选择器把 Agent 加为协作者**（等同于指派给 Agent；官方也描述为 assignee / agent picker）。
2. **在评论里 @mention Agent**：Agent 以该评论为上下文，并可能直接访问描述、附件等信息后开工。
3. **把 Agent 挂到工作流转换（workflow transition）上**：工作项流转到指定状态时触发 Agent，可附带自定义 prompt。
4. **把 Agent 挂到看板列（board column）上**：任何人把工作项移入该列时触发，适用于 team-managed software spaces。

此外，Agents 可以由工作项内直接创建（Create agent），或从 Rovo/第三方 Agent 目录选择；官方入门页还提供 **Atlassian Remote MCP Server**（`https://mcp.atlassian.com/v2/mcp`）让 AI agent 接入 Jira/Confluence。

### 3.2 Agent 交互的上下文、输出与人审门禁

官方文档对「Agent 怎么读、怎么交付、谁可见」有很克制的约定：

| 环节 | Jira 文档表述 | 设计要点 |
| --- | --- | --- |
| **输入上下文** | Agent 使用 work item 的 summary/title、description，也可能使用评论和附件；可能参考站点内其他工作项 | **卡片本身是 Agent 的上下文源**，不是另开一个聊天窗口把上下文带过去 |
| **触发身份** | 只有添加 Agent 的人、或触发流转的人能直接与 Agent 交互；有权限的人能看到工作项上显示了 Agent 已被触发 | 触发要留痕；可见性与交互权分离（团队场景） |
| **运行输出** | Agent 在 work item 的 **Agents 区域**给出输出，只有触发者本人可见；可在 Agent sessions 中查看活动 | **草稿默认私有**：没准备好前不污染公共评论区 |
| **人工发布** | 满意时点 **Publish** 完成工作；再把输出作为 **Draft comment** 或附件分享到工作项，供团队查看 | **草稿 → 人审 → 发布到卡片** 的两段式交付 |
| **权限与治理** | Agent 在 Jira 既有权限体系内工作（Agent 账号/空间角色）；启用 Rovo/AI/MCP 需要站点管理员；使用 Rovo credits 计费 | 治理在核心权限层，Agent 不绕过规则 |

### 3.3 哪些是 Jira 的核心机制，哪些是 Agent 表面

- **核心机制**：work item 作为共享上下文；状态/流转作为可触发事件；权限与审计；草稿与发布分离的人审门禁。
- **可替换表面**：Agent 选择器/目录、@mention 评论语法、工作流规则配置、看板列配置、Agents 区域 UI、具体 Agent 运行时（Rovo 或第三方 MCP Agent）、Agent 计费/额度。
- **一个关键判断**：Jira 没有为「Agent」另造一套任务实体。Agent 的产物最终仍沉淀为工作项上的 **comment / attachment / status**。这与 Tiny-Todo「外部 Agent 写回卡片、证据与决议留在卡片」方向一致。

### 3.4 和 Tiny-Todo 现状的逐项对照

| 能力 | Jira 文档 | Tiny-Todo 现状 | 判断 |
| --- | --- | --- | --- |
| 卡片作为共享上下文 | summary/description/comment/attachment 统一挂在 work item | Task 的 `title`/`notes`/`checklist`/`memo`/`AgentRun`/`ResolutionRecord` 挂在同卡或同源关系上 | **已同向**，继续作为核心不变量 |
| 把任务交给 Agent | Assignee/Agent picker；可选第三方 Agent | pi 坐席、拖到 Doing 自动开工、外部 Agent 经 MCP 读写 | Tiny-Todo 的执行器模型更轻；不要为每个 Agent 往 `Task` 加字段 |
| 评论 @mention 触发 | Activity → comment @Agent，带评论上下文开工 | 有任务卡评论/评审评论、任务聊天，但没有通用评论触发 Agent 契约 | 可做**插件级入口**，核心只需暴露「评论/指令上下文 + 触发事件」 |
| 状态/列触发 Agent | 工作流转换规则 + 看板列 Agent | 拖到 Doing 自动开工（硬编码在 autopilot/派单逻辑）、无通用摆放规则 | 可借“声明式触发绑定”，但核心只应有状态转换事件，绑定规则放插件/配置 |
| 运行输出与人工审查 | Agents 区域私有草稿 → Publish/comment/attachment | `AgentRun`、`ReviewPanel` 证据优先、`gradeTask` 四档、`ResolutionRecord`、退回必须 `reviewNote` | **Tiny-Todo 的证据门禁更强、更适合单人本地**；可借“草稿默认私有、发布才进公共记录” |
| 权限/多用户治理 | 站点权限、Space roles、Agent 账号、审计 | 单人本地 + MCP token / API 角色拆分（进行中的 Agent 平台互通提案） | **不照搬团队 RBAC**；保留本地 token 权限与操作审计 |
| Agent 接入协议 | 官方 Remote MCP + 第三方 Agent/MCP | 本地 MCP server（`/mcp`，工具 + resources）、`tiny-todo://` URI | 同向：**MCP/URI 是外部 Agent 的稳定契约层**，具体适配插件化 |

### 3.5 对 Tiny-Todo「与 Agent 交互」的借鉴清单

**值得借鉴（按优先级）**

1. **卡片即交接单**：派单时把「问题、范围、验收标准、证据义务」写明在卡片上，而不是把关键上下文只留在聊天记录里。这与 Tiny-Todo 已有 `reviewPromptBlock` / 验收标准方向一致，可继续强化模板化。
2. **输出两段式：私有草稿 → 人审 → 发布**：Agent 输出先进入 `AgentRun` / 运行证据或草稿 memo，经人验收后才成为卡片正式结果/决议；Tiny-Todo 已有 `ReviewPanel` 和 `ResolutionRecord`，可把「草稿/已发布」状态语义说清楚，避免 Agent 一写完就当成定论。
3. **触发即留痕，且回链来源**：Jira 的触发者、评论、流转都可追溯；Tiny-Todo 可在 AgentRun / ResolutionRecord 中保留「哪条评论 / 哪次状态转换 / 哪个外部提交触发」的引用，便于复盘。
4. **状态转换事件作为稳定扩展点**：核心发出 `task.stageChanged` / `task.reviewAt` / `task.done` 这类语义事件，第三方适配器（T3 Code、OpenCode、Codex、Claude Code 等）通过插件监听，而不是在核心硬编码某个平台。Tiny-Todo 已有「Agent 平台互通」提案（`AgentTaskEnvelope`、MCP 角色拆分、`agent_submissions`），本调研结论支持该方向。
5. **接口协议优先**：像 Jira 把接入能力放在 MCP/API/Marketplace 一样，Tiny-Todo 继续用 MCP + URI 作为外部 Agent 入口；UI 里的 Agent 按钮/选择器是可替换插件，不是核心实体。

**不要照搬**

- 多 Agent 目录/市场、推荐位、收藏与 Favorites 分类（单人本地不需要目录运营）。
- 为 Agent 单独建账号并接入团队 RBAC、工单计费/credits 体系。
- 在核心代码里绑定四种 Agent 入口（pick、mention、transition、column）；应抽象成「触发事件 → 绑定 → 执行器」的插件机制，待真实需求出现再做配置 UI。
- 让 Agent 自动流转/发布结果而无人工确认；Tiny-Todo 的本地定位与 `reviewAt` 门禁要求保留人类最终判断。

---

## 四、重点二：Jira 的卡片内容组织形式

### 4.1 创建入口：Quick Create 渐进披露

Support 文档 *Create a work item and a subtask* 详细描述了默认创建体验：

- 顶部是 **空间 + work type**（默认取当前空间、上次使用的类型）。
- **标题（Title）** 与 **描述（Description）** 固定展示：描述框可纵向扩展，支持代码块、表格、粘贴图片、斜杠命令（`/` 呼出元素或 Rovo）。
- 标题下方显示 **最多 3 个必填字段**（chips）；没有必填时只显示可选字段。
- 再显示管理员配置中接下来的 **3 个可选字段**；更多字段通过展开 **Full form** 填写。
- 创建弹窗可最小化为底部 Dock（保留草稿，不打断当前工作）；勾选 "Create another" 可连续创建。
- 管理员通过字段排序控制 Quick Create 显示哪些字段；若必填字段 >3、自定义创建屏幕或 Forge 插件修改，则自动进入 Full form。
- 此外有 Backlog 行内创建、Board 上创建、Rovo `/create-work-items`、命令面板（⌘/Ctrl+K）等入口；创建时 AI 还可根据标题推荐并链接相似工作项。

**设计意图很清楚**：核心只要求少量关键字段即可落卡，其余字段**渐进披露**；不同入口可以有不同的创建表面，但落到同一个 work item。

### 4.2 工作类型与层级：关系是核心，类型名是配置

- **Work type 可自定义**：默认集合按空间模板提供。Business 空间默认 `Task` + `Subtask`；Software 空间默认 `Epic`、`Bug`、`Story`、`Task`、`Subtask`；Service Management 还有 `Change`、`Incident`、`Problem`、`Service request` 等。
- **层级默认 3 层**：较大的工作（默认 Epic，层级 1）→ 标准工作项（层 0，如 Story/Task/Bug）→ 子任务（层 -1，Subtask）。Premium/Enterprise 可增加自定义层级。
- **父子关系不绑定类型**：任何 work type 都可以既有父又有子（文档原话：父子关系不限于特定工作类型），**唯一例外是 Subtask 只能做子项**。
- **约束/治理**：一个父项最多显示 500 个子项（官方给的是最佳实践提示）；修改层级配置会破坏现有父子关系且需确认；子任务继承父项的 space、安全级别、sprint（software spaces）。
- **类型可演化**：创建后可以更改 work type（例如把 Task 改成 Bug），若字段/工作流不同会出现迁移界面；也可在标准项与 Subtask 之间转换（有子项时受限）；Backlog 可 **Split work item**，新项继承大部分字段，原项与新项建立链接，状态回到工作流起点。

### 4.3 字段、布局与屏幕：机制和配置分离

- Work item 的字段不是硬编码在页面里，而是配套 **字段定义 / 字段上下文 / 字段方案 / Screen / Screen Scheme** 等配置层。
- 字段按 work type 出现在不同 Screen 上；管理员可调整字段顺序、分组、必填；Quick Create 的"前三个必填 + 后三个可选"就是字段排序的结果。
- 自定义字段可被 JQL 搜索/索引（字段名或 `customfield_*` ID）；层级也可通过 `hierarchyLevel`、`parent`、`type` 查询。
- Work item 详情页聚合：标题/描述、字段、状态/负责人、Activity（评论、附件、活动）、Linked work items、子项、Agents/Agent sessions。

### 4.4 和 Tiny-Todo 现状的逐项对照

| 维度 | Jira 文档 | Tiny-Todo 现状（代码/文档） | 判断 |
| --- | --- | --- | --- |
| 核心载体 | 通用 work item + 可配置 work type/字段/屏幕 | 固定强类型的 `Task`：`title`/`notes`/`status`/`stage`/`projectId`/`tagIds`/`when`/`deadline`/`priority`/`checklist`/`repeat`/`pinned`/`reviewAt`/`reviewNote`/`sourceTaskId`/`sourceMemoId`/`proposalId`/`commit`/`branch`/`worktree`/`stageUri`/`machine`/`model` | Tiny-Todo 是「富卡片」而非「通用工单」，不应为了通用性把核心字段改成任意字段袋 |
| 聚合节点 | 父/子项 + 关联工作项 | `Proposal` 同源聚合任务；子提案挂 `parentProposalId`；六步模板是一套约定 | 关系模型已有，且比 Jira 更贴合「一张卡聚合一个问题的多个侧面」；不要加任意深度层级 |
| 内容结构 | 标题 + 富描述 + 字段 + 评论/附件 + Agent 区 | 标题 + notes（Markdown，支持表格/容器/公式/memo 引用）+ checklist（`required` 必填项）+ memo + work/evidence 区 + 评审/决议时间线 | 已有同等要素；差异在「布局是否可配置」与「Agent 输出区是否独立」 |
| 创建体验 | Quick Create：固定标题/描述 + ≤3 必填 + 3 可选；可展开 Full form / Dock | QuickAdd 捕获待办；任务详情是分区面板（Notes / Checklist / Memo / Work / Review / Seat / Timeline 等） | 可借**渐进披露**：QuickAdd 只露关键字段，把 `checklist` 必填项、验收标准等作为可配置 hints/chips，不把全部字段塞进捕获框 |
| 必填与门禁 | 必填字段 chips 在创建时提示；状态机/屏幕约束 | `ChecklistItem.required` 验收未满足必须写原因；`reviewAt`/`reviewNote` 门禁；`gradeTask` 四档 | **Tiny-Todo 已有更贴近 Agent 证据的必填门禁**；Jira 值得借的是创建时的可见提示（chips），不是替代门禁 |
| 类型/字段扩展 | Work types + custom fields + screens/schemes | 无 `cardType`、无命名空间扩展字段；`Task` schema 固定；`LIBRARY_VERSION=19` | 后续若做，走 **命名空间扩展字段 + cardType 注册**（插件/配置层），核心不直接改 `Task` |
| 层级 | 默认 3 层，可加层级；父子关系不限类型名 | Proposal 一层嵌套（父提案→子提案），任务归一个 Proposal，跨切面用 tag | 维持轻量层级；多级层级/Work type 转换/500 子项治理**不借** |
| 创建时的上下文辅助 | AI 推荐相似工作项并可立即链接；从 Backlog/Board 创建会继承当前上下文 | 现有 `sourceTaskId/sourceMemoId/proposalId` 溯源；Follow-up 草稿；尚无通用相似卡片推荐 | 可做**只读建议插件**（MCP 搜索/摘要），不写进核心 schema |

### 4.5 对 Tiny-Todo「卡片内容组织」的借鉴清单

**值得借鉴**

1. **Quick Create 渐进披露原则**：捕获时只展示「标题 + 描述 + 少量关键字段（如项目/日期/优先级/必填 checklist）」，其余在详情面板展开；降低开卡摩擦，又不丢信息。可先以 UI 约定/配置做，不需要改核心 schema。
2. **创建时可见的必填提示**：把「验收必须满足的 checklist / 证据义务」以 chips 或简短提示前置在卡片顶部/创建处，呼应 Jira 的必填字段 chips 与 Tiny-Todo 的 `required` 语义。
3. **布局与 schema 分离**：把 Task 详情现有分区（Notes / Checklist / Memo / Work / Review / Timeline / Seat）视为**可排序、可折叠、可配置的布局**，而不是在 `Task` 上继续加平铺字段；后续插件可贡献只读区块或命名空间数据。
4. **轻量 `cardType` 插件点**：若以后要区分「调研卡 / 实现卡 / 缺陷卡 / 决策卡」，用插件注册 `cardType` → 默认模板、建议 checklist、校验规则；核心保持 `Task` 结构与流转门禁不变（对应上一份报告的命名空间扩展字段方案）。
5. **上下文相关的创建入口**：Jira 从 Backlog/Board/子项创建时继承上下文；Tiny-Todo 已有 Proposal 内建卡、研究 follow-up、proposalId 归属。可把「在哪张卡/哪个 Proposal 下创建」的继承规则做成模板/插件，而非复制出多套实体。
6. **草稿区与公共区的分隔**：参考 Jira 的 Agents 区域与 Draft comment，把 Agent 运行输出（草稿）与卡片正式 notes/review 结果分开，避免未审内容污染记录；通过发布动作转入卡片并进 `ResolutionRecord`/memo。

**不借 / 缓做**

- 不引入多级 work type 层级、任意父子和 Work type 相互转换（Tiny-Todo 的轻量 Proposal/Task 已够用，层级会抬高核心复杂度）。
- 不做管理员式的字段/屏幕/上下文管理后台（单人本地应用收益远小于复杂度）。
- 不把 `Task` 改成 EAV/自定义字段袋；核心强类型字段继续服务聚合语义与读模型。
- 不照搬 Jira 的目录化 Agent 选择器、Favorites/Coding agents 分类、Rovo credit 计费与 Marketplace 生态。

---

## 五、总表：核心 / 配置 / 插件 / 不借

| 能力 | Tiny-Todo 归属 | 理由 |
| --- | --- | --- |
| 卡片身份、URI、聚合语义（问题+上下文+证据+结果同卡） | **核心不变量** | 卡是协作与 Agent 上下文的单位，与 Jira「work item 为系统记录」一致 |
| 状态 / 阶段转换、验收门禁、`reviewNote`、`ResolutionRecord` | **核心不变量** | Jira 把工作流引擎放核心、状态集放配置；Tiny-Todo 核心保留门禁语义 |
| `board.json` 可携带、`LIBRARY_VERSION`、JSON 序列化、迁移 | **核心不变量** | 数据契约；扩展字段必须可随卡迁移、卸载不破坏读模型 |
| 状态转换 / 评论 / 运行事件契约（哪些事件可被订阅） | **核心契约** | Jira 用工作流转换/列作为触发点；核心只需定义事件语义 |
| Agent 交接契约（`AgentTaskEnvelope` / MCP / `tiny-todo://`） | **核心契约** | 对齐 Jira Remote MCP 思路；外部 Agent 是插件，接入协议稳定 |
| Agent 适配器（pi、T3 Code、OpenCode、Codex…） | **插件** | 变化因子；现有「Agent 平台互通」提案方向 |
| Agent 入口 UI（Agents 按钮、@mention 评论触发、流程/列触发绑定配置） | **插件 / UI** | Jira 的四种入口是表面；核心只提供事件与触发上下文 |
| Agent 运行记录、证据、私有草稿→发布语义 | **核心读模型 + 插件表面** | 证据留在 `AgentRun`/`Verification`/Review 门禁；展示与发布动作可为 UI/插件 |
| 任务详情布局（分区排序/折叠/插件区块） | **配置 / 插件视图** | Jira 的 screen/layout 是配置；Tiny-Todo 已有分区组件，可逐步抽成布局注册 |
| 卡片类型、自定义字段命名空间、模板 | **插件 / 配置**（Phase 2+） | 对应 Jira work type + custom fields，但不要把配置后台带进核心 |
| Quick Create 渐进披露、相似项建议 | **借鉴的 UI 约定** | 低成本高收益，不改核心 schema |
| 多级层级、Work type 转换、字段/屏幕管理后台、RBAC、Agent 计费 | **不借** | 团队/企业规模代价，偏离 Tiny-Todo 单人本地 + 任务管理定位 |

---

## 六、建议落地顺序（轻量，不改核心方向）

> 以下为基于公开文档与仓库现状的建议，供后续拆任务参考，不代表已决定实施。

1. **P0 先写清边界文档（不改 schema）**
   - 把「Agent 交互 = 核心事件契约 + 插件入口/适配器」「卡片内容 = 核心聚合语义 + 可配置布局/扩展命名空间」写成决策记录（ADR），与上一份《Tiny-Todo 核心边界与插件机制调研报告》的四类不变量对齐。
   - 明确「外部 Agent 只能通过 MCP/`AgentTaskEnvelope` 拿到卡片上下文并写回结果；卡片状态转换与验收门禁由核心判定」。

2. **P1 低成本 UI / 语义完善**
   - QuickAdd 渐进披露：捕获只显示标题 + 少量关键项；把必填 checklist / 验收提示做成卡片顶部可见 chips。
   - 卡片的 Agent 输出区区分「草稿 / 已发布」：沿用 `AgentRun` 与 `ReviewPanel`，补一个清晰的发布/采纳语义，最终落入 `ResolutionRecord` / memo，而不是直接改 notes 当作已确认。
   - 补事件回链：在运行/决议记录里保留触发来源（评论、状态转换、外部提交 URI）。

3. **P2 按真实需求做插件化扩展**
   - 布局注册：Task 详情分区可由视图配置排序/折叠；插件只读区块与命名空间字段随卡导出/同步。
   - cardType 注册：如 Research/Implementation/Decision 模板作为内置插件，核心仍是同一个 `Task` + 同一套门禁。
   - 声明式 Agent 触发绑定：把「拖到 Doing 自动开工」从硬编码逻辑抽为插件监听核心状态转换事件的示例；后续再按需加评论触发或外部 Agent 分配入口。

---

## 七、补充方案：Tiny-Todo「Agent 协作三件事」的落实设计

> 用户确认：**「卡片即上下文」已经有了**（Task/Proposal + notes/memo/checklist/证据/决议都挂在卡上）。本节只把后三条——**草稿/人工审核/发布分离、触发留痕回链、事件契约插件化**——展开成可落地的方案。
>
> 方案原则：**不新增「Agent 实体」，也不把审批/消息塞进 `Task` 字段。** 在现有结构上做增量：
>
> - `AgentRun`：一次执行 + 私有草稿产出 + 触发来源
> - `ResolutionRecord` / `Task.reviewAt` / `reviewNote`：人工审核门禁
> - `Memo` / `ReviewComment`：发布后的卡片正式内容
> - `TodoEvent` + `TriggerBinding`：核心只发事件，由插件决定谁在什么条件下开工

### 7.1 最小承载字段（可选、additive）

建议给 `AgentRun` 增加两个可选字段（不建新表，不改 `RunStatus` 语义）：

```ts
type RunPublicationState = 'draft' | 'submitted' | 'published' | 'returned'

interface RunPublication {
  state: RunPublicationState
  submittedAt?: string
  publishedAt?: string
  publishedBy?: 'human'
  resolutionId?: Id       // 对应 human 的 review-accept / review-return
  memoId?: Id             // 发布到卡片的结果载体（或 commentId）
  commentId?: Id
  summary?: string        // 人审后确认的短摘要（不是原始 output 全文）
}

interface RunTrigger {
  eventId: Id
  kind: 'manual' | 'stage-change' | 'comment' | 'transition' | 'external-submission' | 'rework'
  via: 'ui' | 'mcp' | 'assistant' | 'plugin'
  actor: 'human' | 'agent' | 'system'
  sourceId?: Id           // commentId / resolutionId / submissionId
  fromStage?: KanbanStage
  toStage?: KanbanStage
  pluginId?: string
  at: string
}

interface AgentRun {
  // ...现有字段
  publication?: RunPublication
  trigger?: RunTrigger
}
```

- `RunStatus` 继续表达「运行结果」（running / ok / error / canceled）；`publication.state` 表达「产物有没有被人审过、有没有进入卡片」，两者不能混用。
- 同时建议 `Memo.sourceRunId?: Id`（发布后 memo 指回来源 run，形成双向回链）。
- 旧 run 没有这两个字段时按「历史运行日志/草稿」处理，不做迁移；字段进 Library normalize、`board.json` 导出/导入与 peer sync（沿用 Stage 85 的 additive 做法，不升 `LIBRARY_VERSION`）。

### 7.2 草稿 / 人工审核 / 发布分离

```text
running ──ok──► draft ──人工提交/交回验收──► submitted
                                              ├─ 人验收通过 ─► published
                                              └─ 人退回（必填 reviewNote）─► returned
returned ──下一次修改运行──► draft（trigger=rework，带上次 reviewNote）
```

- **`draft`**：Agent 写完后，`output` 只留在 `AgentRun` / `SeatArea` 运行区；**不自动追加到 `Task.notes`、memo 或 checklist**。这里的「私有」不是权限安全边界（本地单人应用），而是**记录卫生**：没经人确认的输出不污染卡片正式记录。
- **`submitted`**：Agent 通过现有 `update_task { review: true }` 交回验收（已有 `Task.reviewAt` 机制），或外部提交进入待审队列（对齐进行中的 `agent_submissions` 提案）。
- **`published`**：人在 `ReviewPanel` / `SeatArea` 点「发布到卡片」：
  1. 弹窗预览、可编辑摘要；
  2. 生成一条 memo（或 `ReviewComment`），来源记为 `Memo.sourceRunId = run.id`；
  3. 写现有 `ResolutionRecord`（`review-accept`，带 `runId`、`grade`、`evidence`）；
  4. 更新 `publication` 的 `state/resolutionId/memoId/publishedAt`；
  5. 任务完成（`reviewAt` 清空）。
- **`returned`**：人在 `ReviewPanel` 退回：
  1. 仍走现有 `reviewNote` 必填 + `ResolutionRecord(review-return)`；
  2. `publication.state = 'returned'`，保留原草稿；
  3. 下一次运行 `trigger.kind = 'rework'` 并引用这次 `resolutionId`，prompt 继续带 `reviewNote`。

**UI 与 MCP 边界**

- `SeatArea` / `ReviewPanel` 的运行卡片上显示状态徽标：`草稿 / 待验收 / 已发布 / 已退回`。
- 「发布到卡片」只走人类 UI 的共享写函数，**不暴露给 Agent 的 MCP 工具**；Agent 只能 `update_task { review: true }` 交回、写 `record_verification` 证据、写草稿，不能自己把输出标成 `published`。
- `get_run` / `list_runs` 返回 `trigger` 和 `publication`（只读）。
- `presentTask` 只附带最新 run 的 `publication.state` / `publication.memoId` 等摘要，避免把整段 output 灌进任务 JSON。

### 7.3 触发留痕与回链

**所有开工入口收口到一个 helper**

现在触发 pi 开工散落在 `src/lib/autopilot.ts`、任务右键菜单、拖到 Doing 等位置。改成统一：

```ts
startAgentRun({ task, project, adapterId: 'pi', trigger })
```

每次创建 `AgentRun` 必须带 `trigger`（旧路径暂时允许 null）：

| 触发场景 | `trigger` |
| --- | --- |
| 拖卡 / 菜单移入 Doing | `kind: 'stage-change'`, `fromStage`, `toStage`, `via: 'ui'`, `actor: 'human'` |
| 右键 / 命令面板手动开工 | `kind: 'manual'`, `via: 'ui' \| 'assistant'` |
| 评论上的「交给 Agent」 | `kind: 'comment'`, `sourceId: commentId` |
| 退回后 rework | `kind: 'rework'`, `sourceId: resolutionId` |
| 外部平台提交 | `kind: 'external-submission'`, `sourceId: submissionId`, `pluginId` |
| 插件规则触发 | `kind: 'transition'`, `sourceId: ruleId`, `pluginId` |

**回链关系直接复用现有实体，不加时间线表**

```text
AgentRun.trigger.sourceId ──► ReviewComment / ResolutionRecord / Submission
AgentRun.taskId           ──► Task
ResolutionRecord.runId    ──► AgentRun
AgentRun.publication.resolutionId / memoId ──► ResolutionRecord / Memo
Memo.sourceRunId          ──► AgentRun
```

- `AgentRun.trigger` 随 Library 落库、进 `board.json`、随 peer sync 走，跨设备可见。
- 新增纯读模型 `buildTaskTrace(library, taskId)`（放 `src/shared/`）：把 run + trigger + resolution + published memo 拼成卡片上的「Agent 活动」列表，例如：
  - `由 看板移入 Doing 触发 · 人 · 08:12`
  - `由评论 #comment_xxx 触发 · 人 · 09:03`
  - `退回：缺少回归测试（reviewNote）· 决议 res_xxx`
  - `已发布为 memo_xxx · 人验收 · 10:15`
- 现有 `TaskTimeline` 读本机 SQLite `audit`，不同步；保留作本地调试审计即可，**不要让它承担可同步的协作回链**。
- `ReviewComment` 已带 `resolution.delta.runId`，补 `trigger.commentId` 后评论 ↔ run ↔ 决议双向可跳。

### 7.4 事件契约插件化

**核心只定义事件与触发上下文**

新增纯模块 `src/shared/events.ts`，版本化事件：

```ts
type TodoEventType =
  | 'task.stage.changed'
  | 'task.review.submitted'
  | 'task.review.accepted'
  | 'task.review.returned'
  | 'task.comment.created'
  | 'run.finished'
  | 'proposal.closed'

interface TodoEvent {
  version: 1
  id: Id
  type: TodoEventType
  at: string
  actor: 'human' | 'agent' | 'system'
  via: 'ui' | 'mcp' | 'assistant' | 'plugin'
  projectId: Id | null
  taskId?: Id | null
  proposalId?: Id | null
  runId?: Id | null
  causedBy?: { kind: 'comment' | 'resolution' | 'submission' | 'rule'; id: Id }
  payload: Record<string, string | number | boolean | null> // 仅 ID/状态等小字段，不放正文
}
```

事件在核心状态写成功后发出：`applyStage`、验收通过/退回、run 结束、评论创建、提案收尾。**事件只带 ID 和状态，不带 notes/memo/prompt 正文**，避免通知通道变成第二份内容存储。

**声明式 TriggerBinding + Adapter 注册表**

```ts
interface TriggerBinding {
  id: string
  pluginId: string
  on: TodoEventType[]
  when?: {
    projectId?: string
    fromStage?: KanbanStage
    toStage?: KanbanStage
    runStatus?: RunStatus
  }
  action: {
    kind: 'start-agent'
    adapterId: string
    promptTemplate?: string
  }
}
```

- 纯函数 `matchBindings(event, bindings)` 负责匹配，便于单测。
- 触发后调用 adapter 注册表（复用/对齐现有「Agent 平台互通」提案的 `HarnessAdapter` 方向：pi、外部 MCP 提交、后续 T3/OpenCode 等）。
- **防抖与幂等**：
  - 用 `eventId + bindingId` 去重；已存在相同 `trigger.eventId` 的 run 直接跳过；
  - Agent 运行本身产生的结果不会反向触发同一条 binding（除非显式配置且带次数上限）；
  - `actor === 'agent'` 默认不能触发新的 Agent（防循环），需要规则显式允许；
  - 每个 binding 可做每任务并发上限。

**把现有硬编码迁移为第一个内置 binding**

- 现在「拖到 Doing 自动 pi 开工」保留**完全相同的用户行为**，但实现改为内置绑定：

  ```ts
  {
    id: 'builtin:doing-starts-pi',
    pluginId: 'builtin:autopilot',
    on: ['task.stage.changed'],
    when: { toStage: 'doing' },
    action: { kind: 'start-agent', adapterId: 'pi' },
  }
  ```

- 右键「Start pi on this card」走 `kind: 'manual'`，不经过 binding。
- 后续 Jira 的另外三个表面都只是新增 binding/UI：
  - 评论 @Agent → `task.comment.created` + UI 生成 comment 触发
  - 工作流转换触发 → 任意 `task.stage.changed` 绑定
  - 看板列触发 → `toStage === column.stage` 绑定
- **一期不做的部分**：规则可视化编辑后台、运行时第三方插件加载、规则市场、Webhook 重试队列。先把绑定放在代码里的内置插件注册表，项目策略只负责开关；等出现真实外部作者需求再谈 manifest/UI。

### 7.5 实施顺序与验收

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| **P1：草稿/审核/发布** | `AgentRun.publication`、`Memo.sourceRunId`；`SeatArea`/`ReviewPanel` 状态徽标与「发布到卡片」；退回落 `returned`；MCP presenter 暴露 publication | 未经人点发布，run output 不出现在 notes/memo；通过后生成 memo + resolution + 回链；退回后 `reviewNote` 必填并带入下次运行 |
| **P2：触发留痕** | `AgentRun.trigger`；统一 `startAgentRun`；所有入口传 trigger；`buildTaskTrace` + 卡片活动区；board.json/normalize/peer sync 字段 | 每次新 run 都有 trigger（旧数据 null）；触发来源在卡片可见、可点回评论/决议；同步后字段仍在 |
| **P3：事件契约与绑定** | `events.ts` 概念/纯函数、内置 binding 注册表、adapter 注册表；把 Doing→pi 迁移为内置 binding；去重与防循环 | 现有拖到 Doing 行为零回归；同事件不重复开工；关掉 binding 后拖卡不再自动开工但手动开工仍可用；新增触发场景不改核心状态机 |

**范围控制**：不建新表、不升 `LIBRARY_VERSION`（字段均为可选 additive）、不把 Agent 平台名写进 `Task`、不做多级层级/Agent 选择器/团队 RBAC。这样三条分别落在「run 产物状态」「run 触发元数据 + 读模型」「核心事件 + 静态插件绑定」上，和 §五 以及上一份《Tiny-Todo 核心边界与插件机制调研报告》的四类不变量对齐。

---

## 八、补充方案：卡片内容组织的四项借鉴落地设计

> 对应 §四「卡片内容组织」与 §4.5 的借鉴清单。原则：**只动卡片表面与扩展契约，不把核心 `Task` 改成通用 EAV 工单，不做管理员式的字段/屏幕后台。** 现有实现基线：`QuickAdd.tsx`、`taskDetail/Checklist.tsx`、`TaskDetail.tsx`、`src/shared/types.ts`、`src/shared/library.ts`。

### 8.1 Quick Create 渐进披露

**现状**：`QuickAdd.tsx` 只有一个自然语言输入框，`parseQuickAdd` 已能从文本提取日期、标签、项目等，回车即创建；全部字段在右侧 `TaskDetail` 里平铺展开，创建时看不到「还缺什么」，也不容易在捕获瞬间补一个验收项。

**建议交互**：保留现有单行快速捕获作为默认形态，**不新增必填字段**；仅当用户开始输入或有内容后，在输入框下方渐显最多 3 个结构化 chips：

| chip | 来源 | 交互 |
| --- | --- | --- |
| 项目 / Inbox | 当前视图或 `parseQuickAdd` 推断 | 点击切换项目 / Inbox |
| 时间（今天 / 明天 / 日期 / 某天） | `parseQuickAdd` 推断 | 点击打开日期选择 |
| 一个当前视图相关 chip | 如标签 / 优先级 /「添加验收标准」 | 点击补一个；其余收进「更多…」 |

规则：

- 默认只展示 **标题输入 + 最多 3 个 chips**；更多字段点「更多…」直接打开现有 `TaskDetail`（`createOpenDetail` 已有）。
- 回车创建、`Shift+Enter` 换行、创建后焦点留在输入框（现状已支持连续添加）；`Esc` 清空。
- 捕获草稿保存在 `ui` 或 `localStorage`，不写 Library；关闭/刷新可恢复或明确丢弃。
- 输入文本仍然优先解析；chips 显示解析结果并允许覆盖，不出现「先选 chip 再输入」的强制流程。
- 在项目 Research/Board 视图里可带上下文默认值（如当前项目、当前 tag），但不隐藏、不锁死。

**明确不做**：不复制 Jira 的 Full form / Dock 双模式（详情面板本身就是 Full form）；不在捕获框里展示全部字段或自定义字段；不因为「没有填优先级/验收标准」阻止创建普通待办。

**验收**：创建一条常见待办的操作次数不增加；解析结果与手动修改一致；不填任何可选 chip 也能回车完成创建。

### 8.2 必填字段 chips

先区分两类「必填」：

| 类型 | 含义 | Tiny-Todo 载体 | 是否阻塞 |
| --- | --- | --- | --- |
| **输入必填** | 模板/卡片类型要求的字段，如调研卡的「来源」、实现卡的「验收标准」 | 将来 `cardType` 声明（见 §8.4） | 仅在对应 cardType 的创建/提交提示 |
| **验收必须** | 交付时要满足的标准 | 现有 `ChecklistItem.required === true` | 现有验收门禁：未满足必须说明原因；不新增阻塞 |
| **项目门禁** | 该项目要求验收时必须有证据 | `projectPolicy.verification === 'required'` | 保持现有门禁，只做可见提示 |

> 不新增 `Task.requiredFields`；直接把现有 `checklist[].required` 和项目策略提升为可见 chips。

**展示位置**

1. **Quick Create 渐显区**：输入「验收标准」时生成 `checklist` 项并默认 `required: true`；显示 `验收 0/2` 或 `必须：…` chip，最多显示前 3 条，其余 `+N` 可展开。
2. **任务详情顶部（标题/状态下方，或 `ReadinessPanel` 头部）**：仅当 `required` 条目 > 0 或项目门禁生效时显示。例：
   - `必须 · 提供回归测试`（未勾选：warning 色）
   - `必须 · 证据已记录`（已满足：中性/勾选态）
   - `门禁 · 需要运行证据`（只读，来自项目策略）
   - 点击 chip 滚动/定位到 Checklist 对应项或打开 Review 面板。
3. **看板/复核上下文**：`ReviewPanel` 继续消费 `required` 清单，不另建状态模型；只把同一份派生结果作为 chips 前置显示。

**数据与纯函数**：不新增字段。新增纯选择器，例如 `src/shared/acceptance.ts`：`requiredCriteria(task)` → `{ total, met, unmet[] }`；`acceptanceChips(task, policy)` → 稳定 chip 列表（id / label / state / source）。单测覆盖：无 required 项不显示；全部满足；部分满足；项目策略为 optional 时不显示证据门禁 chip。

**明确不做**：全部 checklist 项都做成 chip；把必填提示做成硬阻断；与 `ReviewPanel` 现有检查规则重复实现。

### 8.3 布局与 schema 分离

**边界**：

- **schema**：`Task` / `Memo` / `AgentRun` / `ResolutionRecord` 等存储结构，核心强类型不改为任意字段袋。
- **layout**：卡片详情面板里分区的顺序、显隐、折叠和插件只读区块；只影响呈现。
- 布局配置不进 `Task` 字段或 `board.json`；个人偏好存本机 app store（类似 `textSize` / markdown 设置），不污染库数据。

**建议结构**：把 `TaskDetail.tsx` 里当前硬编码的分区顺序抽成纯声明注册表（`src/lib/cardLayout.ts` 或 `src/shared/cardLayout.ts`）：

```ts
export interface CardSectionDef {
  id:
    | 'review'
    | 'notes'
    | 'checklist'
    | 'work'
    | 'memo'
    | 'seat'
    | 'resolution'
    | 'timeline'
    | 'extension'
  titleKey?: MessageKey
  defaultOrder: number
  /** 在哪些上下文出现：详情 / 复核 / 只读摘要 */
  contexts?: ('detail' | 'review' | 'compact')[]
  /** 插件贡献的只读区块；核心区块不经过插件 */
  pluginId?: string
  render?: React.ComponentType<{ task: Task }>
}

export function resolveCardSections(input: {
  cardType?: string
  context: 'detail' | 'review' | 'compact'
  prefs?: { order?: string[]; hidden?: string[] }
}): CardSectionDef[]
```

分三步落地：

1. **抽取现有分区**：`TaskDetail` 改为按 `resolveCardSections` 顺序渲染现有组件（`NotesField` / `WorkSection` / `MemoSection` / `SeatArea` / `Checklist` / `ResolutionTimeline` / `TaskTimeline` 等），默认顺序与现在一致，**零视觉回归**。
2. **上下文变体**：`review` 上下文把 `ReviewPanel` / 验收 chips / 证据放前面；普通 `detail` 保持现状。
3. **可选偏好 / cardType 覆盖**：本机设置可调顺序/折叠（先只做隐藏次要区块或折叠，不急着做拖拽排序 UI）；`cardType` 只提供默认布局覆盖。

**插件区块规则**：

- 区块接收只读 `{ task, library }`，写操作必须回调核心 action / MCP，不允许插件直接改 `Task`。
- 未知/已卸载插件区块 id 静默忽略，不报错、不影响其他区块。
- 保持简单列表，不做复杂的拖拽嵌套布局。

**验收**：默认详情顺序、现有交互与测试不变；改变 section 注册表可调整顺序/隐藏而不动数据；禁用某区块不丢数据；不存在 `Task` schema 变更。

### 8.4 轻量 `cardType` 与命名空间扩展

**数据模型（可选、additive）**：

```ts
/** 默认无/空串等价于普通 task；未知值按默认 task 渲染 */
export type CardTypeId = 'task' | 'research' | 'implementation' | 'decision' | (string & {})

export interface Task {
  // ...现有字段
  cardType?: CardTypeId
  /**
   * 插件命名空间扩展数据：extensions[pluginId][field] = JSON 值
   * 限制：总大小 <= 16KB，深度 <= 4，仅 string/number/boolean/null/array/object
   * 核心不解释内容；卸载插件不删除数据，读模型忽略未知命名空间
   */
  extensions?: Record<string, Record<string, JsonValue>>
}
```

**`CardTypeDef` 注册表（内置插件）**：

```ts
export interface CardTypeDef {
  id: CardTypeId
  title: string
  icon?: string
  /** 仅生成默认值/模板，不替代核心字段 */
  defaults?: {
    titlePrefix?: string
    tagTitles?: string[]            // 如 ['💻 Research']
    checklist?: { title: string; required?: boolean }[]
    sections?: { order?: string[]; hidden?: string[] }
  }
  /** 只声明本类型额外字段（实际存于 extensions[pluginId]） */
  fields?: {
    key: string
    label: string
    kind: 'text' | 'longText' | 'number' | 'boolean' | 'enum' | 'date' | 'uri'
    options?: string[]
    required?: boolean          // 仅在对应 cardType 提交/复核提示，不新增核心门禁
  }[]
  /** 建议性校验：只产出 warning，不绕过核心 review 门禁 */
  validate?: (task: Task) => { key: string; message: string }[]
}
```

**核心契约与边界**：

1. **`cardType` 是模板与呈现层，不是新实体**：不改 `Proposal` 聚合关系；不引入父子层级；标签仍然是跨切面分类，`cardType` 不替代标签；未知 `cardType` 必须按普通任务安全打开、编辑、同步。
2. **字段写入走命名空间**：插件不得直接写 `Task.title/status/checklist` 之外的顶层字段；额外字段一律进 `extensions[pluginId]`。`normalizeLibrary` 对 `extensions` 做清洗：只保留纯 JSON、截断超长字符串、丢弃非法值/超限对象，不因坏数据让整库加载失败。随 `board.json` 导入导出、peer sync 合并；卸载插件**保留**数据（可再次安装读回），只有显式清理 API 才删。
3. **类型变更非破坏**：切换 `cardType` 不清空已有 `extensions` / checklist / notes；只换默认布局与提示。`cardType` 的 `required` 字段只在对应模板的创建/提交时给 warning；真正阻止验收的仍然只有现有核心不变量（`checklist.required` 未满足需说明、项目证据门禁等）。
4. **v1 注册方式**：仅代码内置插件注册（`src/lib/cardTypes.ts` 静态表），不做运行时加载、不做字段管理后台。菜单在「创建/详情卡类型」中选择已注册类型；默认 `task` 不显示多余 UI。

**三个首批内置类型（验证边界即可）**：

| cardType | 默认模板 | 说明 |
| --- | --- | --- |
| `research` | 标签 `💻 Research`、标题前缀 `调研：`、建议 checklist「来源已核对」「结论/证据已记录」、布局突出报告文件与结论 | 报告 URI 仍放卡片 notes 中保持可点击 chip；不为了类型重复新增 `reportUri` 核心字段 |
| `implementation` | 建议 required checklist「测试通过」「验收证据已记录」、突出 Work/Review/Resolution 区 | 强化现有证据门禁，不放宽也不另立门禁 |
| `decision` | 建议 checklist「选项与权衡」「结论与决议」「后续任务」 | 复用 `consult_answered` / `ResolutionRecord`，不新增决议实体 |

> Research 卡的 `💻 Research` 预设标签与现有 Research tab 列表继续一致；`cardType` 只是预填默认值，用户仍可改标签。

**明确不做**：Work type 式的多级层级、类型相互转换规则、500 子项治理；admin 字段上下文 / field scheme / screen scheme 管理后台；任意 JSON 嵌套、每张卡独立 schema、插件直接写 `Task` 顶层字段；`cardType` 自带独立的 status/workflow/gate 引擎。

### 8.5 实施顺序与验收

| 顺序 | 内容 | 改动面 | 验收 |
| --- | --- | --- | --- |
| **P1（低风险 UI/读模型）** | 抽取 `resolveCardSections`，默认顺序不变；新增 `acceptance.ts` 派生必填 chips；QuickAdd 渐显最多 3 个 chips + 展开详情 | `TaskDetail.tsx`、新纯模块、`QuickAdd.tsx`、i18n、单测 | 默认视觉/交互回归；无 schema 变更；无 required 项时不显示 chip |
| **P2（schema 增量）** | `Task.cardType?` + `Task.extensions?` 归一化/导入导出/同步；静态 `CardTypeDef` 注册表；`research` / `implementation` 两个内置类型；通用 extension 字段渲染 | `types.ts`、`library.ts`、`projectBoard.ts`、`TaskDetail`、MCP present | 未知 cardType 安全回退；坏/超大 extensions 不破坏加载；board.json 往返不丢；卸载数据保留可读 |
| **P3（按需求）** | 更多 cardType 模板；本机布局偏好；后续插件扩展 | 插件/布局 | 每个新增只靠注册表 + 命名空间，不改核心 `Task` 结构 |

**一句话收口**：Quick Create 解决「进入卡片前的摩擦」，必填 chips 解决「进卡后知道要交什么」，布局与 schema 分离解决「卡片怎么展示而不污染数据」，轻量 `cardType` + 命名空间解决「不同种类卡片如何扩展」。四者合起来就是：**核心保持一张强类型、可携带的聚合卡；内容组织层可以渐进、可配置、可插件化。**

---

## 九、开放问题

| # | 问题 | 影响 | 初步倾向 |
| --- | --- | --- | --- |
| 1 | Tiny-Todo 是否需要「Agent 草稿 / 已发布」独立字段，还是复用 `AgentRun` 状态 + Review 通过语义？ | 决定是否动 `Task`/`AgentRun` schema | 方案倾向：给 `AgentRun` 加可选 `publication`（与 `RunStatus` 正交）并配 `Memo.sourceRunId`，不碰 `Task` 核心字段；实施前可先验证读模型表达是否足够 |
| 2 | `cardType` 与 `Proposal` 关系如何避免打架？ | 调研卡、实现卡、子提案的边界 | cardType 只贡献模板/校验，不成为新聚合实体 |
| 3 | 状态转换事件是否应进 MCP resources / 通知 / Webhook 契约？ | 插件化触发与外部 Agent 自动化 | 先定义核心内部事件语义，再按真实调用者开接口 |
| 4 | Quick Create 的「≤3 必填 + 3 可选」是否适合本地个人任务？ | 捕获体验与字段优先级 | 概念可借，数量可按 Tiny-Todo 实际字段裁剪（如 1–3 个关键项） |
| 5 | Jira 的「在卡片上直接创建 Agent」是否需要？ | 与 Tiny-Todo pi-only、外部 MCP Agent 方向的关系 | 短期不内置 Agent 创建；外部 Agent 由既有配置/插件管理 |

---

## 十、来源清单（均为 Atlassian 官方页面，访问日期 2026-12-20）

1. [Get Started with Jira: A Comprehensive Beginner's Guide](https://www.atlassian.com/software/jira/guides/getting-started/introduction) — 产品定位、work item 上下文、AI/Agent、MCP 提示。
2. [Create a work item and a subtask | Jira Cloud](https://support.atlassian.com/jira-software-cloud/docs/create-a-work-item-and-a-subtask/) — Quick Create（标题/富描述/≤3 必填+3 可选）、Full form、Dock、字段配置、Work type 转换、Split work item、子任务继承与 500 子项提示等。
3. [What are work types? | Jira Cloud administration](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-types/) — 工作类型、父子关系规则、默认层级（Epic/标准/Subtask）、默认 work types。
4. [Collaborate on work items with AI agents | Jira Cloud](https://support.atlassian.com/jira-software-cloud/docs/collaborate-on-work-items-with-ai-agents/) — 四种 Agent 协作入口、上下文、Agents 区域、私有输出、Publish、Draft comment、权限与 credits。
5. [What are work items? | Jira Cloud administration](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issues/) — 搜索摘要：work item 是 Jira 协作核心、可配置字段布局（本次直接抓取超时，仅作术语/定位交叉印证，未单独作为论据）。

> 说明：入门页是市场营销/指南入口，具体交互与字段/类型规则以 Atlassian Support 文档为准；文档更新日期与界面可能随 Jira Cloud 迭代变化。
