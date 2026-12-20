# ONES 全站文档调研：对 Tiny-Todo 的借鉴与扩展

> 来源：[docs.ones.com](https://docs.ones.com/)（ONES Guide User Guide + Developer，全站索引与 Markdown 页面；访问日期 2026-12-20）
> 关联任务：`tiny-todo://projects/tinytodo/tasks/task_8ac2f6eaa95e`（调研：docs.ones.com 全站文档分析与 Tiny-Todo 借鉴扩展）
> 调研报告 URI：`tiny-todo://projects/tinytodo/research/ONES%E5%85%A8%E7%AB%99%E6%96%87%E6%A1%A3%E8%B0%83%E7%A0%94-%E5%AF%B9Tiny-Todo%E7%9A%84%E5%80%9F%E9%89%B4%E4%B8%8E%E6%89%A9%E5%B1%95.md`
> 姊妹报告：[ONES Project 文档调研-对 Tiny-Todo 的启发](./ONES-Project文档调研-对Tiny-Todo的启发.md)、[Tiny-Todo 核心边界与插件机制调研报告](./Tiny-Todo核心边界与插件机制调研报告.md)、[Jira 文档调研](./Jira文档调研-核心边界-Agent交互与卡片组织.md)
> 对照基线：Tiny-Todo 当前仓库（`src/shared/types.ts`、`src/shared/readiness.ts`、`src/shared/assistant.ts`、`src/shared/mcpTools.ts`、`src/shared/uri.ts`、`docs/for-agents.md` 等）与上述既有调研。
>
> **结论先行：** docs.ones.com 不是单一的「ONES Project 使用说明」，而是四层结构：**研发工作对象平台**（Project / Wiki / Test / Program / Resource / Performance）→ **AI 协作层**（Assistant / Skills / MCP）→ **开放平台**（OpenAPI v2 / Events / App + Extensions / SDK / Storage）→ **套件外延**（DevOps / Desk / ONEScript / ONESBI / Integrations / Admin）。ONES 真正成熟、且与 Tiny-Todo 同构的部分，是「**对象—关系—门禁—证据—回写**」这套闭环；对 Tiny-Todo 最有新增价值的借鉴，不是再补一份 ONES Project 的流程配置，而是七个可独立落地、且不破坏「个人本地任务 + Agent 协作」边界的机制：
>
> 1. **来源/影响图 + 缺口视图**：把已有 Task ↔ Memo ↔ Proposal ↔ Stage/Research ↔ Run/Commit 关系做成只读 Relationship Graph，并支持 “Show gaps only”（需求有后续任务、验收有证据、实现有提交、阶段有审计）。
> 2. **Suspect（变更存疑）传播**：上游 Memo/报告/Proposal 目标变化时，把下游已确认的 Task/Proposal 标成「需复核」，对比上次确认版本，人工确认后清除；只做轻量确认，不做字段锁定和多级审批。
> 3. **文档里的 Live / Snapshot 块**：Research/Stage/Memo Markdown 里可嵌入「任务表 / 证据表」块，支持 **快照冻结** 与 **实时查询** 两种模式，带刷新时间、数量与 “仅看缺口”。
> 4. **Assistant 上下文盒与页面建议技能**：把当前视图筛选、选中对象、Research/Stage 文档变成可移除的 context chips，并用现有 `route_skills` 给当前页面/选中项推荐动作。
> 5. **Skills 生命周期**：在现有 SKILL-ROUTE 目录与 `route_skills` 之上补 `enabled / disabled`、`auto-trigger`（只推荐、不自动定时执行）、手动 `/` 调用、项目级自建与数量/长度限制；MCP 仍以只读检索为主。
> 6. **机读「可执行动作 + 缺失条件」**：在 `get_task` / `get_proposal` 与 UI 共享派生结果（`allowed / unmet / met / requiresReason`），外部 Agent 先读再写，不再猜状态与门禁（延续既有 ONES Project 报告 P0，本报告补上完整契约与 dry-run 建议）。
> 7. **事件/扩展护栏**：若未来做触发器或项目脚本，直接采用 ONES 的工程经验——事件 `eventID` 幂等、至少一次投递、循环检测与深度上限、运行结果分类（含 `loop aborted`）、validate → dry-run → publish、日志分离；不照搬企业 App 商店/OAuth/RBAC。

---

## 1. 调研方法与全站地图

### 1.1 取证方式（可复核）

- 先用官方 `https://docs.ones.com/llms.txt` 找到全站机器可读入口：User Guide 拆成 5 份 `llms-guide-*.txt`（316 页），Developer 拆成 5 份 `llms-developer-*.txt`（337 页），另有 Release Notes（51 页）、Changelog（24 页）、Support、Migration、多语言（en / zh-Hans / ja）与 On-Premises 版本文档入口。
- 再按索引中的 URL 抓取 **653 个唯一 Markdown 页面**（`*.md`，约 4.1 MB；User Guide 316 + Developer 337），保存到本地做主题抽读；事实、数字与原文表述均来自这些官方页面（见文末来源清单）。
- 观察口径：只做文档层面的产品机制解读，**没有登录 ONES 产品实际验证**；套餐/版本差异、页面是否在 Cloud 与 On-Premises 同时可用，以文档标注为准，报告不作承诺。文档索引中极少数页面抓取为空（如 `ones-project/space-project-linking`），不据此下结论。
- 2026-12-20 的 Release Notes 只抽读了与 AI/Agent/开放平台/基线相关的版本（6.42.0、6.20.1、6.93.2、7.19.0、7.23.0、7.30.0、7.32.0、7.44.0、7.79.0、7.80.0），未逐条覆盖全部历史版本。

### 1.2 全站页面分布

按 653 个索引 URL 的一级路径统计（页面数）：

| 一级域 | 页面数 | 主要内容 | 与 Tiny-Todo 的相关度 |
| --- | ---: | --- | --- |
| `developer` | 337 | OpenAPI v2（180 个 API 页）、认证/Scope、Events（77 页含事件 schema）、Extensions（工作流/表单/审批/工时/Wiki 宏/设置页）、Hosted/External App、存储、SDK/CLI | **高**：协议、事件、扩展、身份边界 |
| `ones-project` | 114 | Issue 类型/字段/布局、工作流、审批、层级、关联与关系图、Suspect、基线、自动化、组件（Scrum/瀑布/报表/过滤/追踪矩阵/概览）、测试/项目群/资源/绩效/工时 | **高**：门禁、关系、基线、自动化 |
| `ones-wiki` | 55 | 空间/页面树、模板、草稿/发布、版本历史与比较、页面审批、归档/回收站、发布公开、Wiki 编辑器与表格、插入 Issue/快照/状态、统计 | **中—高**：知识沉淀与文档块 |
| `admin` | 46 | 组织/成员/部门/用户组、权限、审计日志、水印、安全策略、SSO/AD/LDAP/SAML | 低（除审计/最小权限思想） |
| `ones-assistant-new` | 25 | 页面/路由/权限感知、上下文范围、工具编排、结果与确认、Skills、模型配置、用量与权限、FAQ | **高**：个人 Agent 交互与技能 |
| `licensing` | 13 | 套餐、价格、试用、部署、Assistant 授权 | 不借 |
| `account-settings` | 10 | 账号、MFA、语言时区、第三方账号 | 不借 |
| `ones-devops` | 9 | GitHub/GitLab/Bitbucket/SVN、Jenkins 流水线与 Issue 关联、Webhook、指标 | **中**：提交↔任务关联 |
| `onesbi` | 7 | 分析工作区、账号、数据版本、维度/度量、报表、图表、权限 | 低—中（报表/版本概念） |
| `subscriptions-and-authorization` | 7 | 订阅与授权 | 不借 |
| `ones-desk` | 5+1 | 表单、工单门户、交互、外部状态别名、升级案例 | 低（表单/组合式扩展思路） |
| `onescript` | 5+1 | 脚本工作区、事件驱动、Trigger Bindings、Timer Rules、REST Endpoints、变量/密钥、Scripted Fields、事件/执行日志、AI 辅助编写 | **中**：脚本化自动化的安全形态 |
| `ones-mcp` | 3+1 | MCP 概览、60+ 工具清单、9 类 OAuth scopes、授权客户端管理、6 个用例、IDE 配置、FAQ | **高**：Agent 读写契约 |
| `get-started` / `integrations` / `tags` / `index` 等 | 其余 | 入门、Slack/Teams/Zapier、标签等 | 低 |

### 1.3 文档本身就是「Agent 可读产品」

ONES 文档站给 Agent 提供了完整入口：

- `llms.txt`：按语言、版本、区域给出核心入口、页面数量与 token 估算，明确 “Fetch only the relevant Markdown pages”。
- 每个页面都有 `.md` 直出（例如 `https://docs.ones.com/ones-mcp/mcp-service-overview.md`）；`llms-guide.txt` / `llms-developer.txt` 再分片索引，每页带 ~tokens 估算。
- 中/英/日三语言与 On-Premises 多版本（7.89 / 7.83 / 7.81 / 7.33）各自有 `llms.txt`。

**对 Tiny-Todo 的直接启发（低成本）**：Tiny-Todo 已有 `site/` 教程/类型文档、`docs/`、`Research/`、`Stage/` 与 MCP `resources/read`。可以补一个项目级 `llms.txt`（或 `docs/llms.txt`）索引：核心概念、`docs/for-agents.md`、`docs/routes.md`、MCP 工具/资源列表、Stage/Research URI 规则、常见 Agent 工作流（调研→落地→验收→Stage 回写），并让站点/仓库提供稳定的 Markdown 直链。这样外部 Agent 会像读 ONES 文档一样“先读索引、按需取页”，减少把整份 README/Stage 塞进上下文。

---

## 2. 全站产品与文档解读

### 2.1 四层架构（从文档结构读出的产品模型）

| 层次 | 载体 | 文档中的核心机制 | 对 Tiny-Todo 的定位意义 |
| --- | --- | --- | --- |
| **工作对象平台** | ONES Project、ONES Wiki、Test Management、Program/Resource Management、Performance Management | Issue（工作项）是基本单元；项目用模板/组件组织；Wiki 用空间/页面沉淀知识；测试、项目群、资源、报表是围绕工作项的外延 | Tiny-Todo 的稳定核心仍是 **Task 卡 + Proposal 聚合 + 工作流门禁 + 数据可携带 + URI 寻址**；其他能力应是面板/视图/技能，不是新核心实体 |
| **AI 协作层** | ONES Assistant、Skills、ONES MCP | 当前页面/路由/筛选感知；上下文盒；工具调用与确认；结果落回原生对象；技能可手动/自动触发；MCP 先读 schema 和可执行流转再写 | Tiny-Todo 的全局 Assistant、Skills 目录、MCP 63 工具、`tiny-todo://` 资源与回写协议已经同向；补“上下文契约、技能生命周期、先读后写”即可 |
| **开放平台** | OpenAPI v2、Events、Apps（Hosted/External）、Extensions、Web SDK/Node SDK、Hosted App Storage | 应用清单与生命周期回调；OAuth/JWT/Personal API Key/App 身份委托；Scope ∩ 业务权限；事件至少一次投递与重试；工作流/表单/审批/Wiki 宏等扩展点 | 个人本地工具不照搬云端 OAuth/App 商店；可借“清单驱动能力登记”“扩展点分类”“事件幂等与签名思路” |
| **套件外延** | DevOps、Desk、ONEScript、ONESBI、Integrations、Admin/Licensing | 代码仓库/Jenkins 与 Issue 关联；工单表单门户；脚本化自动化；分析工作区；Slack/Teams/Zapier；组织权限/审计/合规/计费 | 只取与个人工作流强相关的小能力：提交↔任务联动、组合式自动化/脚本、轻量报表块；其余明确不借 |

### 2.2 ONES Project：除了既有报告已覆盖的部分，还值得注意什么

既有《ONES Project 文档调研》已详细解读了 Issue 类型/字段/布局、工作流五段规则（触发器 → 显示条件 → 流转表单 → 明细校验 → 后置函数）、审批、层级、模板/组件、自动化、MCP。本报告补充该报告未展开、但对 Tiny-Todo 特别有启发的几组机制：

1. **关系是一等公民，且可配置语义**
   - `Issue link type` 不只是“关联”，而是定义两侧允许的 Issue 类型、单/双向字段、单值/多值、字段名（如需求侧叫 “Split Tasks”，任务侧叫 “Source Requirement”），并生成 `Linked issue` 字段；相关权限需两侧都有 “Update linked issue”。
   - `Relationship graph`（v7.2.0）从任一 Issue 出发，把 **Hierarchy + Link + 关联 Wiki 页面** 画成一张图；支持筛选范围、高亮关键路径、把任意节点设为新起点，并可在详情页控件里全屏打开。
   - `Traceability Matrix` 可配置最多 **10 层**追踪级别，从需求→设计→任务/测试/Bug→代码分支/MR/Commit；支持 “Show gaps only”、覆盖率 widget、导出；权限不足的下游对象不会被误算成 gap。
   - `Issue suspect analysis`（v7.7.0）按“关系方向 + 触发字段”配置：上游特定字段或关联 Wiki 页变化后，下游 Issue 被系统算出 `Suspect=Yes`，上游侧显示 `Has suspect links=Yes`；打开可对比「上次确认版本 vs 最新版本」，确认后清除，可批量清除，也可同步变更字段。`Suspect` / `Has suspect links` 是系统计算字段，可用于列表过滤、排序、分组与通知。
2. **版本与基线**
   - `Issue version history` 把字段变更编成自动版本号，可命名关键版本（如 review approved）、查看版本详情、任意两版对比、恢复历史版本。
   - `Issue Baseline Management` 在某一时间点冻结一组 Issue（由过滤器确定范围），基线内 Issue 只读；连 `Linked issue` / `Hierarchy` / `Linked Wiki page` 也记录当时版本；支持基线间对比、按层级对比标题/描述、导出 DOCX/CSV/XLSX。
3. **工作流与自动化的细节**
   - 工作流转换规则按执行顺序：触发器（代码事件：commit/建分支/建 MR）→ 显示条件（AND/OR 最多 5 层、每转换最多 20 条）→ 流转表单 → 明细校验（失败时 **Unmet rules 在前、Met rules 折叠**，保留已填值）→ 后置函数（异步，最多 20 条，单项失败重试/记录但不回滚状态）。
   - 状态联动有**幂等与深度保护**：同一 Issue 同一转换在联动链中最多执行一次，最大深度 10 层，超限自动停止并记录日志。
   - Automation 规则：触发事件（创建、状态转换、改负责人、指定字段更新、关联 Issue）→ 触发条件（同过滤器）→ 线性动作 / 条件分支 / 条件判断 / Link Data Object 分支（对关联 Issue、父/子 Issue 逐个执行）；支持更新字段、直接创建/创建关联/创建子 Issue、动态引用触发 Issue 字段值；**自动化动作可直接跳到任意状态，会绕过工作流中间态且不执行该转换的后置函数**；A 触发 B、B 又触发 A 时检测循环，两条规则各只执行一次；运行历史状态分 成功 / 失败 / 部分失败 / 检测到循环并中止 / 进行中，可展开完整执行日志。
   - 边界与限制文档写得很实在：Link Data Object 分支对多关联 Issue 只处理前 **100** 个；Issue 列表显示上限默认 **1000**、最大 **10000**（超过 5000 提示性能影响）。
4. **表单/布局是「数据采集契约」**
   - Detail / New / Transition 三类页面分离配置；New 页支持默认值（固定/条件/继承父 Issue）、必填/条件必填、显示条件、占位文本；详情页支持 Tab/Group/控件级可见范围与显示条件、值同步；全局布局与项目局部布局切换；列表 Tagged Fields 最多显示 5 个高亮字段（除 Title/Description/Status 外）。
   - 这对 Tiny-Todo 的意义：不是做字段管理后台，而是确认 **QuickAdd / 详情面板 / 验收表单应该共用同一套字段可见性与必填规则**（既有 Jira 调研 §八已有详细方案，本报告不重复）。
5. **字段类型里的「只读派生」思路**
   - 计算类字段（Frequency、Time spent、Interval time、Appearance time、Formula）与系统计算字段（Progress、Suspect 等）不生成版本，不可手改；公式字段支持 `onesCount` / `sum` / `map` / `filter` / `.field` 与最多 3 层嵌套，且结果类型创建后固定。
   - Tiny-Todo 的 `readiness`、`deltaReview`、`rubric` 已经是纯函数读模型思路，与 ONES 把派生指标做成只读字段一致；可继续坚持「派生结果不入库/少入库，不参与手改」。

### 2.3 ONES Wiki：文档生命周期与「文档块」

ONES Wiki 的文档不是“另一个 Markdown 文件目录”，而是有完整生命周期与互操作协议：

- **空间 / 页面树**：空间分类/排序/复制（复制页树、可查看页面与附件）、固定入口；页面支持草稿（自动保存）与发布；模板分**全局模板**与**空间模板**；页面树可拖拽调整；回收站可恢复；**归档页面**默认不出现在页树与搜索，需勾选 “Include archived pages”，归档后多数写操作受限但历史/下载/删除仍可用。
- **版本与审批**：每次发布进入版本历史，可与上一版/最新/指定版本对比并回滚；Page approval（v7.1.0）支持多审批规则、审批表单、审批流（审批/抄送节点，指定人/用户组/主管/部门负责人/提交人自选/空间管理员/关联项目成员或角色等审批人）、多人 All/Any、撤回、批量和变更审批；审批中页面锁定、修改需走变更审批。**Tiny-Todo 不借审批流引擎**，但可借「草稿/发布/版本/归档/模板」这套文档生命周期。
- **文档里插入真实工作对象**：
  - 插入单个 Issue：标题样式（标题+状态）或卡片样式（标题、项目、类型、负责人、状态等）；粘贴 Issue URL 自动转换；无 Issue 权限的人仍能看到页面上的 Issue 内容，但不能打开详情。
  - 插入 **Issue Table**：两种模式——**Snapshot 快照**（最多 200 个 Issue，页面所有人可见、不受 Issue 查看权限影响，可手动 Refresh 更新时间与字段，导出 PDF/Word 时保持表格）与 **Auto-updating 自动更新**（按过滤条件实时取数、遵循当前查看权限；导出 PDF/Word 时变成超链接，点击回到过滤视图）。
  - 插入 **Status** 标签：按颜色+文本在待办列表/表格中展示进度与优先级；可插入页面/空间链接、页面列表、目录、附件、代码块、UML/流程图、思维导图、电子表格（公式、数据校验、条件格式、图表、筛选等）。
  - `Wiki + Project`：空间可挂到项目的 Directory 组件；Issue 可关联 Wiki 页面；Wiki 页可嵌入 Issue 或 Issue 快照；Wiki 页变更还能触发 Suspect（7.19.0 起 Automation 条件/动作也支持关联 Wiki 页）。
- **发布与统计**：受控空间可发布单页/子页/整空间为公开链接（不显示插入的 Issue、Wiki 页、@成员等内部内容）；Wiki analytics 统计阅读/编辑等。

**对 Tiny-Todo 的启发**：Tiny-Todo 已有 `Research/*.md`、`Stage/*.md`、README/AGENTS 概览、Memo 双栏 Markdown 编辑、URI 与 MCP resource。最值得借的是 **Live/Snapshot 任务块**（§4.3）与 **文档生命周期最小集**（模板、命名版本、归档），而不是再做一套 Wiki 编辑器或页面审批。

### 2.4 ONES Assistant 与 Skills

- **环境感知**：自动识别当前模块/页面（项目概览、Wiki 页、Sprint 视图等）与用户权限，动态调整可用工具、数据范围与首页建议技能；多轮对话保留上下文。
- **上下文盒（Context Scope Insertion）**：编辑器 `+` 插入四类上下文——Issues、Pages、Spaces、Filters（当前视图已保存的过滤器）；可同时插多个，插入后渲染为 `[xxx]` 文本保持可读；支持一键上下文边界；也支持自动识别当前 Issue/项目/筛选。底层是分层 scope 架构：`project` / `wiki` / `testcase` / `account`，每个 scope 决定可调用工具与数据范围。
- **执行反馈与结果**：显示 “Thought completed (n sec)” 可展开推理、每次工具调用卡片可展开 JSON、生成状态、结构化富文本结果（基础字段 + 时间线 + 阶段总结 + 建议下一步）、建议追问；底部支持复制/重试/点赞点踩、上下文容量指示。
- **写入与落地**：创建/修改数据前展示结果供确认；强调 **Natively Stored Results**——AI 产出保存为原生 ONES 对象（Issue 留在 Project，报告保存为 Wiki 页），不是系统外可丢弃文本；7.32.0 还明确“当用户询问如何执行某动作时，Assistant 会先询问是否允许调用工具去执行”。
- **内置技能（Skills）**：个人在团队账号下的技能，侧栏管理；支持通过对话创建/编辑/删除；状态分 **Enabled / Disabled** 与 **Auto-trigger On/Off** 两条独立开关：Enabled+Off = 仅 `/` 手动可选；Enabled+On = `/` 可选且助手按相关性自动选择；Disabled = 不出现在 `/` 且助手不可读取/更新；自动触发只表示“可被选择”，**不会定时执行任务**；名称唯一（同团队）、限制 128 / 1,000 / 20,000 字符；删除前确认且**无回收站**；Skills 仅对个人，不通过 ONES MCP 暴露管理工具。
- **模型与治理**：文本生成模型（必需）+ 数据索引/embedding 模型（必需，Wiki 语义检索）+ 语音识别/重排/网页搜索（可选）；支持公有云与 OpenAI 兼容私有部署；自动检测结构化输出能力，不支持时批量创建 Issue、ONESQL 生成等高级能力不可用；索引范围/相似 Issue 搜索可配项目白名单与排除项目；用量统计只展示 AI 请求量等；Assistant Admin 可授权配置权限；Web 搜索默认关闭；检索采用语义 + 关键词 + 重排的混合策略；上下文容量满了建议新开会话（旧会话保留）。

**对 Tiny-Todo 的启发**：Tiny-Todo 的全局 Assistant 已有上下文包络（`AssistantContext`：view、selection、refs、project、permissions，refs 支持 task/proposal/memo/project）、动作白名单与确认卡、handoff、保存 memo。缺口是：上下文还偏“自动带上”，缺少**用户可插拔的 context chips（尤其筛选/日期/Tag/阶段/Research 文档）**与**按当前页面/选中对象动态推荐的技能**；技能层有目录/路由/项目挂载，但缺少**启用/禁用、手动与自动触发语义、用户自建与限额**。这些都能在现有结构上增量实现（§4.4、§4.5）。

### 2.5 ONES MCP

- **协议与形态**：ONEs 以 MCP 标准发布 **60+ 工具**，覆盖 Project、Wiki、TestCase、账号与通知；同一客户端可同时连 ONES 与 GitLab 等代码 MCP，形成「需求/Bug → 代码 → 回写」闭环。
- **授权**：首次连接走浏览器 OAuth，身份绑定个人账号（只能访问个人有权限的数据）；授权页把 scope 分 **9 类**（读 Project 6 项、读 Wiki 2 项、读账号 1 项、创建 Project 4 项、创建 Wiki 1 项、更新 Project 4 项、读 TestCase 2 项、创建 TestCase 2 项、更新 TestCase 2 项），可按类别或单个 scope 勾选/取消；可在 `Personal Profile > Settings > Authorized MCP Clients` 查看客户端名/组织/授权时间/最后活跃、修改 scope、撤销授权（撤销立即生效）；权限不足时 FAQ 明确要同时检查 **MCP 授权 scope** 与 **ONES 平台业务权限**。
- **工具设计**（与 Tiny-Todo 的高度对照）：
  - 读 schema 再写：`search_for_issue_types`、`get_issue_fields` → `create_new_issue`；
  - 读合法动作再流转：`get_issue_executable_workflows` → `execute_issue_workflow`；
  - 读模式再记工时：`get_manhour_mode` → 对应 mode 的工时工具；
  - 查询语言帮助：`get_onesql_grammar_help`、`query_issues_by_onesql`；可读键 `get_issue_human_readable_keys`；代码关联 `get_issue_code_info`；
  - Wiki：`get_page_changes`（修订历史）、`get_page_attachment_text`（附件抽取文本）、`search_for_references_in_wiki`、`get_favorite_or_watch_pages`；
  - 账号：`who_am_i`、`get_user_notices`；通用：`search_external_web`、`download_attachment`（读到模型，不下载到本地）。
- **六个官方用例**：Sprint/Backlog 状态摘要；按 schema 正确创建需求/Bug；记录工时并推进合法流转；从需求生成结构化测试用例写入真实测试库；把摘要/规格/发布说明发布为 Wiki 页；一个客户端同时连 Git 仓库 MCP 完成缺陷修复→回写。
- **IDE 接入**：Cursor/Trae 配置 `.cursor/mcp.json` 等，Codex 用 `npx -y mcp-remote <url>`；FAQ 详细覆盖连接失败、工具为空（scope 不足）、权限不足、重新授权、撤销、多设备多条授权记录。

**对 Tiny-Todo 的启发**：Tiny-Todo 当前 `/health` 显示 63 工具、11 个 family，`src/shared/mcpTools.ts` 已有 family/tool 开关、描述重写、标准 MCP annotations（`readOnlyHint`/`destructiveHint`/`idempotentHint`/`openWorldHint`）与常驻只读 `capabilities`；这已经比很多产品成熟。对照 ONES，新增可借的是：① **可执行动作/缺失条件的机读返回**（不是只返回字段）；② **对调用方的 scope 可见性与最小权限**（当前是单一 bearer token + 机器级工具策略，可考虑本地 per-client/scoped token）；③ **用例驱动的 Agent 文档**（每个高频工作流列出工具序列，如“调研→follow-up→提案→证据→Stage 回写”）；④ 写操作/破坏性操作可考虑 `dryRun`/预览。不要扩到 60+ 工具，也不要抄 OAuth 云端账号。

### 2.6 开放平台（Developer，337 页）

ONES 开放平台由五块能力构成，文档量全站最大：

1. **OpenAPI v2（180 个 API 页面）**：项目/Issue/评论/附件/工时/测试/空间/页面/用户组/部门/App 授权等；统一 401（token 无效/过期/签名错/撤销）、403（scope 或业务权限不足）、5xx（服务端重试）。
2. **认证与授权**：
   - 个人凭证：OAuth 授权码流程，`client_id` / `client_secret`，用户同意后换 `access_token` + `refresh_token`，支持 refresh（旧 token 失效）、introspect、revoke；个人 API Key（最长 100 个，创建时只显示一次，代表个人身份）。
   - 组织凭证：代表组织身份，创建即得 `access_token`（当前不过期，只显示一次）。
   - App 身份委托：Hosted App 可在 `opkx.json` 声明 `app.oauth`（`scope`、`type: ["user","app"]`、`redirect_url`）；通过 **JWT Assertion**（HS256，`iss`/`sub`=installation_id，`aud=oauth`，`iat`/`exp`/`jti`，可选 `uid` 代表用户）或授权码流程换 token，无 refresh token。
   - **Scope ∩ Permission**：scope 是 token 能力上限，业务权限是调用者能访问的资源；实际能力取交集；改 scope 后旧 token 通常不自动生效，需要重新授权/签发。
3. **Events（Webhook）**：应用在 manifest 声明 `events.url` 与 `types`；事件 HTTP POST 带 `Authorization`（JWT）、`X-Ones-Event-Id`、`X-Ones-Event-Type`；body 含 `eventID`、`eventType`、`timestamp`、`subscriberID`、`eventData`；接收方必须**立即返回 200/204**，重业务异步处理；投递为 **at-least-once**，失败/非 200/204/超时会重试（5 分钟内多次，最密尽快），持续失败后发 `ones:events:health` 健康事件探测，24 小时仍异常则停止业务事件投递。事件类型覆盖 Issue 创建/更新/删除/状态变更、评论、审批、里程碑、项目字段/角色/成员、Sprint、测试执行、Wiki 页面（action: create/update/delete/purge/restore/revert/move/archive/unarchive 等）、用户组。
4. **Extensions（扩展点）**：
   - 工作流扩展：`workflowDisplayCondition`（基于已保存值，ONES 本地求值表达式，不调后端）、`workflowDetailValidation`（提交前只读校验，可 block）、`workflowPostFunction`（提交后执行，失败不回滚状态）；
   - 表单自定义控件（`formControlExtension`，支持 detail/create/transition 表单，slot 内容与设置页，`onChange`/`onSubmit`/`onValidate` 等）；
   - 审批流程处理器（`approvalProcessHandler`，只能接管 approve/reject，ONES 仍拥有审批意见/状态/节点推进，应用拥有签名/外部事务 ID/附件等，禁止绕过宿主直接调内部审批接口）；
   - 工时校验器（`manhourValidator` 拦截提交前校验）、Wiki 宏、App 设置页（iframe 内最多 1 个 provider，返回最多 10 个 tab）。
5. **App 生命周期、托管与存储**：
   - Hosted App 清单 `opkx.json`（`app.id`、`name`、`version`、`auth: jwt`、`lifecycle_callback`、`oauth`、`events`、`extensions`、`ones.storage`、`runtime` 资源/健康检查）或 Externally Hosted 的 `manifest.json`/`base_url`；`ones create/build`、`.opkx` 包上传 App Center。
   - 生命周期：Install → Enable → Disable → Uninstall；`install` 回调（返回 200 才完成安装；10 秒超时；可重试 1 次；仅 429/5xx/超时重试，4xx 永久失败）下发 `installation_id`、`org_id`、`ones_base_url`、`shared_secret`（base64 32 字节，用于 JWT 验签）；enable/disable/uninstall 回调失败不影响平台状态，指数退避 3s→9s→27s→60s 封顶，总重试 300s；回调用 `X-Ones-Trace-Id`、`Authorization: Bearer <JWT HS256>`（claims: iat/exp/aud/sub/iss/uid/rsh；回调最长 300s，其余 1 天）；文档明确要求处理重复/乱序（时间戳过滤或幂等）。
   - Hosted App Storage：Entity Storage（最多 64 实体、每实体 32 属性，类型 boolean/integer/float/string/text，索引 range + partition + unique，string 必须给 length，text 不能索引，text 最大 32KB）+ Object Storage（预签名 URL 1 小时，建议文件 ≤1GB）。
   - Web SDK（`ONES.getLocale/getTeamInfo/getUserInfo/fetchOpenAPI/fetchApp/UI.toast/clipboard/modal`、`getExtensionContext/getExtensionConfig` 等）与 Node SDK（OAuth/storage/events 类型）。
6. **Webhook/Extension 的边界设计**值得学：扩展只接管明确的能力点，宿主保留状态机/审批流/权限/审计；App 不直接调内部接口，只能通过宿主提供的 `onSubmit` 等回调继续流程；扩展配置存宿主（带版本），敏感数据/签名/外部 ID 存 App 后端，禁止 localStorage 作权威存储。

**对 Tiny-Todo 的启发**：Tiny-Todo 是单机、本地、无多租户，不需要 App 商店/iframe/JWT/OAuth/对象存储。但这套文档给了三样可迁移的工程资产：① **清单驱动（manifest）**——把内置模块/项目 Tab/MCP family/技能/事件声明成单一注册表，替代多处静态列表（§4.9）；② **事件与生命周期护栏**（eventID 幂等、至少一次、乱序、健康探测、重试上限、run 状态分类）；③ **扩展只接管局部、宿主保留核心状态机**的边界原则——与既有核心边界报告“核心保留不变量，插件只挂载不拆分”完全一致。

### 2.7 DevOps、Desk、ONEScript、ONESBI

#### DevOps / Code Integration

- 支持 GitHub、公有/私有 GitLab、私有 Bitbucket、SVN；通过 OAuth 绑定仓库并自动配置 Webhook（可手动重置）；在 commit message / MR 标题或描述里写 `#ID`（多个以空格分隔）即可关联 Issue，可从 Issue 详情直接创建/关联分支、Commit、MR；Sprint 概览统计提交次数、趋势、影响行数，并展示 Code 组件与 Pipeline 组件；Jenkins Pipeline 可绑定项目与 Sprint，展示状态/步骤/日志。文档还说明工作流触发器支持代码事件（commit / 建分支 / 建 MR）自动转换 Issue 状态。
- **与 Tiny-Todo 现状对照**：Tiny-Todo 的 Task 已有 `commit`（短 sha 可前缀匹配）、`branch`、`worktree`、`stageUri`、`machine`、`model`，Git 标签页按 sha 前缀列出对应 to-do，Run manifest 还自动记录 git 起止 sha、分支、dirty 标志、diff 统计、测试证据。也就是说 Tiny-Todo 在“本地提交→卡片证据”比 ONES 文档里的 #ID 手工关联更细。可借的不是再做一个 DevOps 套件，而是：**把 Git 节点加入来源图**、**提交消息/分支名里的任务链接作为候选建议**（不自动改状态）、**提交/分支/MR 作为验收包中的实现证据**（§4.1、§4.10）。

#### ONES Desk

- 企业服务/工单管理：在项目里定义一个来源 Issue 类型，用 Form 组件配置表单字段、外部可见的状态别名、访问方式（登录/免登录/两者）；Ticket 门户收集工单并在项目里自动创建 Issue；`Ticket details` 与 `Interactions` tab 分离内部 Activity 与客户对话；工单升级（escalation）文档明确 **不内置**，而是用自定义工作流状态 + 自定义 Frequency 字段统计升级次数 + 后置函数更新 SLA 字段 + 过滤器视图 + Dashboard 数字 widget 组合实现。
- **启发**：① 表单字段必须与底层 Issue 类型一致，必填且无默认值的字段必须出现在表单，否则表单无法启用——与“QuickAdd 表单从字段契约派生”的思路一致；② “不内置升级流程，用已有原语组合”验证了 Tiny-Todo 用 skill/proposal/trigger 组合而不是不断增加硬编码功能；③ “外部交互与内部 Activity 分离”可借到未来对外分享/收集反馈的场景（当前不需要工单门户）。

#### ONEScript（脚本化自动化）

- 定位：补足无代码 Automation 的“代码层”，面向管理员/高级用户/开发者，文档把它类比 Jira ScriptRunner/JMWE/Power Scripts；目前 On-Premises 早期预览，SaaS 即将推出。
- 模型：脚本是事件驱动的（字段变化、工作流动作、定时、手动）；写 JS/TS，可用**语义语法**（按显示名访问字段，如 `issue.field("Requirement Type").is("Roadmap Requirement")`、`.changedTo()`、`.contains()`）或底层对象；每个脚本有独立沙箱；先在 Script 编辑器 **Validate**、**Dry Run**（不产生任何修改，返回将执行的效果），再 **Publish**；发布后绑定到 **Automation** 的 Trigger Bindings / Timer Rules、**REST Endpoints**（带认证的入站 HTTP 端点）或 **Resources → Scripted Fields**（原生 Float/Selection 字段）；Resources 管理 Variables（可复用值与密钥）；另有 **Event Log**（事件投递、规则匹配、关联）与 **Execute Log**（每次执行、语义日志、原始数据）；安装包还附带 AI skill (`Skill.md`) 让助手辅助编写脚本。
- **启发**：这几乎就是“给 Tiny-Todo 未来做事件/自动化”的参考实现形态：**不做可视化规则编辑器，改做项目内脚本/技能 + validate + dry-run + 发布 + 日志**；密钥放变量而不进脚本正文；脚本通过稳定语义 API 操作，不直接写数据库。可列为 P2 以后，先做事件信封与单个内置触发器（§4.8）。

#### ONESBI（Beta）

- 独立分析工作区（ClickHouse/MySQL 部署）、账号隔离、权限（View/Analyze/Admin）、源数据导入与**数据版本**（每次成功导入发布一个版本，报表基于单一已发布版本，Data Health 显示版本时间、发布时刻、源快照间隔、覆盖情况）；维度/成员、度量（内置/单报表/共享/公式）、度量的日期基准（创建/解决/关闭/截止/状态进出/工时/事件/期末快照等）、Page Filters（AND 组合，始终与数据权限取交集）；报表（行/列/过滤器/度量、值选择、排序、空值、总计按当前过滤与权限范围的事实计算而非可见单元格相加、公式模板、文件夹/权限/收藏/最近）、图表（表/柱/线/组合/饼/散点/时间线/仪表/矩阵热力/层级，堆叠/百分比/数据标签等）；10 类图表与风险矩阵。
- **启发**：Tiny-Todo 不做 BI；可借两个小概念：① **数据版本/一致性快照**——Research 里的 live/snapshot 块要显示“基于何时数据、上次刷新时间、来源范围”；② **总计/覆盖率从底层事实计算**——Project Overview 或 Research 统计卡片不要对可见行简单相加（Tiny-Todo 目前是本地全量库，天然一致，但 live 块若带筛选仍需注明范围与快照时间）。

### 2.8 Admin / 安全 / 集成 / 发布节奏

- 管理端覆盖组织/部门/用户组/成员、对象层级权限、审计日志（7.44.0 起记录审批发起/处理/转交以及基线创建/编辑/导出/对比）、水印、2FA、密码策略、会话设置、SSO/AD/LDAP/SAML/API 同步、隐私设置等；计费/许可/部署/多语言。对 Tiny-Todo 明确不借，唯一可借的是**审计事件覆盖**：Tiny-Todo 已有 `recordAudit`/运行日志/MCP 调用日志，未来若加基线/确认清除 suspect，应落入既有审计/运行记录而不是新造一套后台。
- Integrations：Slack/Teams 通知与 Zapier（Cloud）。Tiny-Todo 是本地桌面应用，不需要。
- **发布节奏读出的方向**（Release Notes 抽样）：
  - 2025-08 6.42.0：首次上线 MCP Server（32 工具，需 Assistant 授权）；
  - 2025-11 6.93.2：Issue Layout、字段类型（级联/富文本/公式/标签）、层级、ONESQL；
  - 2026-07 7.19.0：基线可过滤/分组/排序/对比文档视图，Automation 支持关联 Issue/层级/关联 Wiki/附件字段，Assistant 文档问答带引用；
  - 2026-08 7.23.0：Skills 创建/查看/管理/暂停，显式或语义调用，附件读取，MCP 可读图片/附件；
  - 2026-09 7.30.0：Wiki 页面基线；
  - 2026-09 7.32.0：询问“怎么做”时 Assistant 先问是否允许调用工具执行；
  - 2026-10 7.44.0：审计日志覆盖审批/基线操作，追溯矩阵配置增强；
  - 2026-10 7.79.0：标准 MCP 服务域名、审批事件订阅扩展、Assistant 用量导出；
  - 2026-11 7.80.0：追溯矩阵复用视图列配置。
  - 趋势很明确：**AI/Agent 权限与可追溯性 + 基线/追溯矩阵 + 模块化扩展**，而不仅是更多字段。

---

## 3. Tiny-Todo 现状对照（基线）

> 以下依据 2026-12-20 当前仓库代码/文档，不把建议当成已有功能。

| 能力 | Tiny-Todo 现状（代码锚点） | ONES 对照 | 差距/可借点 |
| --- | --- | --- | --- |
| 工作对象 | `Task` 聚合 notes/checklist/reviewAt/reviewNote/commit/branch/worktree/stageUri/proposalId/sourceTaskId/sourceMemoId 等；`Proposal` 一层父子 | Issue + 多级层级 + Link Type | 不扩层级；可借「关系语义」（不同关系有方向、触发字段） |
| 工作流门禁 | `stage`/`status`/`reviewAt`/`reviewNote` + `gradeTask`/`rubric`；待验收在 Doing、退回必填原因 | 可配置工作流 5 段规则、显示条件、Unmet/Met 反馈、审批 | 不做工作流编辑器；补**可执行动作 + unmet/met** 机读契约 |
| 决策/证据 | `readiness.ts`（TaskReadinessPack / ProposalReadinessPack）、`deltaReview.ts`（基线后变化）、`ResolutionRecord.snapshot`、Plan Ledger、锚定评审评论、Consults | Issue 审批、Issue Baseline、Issue 版本历史、关系图 | Tiny-Todo 已有 delta-first 与决议留痕；缺**显式命名基线/跨对象来源图/变更存疑传播** |
| 知识与文档 | `Research/*.md`、`Stage/*.md`、README/AGENTS 概览、Memo 双栏 Markdown、`tiny-todo://` URI、MCP `resources/read`、Snapshot 图库 | Wiki 空间/页面树、模板、草稿/发布、版本比较/回滚、归档、页面审批、Issue 快照/自动更新表 | 不造 Wiki；可借**Live/Snapshot 任务块、模板、命名版本、归档** |
| 研究/落地链 | `💻 Research` 标签分组、finding memo、follow-up 草稿（`sourceTaskId`/`sourceMemoId`）、Research 文件列表与导出 | Issue ↔ Wiki 互链、插入 Issue 快照、Wiki 页面审批、基线 | 已有链的基础对象；缺**来源图可视化、缺口检查、上游变更提醒** |
| Assistant | 全局 Assistant：`AssistantContext`（view/selection/refs/project/permissions）、动作白名单/确认卡、handoff、memo 保存、语音控件 | 上下文盒 4 类、路由/权限感知、动态建议技能、工具调用卡片/推理痕迹、原生落库确认、Skills 生命周期 | 补**上下文 chips（含筛选/日期/文档）**、**按页面建议技能**、**上下文用量提示** |
| Skills | SKILL-ROUTE 目录、分类/搜索/SKILL.md 预览、项目挂载、`route_skills` 确定性 top-K、`read_skill`、`get_skill`；项目 Overview 只读展示 | 个人 Skills：创建/编辑/删除、Enabled/Disabled、Auto-trigger、`/` 调用、限额、MCP 不暴露管理 | 补**技能生命周期/触发语义/自建来源/限额**；复用现有确定性路由作为 auto-trigger 候选排序 |
| MCP | 63 工具 / 11 family（`src/shared/mcpTools.ts` 有显式元数据、annotations、family/tool 开关、描述覆盖、`capabilities` 常驻）；资源 URI；单写队列与审计；Blackboard/Consult/Review 工具 | 60+ 工具、9 类 OAuth scope、授权客户端管理/撤销、先读类型/字段/可执行流转、dry-run 理念 | 已是本地治理领先；补**readiness/执行动作查询**、用例文档、可选本地 scoped token、写前预览 |
| 自动化/事件 | Blackboard 事件、seat/pi 运行、运行进度/证据；无通用 TriggerBinding/Automation 规则；MCP 写后有审计/日志 | Workflow 后置函数、Automation 规则与运行历史、ONEScript、Events、App 生命周期 | 未来做触发时直接采用幂等/防循环/状态分类/dry-run/日志分离；不先造 UI 规则引擎 |
| 代码/实现 | Git 标签页按 commit 前缀匹配 to-do；Run manifest 记录 git 元数据、diff、测试证据；Stage 审计 URI | Code Integration #ID、MR、Jenkins、工作流代码触发器 | 把 commit/branch/worktree/stage 纳入来源图；提交消息候选关联；不自动改状态 |
| 扩展/模块 | 项目 Tab 为数据驱动（`TODO_PROJECT_TABS` 10 个）；MCP 工具静态注册表；无通用插件 manifest | Components 组件库、App manifest、Extensions slots、Hosted Storage | 可做**内置能力清单**统一 Tab/工具/资源/事件声明；不引入运行时 iframe/JWT/OAuth |

---

## 4. 值得借鉴与扩展的机制（详解）

> 每条按「文档依据 → Tiny-Todo 现状 → 借鉴设计 → 边界」组织。优先级为调研建议，不代表已排期；P0 与既有 ONES Project 报告 P0 互补。

### 4.1 来源/影响图 + 缺口视图（Relationship Graph × Traceability Matrix）

**文档依据**
- Relationship graph 从单个 Issue 看 Hierarchy、Link、关联 Wiki 页面；过滤范围、高亮关键路径、切换起点、全屏查看（[relationship-graph](https://docs.ones.com/ones-project/issues/relationship-graph)）。
- Traceability Matrix 配置最多 10 层追踪级别，`Show gaps only` 找出缺失的下游对象，覆盖率 widget 按层级统计，导出遵循当前筛选/列头/权限；权限不可见的下游不误算为 gap（[traceability-matrix](https://docs.ones.com/ones-project/components/other-basic-functional-components/traceability-matrix)）。

**Tiny-Todo 现状**
- 关系已经存在但散落在字段里：`Task.sourceTaskId`（调研→后续任务）、`Task.sourceMemoId`（finding memo→后续任务）、`Task.proposalId`、`Proposal.parentProposalId`、`Task.stageUri`、`Task.commit/branch/worktree`、Memo 属于 Task、`Proposal.sourceLinks`、Research 文件 URI、Run/Resolution/ReviewComment 通过 taskId/proposalId 关联。缺的是一张**统一读模型**和**缺口检查**。

**借鉴设计**
- 新增纯读模型（建议 `src/shared/provenance.ts`），不改 schema：
  - 节点：Task / Proposal / Memo / Research 报告 / Stage 审计 / AgentRun / Commit / Skill（可选）。
  - 边：`derived-from`（后续任务 ← 调研任务/finding memo）、`aggregates`（Proposal ← Task/子 Proposal）、`evidences`（Run/Resolution → Task）、`implements`（Commit/branch → Task）、`audits`（Stage → Task/Proposal）、`source-link`（Proposal.sourceLinks → 报告 URI）。
  - 每个节点带 `state`：正常 / 缺口 / suspect（见 4.2），并能解释“为什么是缺口”。
- 缺口规则示例（可按项目策略开关）：
  - 调研任务已完成且有 finding memo → 是否已有 follow-up 任务或 proposal？（`sourceMemoId` 缺失）
  - follow-up 任务 notes 没有来源 URI / `sourceTaskId` 为空；
  - Task 已 accepted（有 `review-accept` 决议）但缺证据（RunVerification/测试/diff/commit）或 `stageUri`；
  - Proposal 有子任务全部完成但无 `proposal-close` 决议；子任务缺 run/证据；
  - Proposal `sourceLinks` 指向的 Research 文件不存在或未在报告里写出关联任务 URI；
  - 已挂 `stageUri` 但 Stage 文件无对应任务 ID/commit。
- UI：
  - TaskDetail / Proposal 面板显示“来源 / 派生 / 证据 / 实现 / 审计”链，支持“只看缺口”、高亮从当前节点到根（research/report）或到实现（commit/stage）的关键路径；点击节点跳转（复用 `tiny-todo://`）。
  - Research 标签页顶部或侧栏显示项目级缺口列表（“3 个 finding 尚未落地”“2 个已验收任务缺 Stage 审计”），作为 Decisions/ProjectOverview 的只读卡片。
  - MCP `get_task` / `get_proposal` 可附 `provenance: { nodes, gaps }`（或独立只读工具 `get_provenance`，考虑工具治理表约束，优先附在现有读工具返回中）。
- 验收建议：给定一个 task id 与一个 proposal id，读模型输出稳定、可快照测试；所有节点 URI 可通过 `parseTodoUri` 解析；无新表、无迁移；数据被删除/unknown 时降级为 `missing` 而不是崩溃。

**边界**：不做多级自定义 Issue Hierarchy、不做任意 n:n Link Type 引擎、不做任意关系配置 UI；只针对 Tiny-Todo 已有的固定关系做只读图与缺口。

### 4.2 Suspect 变更传播 + 已确认基线（Suspect Links × Issue Version × Baseline）

**文档依据**
- Suspect links 可按关系（Hierarchy / Link type 方向 / Linked Wiki page）配置是否传播、按字段配置触发条件；系统计算 `Suspect` 与 `Has suspect links`，可过滤/分组/通知；清除时对比「上次确认版本 vs 最新版本」，可同步字段、可批量清除（[issue-suspect-link](https://docs.ones.com/ones-project/issues/issue-suspect-link)、[suspect-trigger-fields](https://docs.ones.com/ones-project/issues/issue-layout/suspect-trigger)）。
- Issue version history 自动版本号、命名关键版本、对比、恢复；Issue Baseline 冻结范围与关联版本、不可编辑、支持基线与基线对比（[issue-version](https://docs.ones.com/ones-project/issues/issue-version)、[baseline-management](https://docs.ones.com/ones-project/other-practices/baseline-management)）。
- Wiki 页面也有版本比较/回滚与页面基线（7.30.0）。

**Tiny-Todo 现状**
- 已有 `ResolutionRecord.snapshot` 与 `deltaReview`：以最近一次决议时间（或显式 `since`）为基线，展示新 run/证据/测试/diff/grade/checklist/commit/proposal 子任务变化。它解决的是**同一任务/提案决议后有什么变化**，但没有解决**上游文档/对象变化导致下游已确认任务需要复核**。

**借鉴设计**
- 定义固定关系与触发字段（不引入配置后台；初始内置，未来项目策略可选）：
  - `source-memo → follow-up task`：触发字段 Memo `title` / `body`（建议只在 memo 被标为 finding 或 follow-up 存在后启用）；hash 存 sha256 前 16 位即可（不复制正文）。
  - `research task/report → proposal/task`：触发 Research 报告文件内容 hash 变化（`fs.stat` mtime 仅作快速检测，仍以 hash 为准）；触发 `Proposal.goal` 变化。
  - `proposal → child task`：触发 `goal` / `sourceLinks` 变化（子任务已 accepted 或 proposal 已 close 时）。
  - `stage note → task/proposal`：Stage 文件 hash 变化且任务 `stageUri` 指向它（可选，避免用户改错别字就报警：可先只对 accepted 后变化触发）。
  - `report → task`: Task notes 或 checklist 变更触发 Proposal/上游 review 提醒（视需要）。
- 持久化最小集：一个 additive 数组（如 `Library.suspectLinks` 或独立 `SuspectState` 表，随库同步、版本号 +1）：
  - `{ id, from: {kind,id}, to: {kind,id}, relation, sourceHash, confirmedHash, detectedAt, clearedAt?, note? }`
  - 或更省：不存 suspect 本身，按时间/hash 实时计算；但“清除/确认”需要记录 `confirmedHash/confirmedAt`，否则会反复提示。建议只存确认指针，不存正文。
- 行为：
  - 当源 hash 与 `confirmedHash` 不同 → 下游 Task/Proposal 在详情、看板、Decisions、来源图中显示 `Suspect` 徽标；不阻塞编辑/验收（除非项目策略显式要求），不自动改状态。
  - 点开显示「确认时版本 vs 最新版本」：Memo 可复用 Markdown 渲染并高亮/并排 diff；报告文件可展示 hash/摘要 + 打开原文件；Proposal 可展示 goal 前后文本；提供「确认已复核」写入新 `confirmedHash` 与一条 `ResolutionRecord`（kind 可新增 `suspect-cleared` 或复用人工介入记录——若新增 kind 要同步 MCP/rubric/UI 映射）。
  - 一键“全部清除”只清当前任务相关项；批量清除需确认。
  - MCP 读取工具返回 `suspect: { isSuspect, reasons[], staleRelations[] }`；提供轻量写入工具或复用 `update_task`？建议独立只读字段 + 明确工具（如 `acknowledge_suspect`）避免污染 update_task 语义；若新增工具须登记 `MCP_TOOL_METADATA`。

**边界**：不做字段锁定、不做变更审批流、不做多级审批人；不清除用户编辑自由；suspect 只是提示与可追踪确认。

### 4.3 Research/Stage/Memo 的 Live / Snapshot 任务块

**文档依据**
- Wiki 可插入单个 Issue（标题/卡片样式，粘贴 URL 自动识别）与 Issue Table：Snapshot（最多 200 条、页面可见者皆可见、手动刷新、导出保持表格）vs Auto-updating（按过滤条件实时更新、遵循权限、导出为超链接）；可改名、调整高度、按视图导入；视图删除后表格保留并显示 “No issues”（[insert-an-issue](https://docs.ones.com/ones-wiki/pages/edit-and-manage-collaborative-pages/insert-an-issue)、[insert-an-issue-table](https://docs.ones.com/ones-wiki/pages/edit-and-manage-collaborative-pages/insert-an-issue-table)）。
- Wiki 页面支持状态标签、目录、表格、代码块、附件等；Research/Stage 报告本质是给人和 Agent 读的项目知识。

**Tiny-Todo 现状**
- Research 报告与 Stage 是 `Research/*.md` / `Stage/*.md` 文件，通过 URI 在 App 内渲染，MCP `resources/read` 读回 Markdown 原文；Memo 是库内 Markdown；已有研究卡片分组、follow-up、导出 findings。报告里的任务列表目前只能手写静态文本，容易过期。

**借鉴设计**
- 在 Markdown 渲染器增加自定义 fenced block `todo-table`（名称可定，需避免与现有代码块冲突），例如：

````markdown
```todo-table
mode: live            # live | snapshot
source: filter { project: tinytodo, tag: "💻 Research", status: open }
columns: [title, stage, reviewAt, commit, probe]
updatedAt: 2026-12-20T05:00:00Z
```
````

快照模式则把当时渲染出的行直接内嵌在块 body（或 HTML 注释 JSON）里，保证换设备/离线/换权限仍可读，且修改报告会形成明确 git diff：

````markdown
```todo-table
mode: snapshot
updatedAt: 2026-12-20T05:00:00Z
source: filter { project: tinytodo, tag: "💻 Research", status: open }
rows:
  - { id: task_..., title: "...", stage: doing, commit: "abc1234" }
  - { id: task_..., title: "...", stage: todo }
```
````

- 渲染与行为：
  - 视图里渲染为只读表格/卡片，顶部显示 `快照 2026-12-20 · 12 项` 或 `实时 · 数据截至 2026-12-20 05:00`；live 模式打开时按当前库解析，提供「刷新 / 转为快照」；数据源可以是固定任务 ID 列表、保存的过滤器（项目/Tag/阶段/日期/负责人? 当前无 assignee）、或查询语法（若未来有轻量 filter DSL）。
  - 任务 ID 渲染为 `tiny-todo://` 链接；MCP `resources/read` 返回原始 Markdown 源（块保留），外部 Agent 可以读，但若要结构化可另给只读资源（不强制）。
  - 缺口：可选 `showGaps: true` 时叠加来源图缺口徽标（如“无证据/无 Stage 审计”）；导出 PDF/静态站点时 live 块按快照或链接输出（对齐 ONES 的导出差异）。
  - 模板与流程：`tiny-todo-research` skill 的报告模板中加入“本次落地任务”“证据/缺口”块的标准写法；Stage 模板中加入「本阶段验证证据」块（任务 ID + run/test/diff），让模板与 live block 配合。
- 为什么不做成普通 Markdown 表格：纯 Markdown 表格无法随库变化更新，也无法在 UI 里跳转/展示徽标；Live/Snapshot 块在 git 里仍然是可读文本，不引入数据库富文本。

**边界**：不做 Wiki 电子表格/思维导图/页面树/权限体系；不自动在每次打开时把 snapshot 写成新内容（避免无意改动 git 工作区；由用户点击“转为快照/刷新快照”才写回）。

### 4.4 Assistant 上下文盒（Context Chips）与页面建议技能

**文档依据**
- Assistant 自动识别模块/页面/权限/当前筛选，动态调整可用工具、数据范围与建议技能；`+` 插入 Issues / Pages / Spaces / Filters 四类上下文盒，发送后显示为 `[xxx]` 保留可读，移除按钮 `×`；底层 4 个 scope（project/wiki/testcase/account）决定工具与数据边界；上下文容量指示与 FAQ 建议新开会话（[chat-and-context-awareness](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/chat-and-context-awareness)、[introducing-context-scope](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/introducing-context-scope)、[usage-faq](https://docs.ones.com/ones-assistant-new/faq/usage-faq)）。

**Tiny-Todo 现状**
- `AssistantContext` 已有 view（kind/id）、projectId、selection（task/proposal/memo/project）、refs（最多 8 个，同一枚举）、permissions；后端只把 view/selection/project/显式引用元数据送过边界，正文由后端按需补；`AssistantPanel` 有 context bar 显示当前视图/项目/选中对象；已有 `@` mention 菜单（任务/提案/memo/项目/新建）与静态 quick prompts（今天/逾期/明天）。

**借鉴设计**
- **结构化 ContextScope 模型**（纯共享模块，供 UI/后端/MCP 共用）：

```ts
export type AssistantContextScope =
  | { kind: 'view-filter'; view: string; date?: string; status?: string; tag?: string; scope?: string }
  | { kind: 'task' | 'proposal' | 'memo' | 'project'; id: string; uri: string; label?: string }
  | { kind: 'research-report' | 'stage-note'; projectKey: string; file: string; uri: string }
  | { kind: 'selection-many'; refs: AssistantRef[] }
```

  - 在 Assistant 输入框上方/下方显示可移除 chips：自动带上当前视图的筛选摘要（例如 “项目: TinyTodo · 阶段: Doing · 标签: 💻 Research”），用户可 `×` 去掉或点 `+` 添加已保存过滤/Tag/日期范围/Research 文件/Stage 文件/多个任务；发送时以结构化 `scopes` 传后端，而不是拼进自然语言。`AssistantContext` 增加 `scopes` 字段，旧字段保持兼容。
  - 后端构造 prompt 时按 scope 做白名单取数（只取 task title/status/checklist 摘要、report 截断等），遵守现有 bounded context（30 个可见任务、8 refs、6 步）；权限/项目范围在服务端再校验一次，chips 只是意图，不是授权。
- **页面/选择感知的建议技能**：
  - 复用 `route_skills` 的确定性路由与项目挂载技能，根据 `view + selection + scopes` 计算 3–5 个建议（不是让模型自由猜）：
    - Task 待验收 → “看验收包/列证据缺口”“按 rubric 给退回理由”；
    - Proposal → “生成收尾检查/按来源图看缺口”“把 finding 拆成后续任务”；
    - Research 页/报告 → “提炼结论到 memo”“生成 follow-up 草稿”“刷新 live 任务块”；
    - Memo 编辑 → “续写/摘要/提取 action items”；
    - 无选择 → 保留今天的 quick prompts。
  - 前端显示为可点击 chips，点击即填入 prompt（或直接打开对应的待确认动作卡）；点击后仍走现有动作确认卡/白名单，不新增写权限。
- **上下文用量与重试**：在输入区域显示粗略的上下文预算（例如基于 refs 数、选中对象正文长度/当前可见任务数/已用轮次估算），接近上限时提示“新开会话”。保留结果的重试/复制/反馈入口（若界面已有复制/重试则复用；没有则补“重试上一次问题”按钮）。
- **模型角色（可选）**：ONES 把文本生成/索引/重排/语音/搜索分开配置。Tiny-Todo 当前模型在 Academy/设置里管理；若未来加语义检索/文档问答，建议拆出“检索索引模型/重排模型”配置角色，并保留无 embedding 时的降级（只走 `route_skills` 确定性路由/关键词）。不要现在引入。

**边界**：不把全局 Assistant 变成项目执行 worker（项目执行仍归 pi/seat，符合 `src/shared/assistant.ts` 顶部注释的契约）；不让 chips 成为权限授予；不做向量库直到有明确文档问答需求。

### 4.5 Skills 生命周期（Enabled / Auto-trigger / `/` / 自建）

**文档依据**
- Skills 属个人（同一团队账号内）；状态两条开关 —— Enabled/Disabled 与 Auto-trigger On/Off；`/` 列表只显示 Enabled；Disabled 时助手不能读取/编辑；Auto-trigger 只是助手按相关性决定是否使用，**不会定时运行任务**；名称同团队唯一且有系统保留名；名称/描述/指令上限 128 / 1000 / 20000 字符；删除需确认且无回收站；可让助手通过对话创建/保存/修改 skill；Skills 仅 Assistant 可用，MCP 不提供管理工具（[skill](https://docs.ones.com/ones-assistant-new/skill)）。

**Tiny-Todo 现状**
- `SKILL-ROUTE` 扫描本机技能目录（`src/shared/skills.ts`），分类/搜索/预览；项目可挂载/卸载（`SkillLink` tombstoned）；`route_skills` 是确定性关键词+分类评分的 top-K（默认 3、最大 5、不调模型），可 `scope: "project"`；`read_skill` 可按章节读；项目 Overview 只读展示已挂载/可用。缺：用户自建技能、enabled/disabled、auto-trigger、`/` 手动调用入口、限额与名称校验。

**借鉴设计**
- 存储形态二选一（建议先做项目级 Markdown，复用现有技能目录/扫描与 git 可携带）：
  - 方案 A（推荐）：项目目录 `Skills/<name>/SKILL.md`（frontmatter 支持 `name/description/enabled/auto_trigger/tags`），App 扫描 + 可选库索引；随项目 git 走，外部 Agent 可读，无需库迁移。
  - 方案 B：Library 新增 `userSkills` 实体（跨设备同步、可 tombstone），适合纯个人技能；缺点是 Agent 不能直接读文件。
  - 可先 A 做项目技能；个人技能后续按需。
- 语义：
  - `enabled: false`：不出现在 Assistant 建议与 `/` 列表；`route_skills` 与前端选择器过滤掉；`read_skill` 明确返回 disabled（或由调用方决定；ONES 是助手不能读/更新，但用户可管理）。保留文件可读（人类），类似 ONES 禁用仍留在列表可看。
  - `auto_trigger: true`：`route_skills` 在现有确定性评分前先过滤 enabled，命中阈值（可配置）时作为“建议技能”出现/可被助手选用；**不**引入后台定时任务，若未来做 scheduled skill，明确是另一功能并需独立授权。
  - 手动调用：Assistant 输入 `/` 弹出启用技能列表（可搜索名称/描述），选中后插入技能标签 + 用户参数；与现有 `@` mention 面板共用交互模式。
  - 创建/编辑：提供“保存为技能”按钮（把当前对话/指令沉淀为技能文件，或从模板新建）；名称 slug 唯一、保留名校验；长度限制与 ONES 对齐或更紧。
  - 删除：UI 二次确认；项目文件技能是否软删（移到 `.trash`/git 可恢复）由实现定，至少确认框警示不可撤销；不新建回收站。
- MCP：继续只读 `list_skills/get_skill/route_skills/read_skill`，不新增创建/修改/删除工具；若允许 Agent 写技能，必须走 `write_project_file` 的确认/审计路径或人类在 UI 保存，避免外部 Agent 自我扩权。
- 审计/可见性：项目 Skills 面板显示 `enabled/disabled/auto-trigger` 状态与来源（bundled/live/项目自定义），`route_skills` 返回可注明匹配原因与技能来源，便于调试。

**边界**：不把 Skills 做成自动定时 agent 或后台任务；不开放 MCP 管理写工具；不引入多用户共享/权限。

### 4.6 机读「可执行动作 + 缺失条件」与写前预览

**文档依据**
- ONES MCP 用例：创建前先读 `search_for_issue_types` / `get_issue_fields`；推进前先读 `get_issue_executable_workflows`，只走合法转换；工时先读模式工具。工作流明细校验失败展示 **Unmet rules 在前、Met rules 折叠** 并保留已填值（[mcp-use-cases](https://docs.ones.com/ones-mcp/mcp-use-cases)、[issue-status-and-workflow](https://docs.ones.com/ones-project/issues/issue-status-and-workflow)）。
- Assistant 写入前展示结果确认；ONEScript 有 Validate 与 Dry Run（不产生修改，返回将执行效果）；7.32.0 用户问“怎么做”时先询问是否允许调用工具执行。

**Tiny-Todo 现状**
- 已有 `capabilities`（工具清单/开关/annotations）、`get_task/get_proposal`、`readiness`（grade/canAccept/unmetRequired/issues/provenance/choices/delta）、动作确认卡、MCP 审计；缺口是**动作级契约**还没有显式表达：外部 Agent 拿到 `get_task` 后仍要自己推断“现在能不能进入 Doing/提交验收/退回/完成”，也不知道缺哪条。

**借鉴设计**
- 在共享模块（如 `src/shared/actions.ts`）实现纯函数 `taskActions(task, context)` / `taskReadiness(task, context)`，返回：

```ts
export interface GateItem { id: string; label: string; reason?: string }
export interface TaskActionView {
  id: 'start' | 'submit-review' | 'accept' | 'return' | 'complete' | 'reopen'
  allowed: boolean
  unmet: GateItem[]      // 为什么现在不能做（对齐 ONES Unmet rules）
  met: GateItem[]        // 已满足的前置（折叠展示）
  requiresReason: boolean
  reasonHint?: string
}
export interface TaskActionsView {
  taskId: string
  stage: TaskStage
  grade: DoneGrade | null
  actions: TaskActionView[]
  policy: { requireEvidence: boolean; review: boolean }
}
```

- 规则完全从现有语义派生（不新增字段/不改门禁）：例如 `accept` 依赖 `reviewAt` 存在、`gradeTask.canAccept`、required checklist 全满足、requireEvidence 策略下存在 run 证据，**未满足项给出具体 reason**；`return` 需要 `reviewAt` 且 requiresReason=true（对应 `reviewNote`）；`start` 依赖 stage=todo/inbox 等；`complete` 不绕过 review 门禁（若产品允许直接完成则按现有 UI 行为）。
- 同一派生结果供三处消费：
  1. UI（TaskDetail/ReviewPanel/按钮 disabled 的 tooltip 或 readiness pack）——按钮禁用原因与 MCP 返回一致；
  2. MCP `get_task` / `get_proposal` 附加 `actions` / `actionsSummary` 字段（或单独 `get_task_actions`，但优先附加以减少工具数）；`get_proposal` 给 proposal 级 readiness（可收尾/需复核/缺证据数）；
  3. 全局 Assistant 的动作确认卡/建议。
- 写前预览：对 MCP 破坏性/批量操作（如 `delete_task`、`delete_project`、未来批量迁移）与 Assistant 写动作卡，支持 `dryRun: true` 或前端确认卡展示“将影响 N 条任务/字段前后值”；不改变默认行为，仅当调用方显式要求时返回 preview（返回 `{ dryRun: true, wouldChange, warnings }`），真正执行仍需再次调用或人类点确认。对应 ONEScript 的 Validate/Dry Run 与 Assistant 的“先展示再执行”。若未来实现事件触发器，批量写也应默认跳过 dry-run 触发产生副作用。
- 文档：在 `docs/for-agents.md` 增加“先读 `capabilities` → 读取任务/提案（含 actions）→ 只调用 allowed=true 的动作/字段 → 记录验证/阶段 URI”的用例；每个用例列出工具序列（对齐 ONES MCP use cases 的写法）。

**边界**：不新增数据库字段、不改变现有验收门禁语义；不为了“可配置工作流”引入条件表达式编辑器；不给 Agent 绕过 `reviewNote` 必填或证据要求的后门。

### 4.7 文档生命周期最小集：模板、命名版本、归档

**文档依据**
- Wiki 页面：全局/空间模板；草稿自动保存与发布区分；版本历史与比较/回滚；回收站与归档（归档不出现在默认页树与搜索，需勾选 Include archived pages；归档后写操作受限）；公开分享；Page approval 是完整审批流（[pages](https://docs.ones.com/ones-wiki/pages)、[page-approval](https://docs.ones.com/ones-wiki/pages/page-approval)、[archive-pages](https://docs.ones.com/ones-wiki/pages/archive-pages)、[publish-pages](https://docs.ones.com/ones-wiki/pages/publish-pages)）。
- Issue baseline 冻结一组 Issue 及关联版本，支持基线间对比（[baseline-management](https://docs.ones.com/ones-project/other-practices/baseline-management)）。

**Tiny-Todo 现状**
- Research/Stage 文件天然由 git 做版本历史（若仓库已初始化）；Memo 在库内自动保存，但没有命名版本/对比/回滚；Research/Stage 没有模板选择与归档；决议有 `ResolutionSnapshot` 与 delta-first，但没有显式“项目/提案命名基线”。

**借鉴设计**
- **模板**：把 `tiny-todo-research` skill 的报告结构、Stage 模板（需求/实现/验证）固化为可复制模板文件；项目级可覆盖（`Research/_templates/` 或 `Stage/_templates/` 可选，不存在则用默认）；创建 Research 任务卡/新报告/新 Stage 时在 UI 提供模板选择（或由 skill 自动按模板写）。不引入“模板中心”。
- **命名版本（Memo/报告）**：仅在关键节点（如人工确认 finding、Proposal 收尾、Stage 完成）生成轻量快照记录：`{ id, targetKind: 'memo'|'research'|'stage', targetId, label, hash, snapshotBody? , createdAt, createdBy }`。
  - 为控制库体积，默认只存 hash + 可选正文（Memo 正文可存，报告文件已有 git）；对比时若正文不存在则提示用 git diff 或读当前文件；命名版本列表可显示 label（如 “finding 确认 2026-12-20”）并可恢复（恢复 Memo 正文需二次确认）。
  - 对 Research/Stage 文件，优先使用 git 历史（状态里的 commit/stageUri 已够），命名版本只记录标签与 hash，不复制整份报告。
- **归档**：为 Memo/Research 报告增加 `archived` 语义（库内 Memo 加布尔/时间；文件报告用目录约定或在任务/文件索引上标注，不改文件内容），默认搜索/列表隐藏，勾选“包含归档”显示，归档后禁止追加编辑/评论但仍可查看/导出/恢复；不迁移旧数据。Stage 默认保留全量顺序，不建议归档。
- **显式基线（可选）**：在 ResolutionSnapshot / delta 基础上，允许用户给一个 Proposal/项目拍一个命名基线（记录当前任务 id、状态、grade、证据计数、commit、来源 hash 的只读快照），支持与另一个基线对比（新增任务、状态变化、证据变化、来源变化）；不锁定字段、不要求再次审批，只是可对比的只读记录。可与 4.2 的 confirmedHash 复用结构。

**边界**：不做 Wiki 空间/页面树/在线协同/公开链接/页面审批；模板不做可视化编辑器；版本不做实时每次按键保存（Memo 自动保存仍在，命名版本是显式动作）。

### 4.8 事件、自动化与脚本的工程护栏

**文档依据**
- Workflow 状态联动防循环：同一 Issue 同一转换链最多一次、最大深度 10 层；明细校验 Unmet/Met；后置函数异步、失败不回滚状态。Automation 循环检测：A↔B 互相触发每条只执行一次；运行历史状态含 `Loop detected and aborted`；分支/链接对象限制；自动化动作可绕过中间状态且不执行后置函数（[issue-status-and-workflow](https://docs.ones.com/ones-project/issues/issue-status-and-workflow)、[automation-overview](https://docs.ones.com/ones-project/automation-management/overview)、[query-the-running-history](https://docs.ones.com/ones-project/automation-management/query-the-running-history)）。
- Events：at-least-once、`eventID` 唯一、`X-Ones-Event-Id`/`X-Ones-Event-Type`、必须快速 200/204、失败重试、健康事件、24h 停止投递；App 生命周期回调需处理重复与乱序（时间戳过滤或幂等），失败重试上限 300s（[events](https://docs.ones.com/developer/abilities/events)、[app-lifecycle](https://docs.ones.com/developer/guide/advanced/app-lifecycle)）。
- ONEScript：Validate → Dry Run → Publish；Trigger Bindings；Timer Rules；REST Endpoints；Variables（含密钥）；Scripted Fields；Event Log 与 Execute Log 分离；沙箱（[onescript/get-started](https://docs.ones.com/onescript/get-started)）。

**Tiny-Todo 现状**
- 没有通用触发规则引擎；已有 `BlackboardEvent`、seat/pi 运行、运行进度与验证证据、MCP 审计/运行日志、意图上的“拖到 Doing 自动开工”（既有报告提到的硬编码触发）。既有 Jira/ONES Project 报告已建议 `TodoEvent` + `TriggerBinding`，本报告补充更细的护栏规格。

**借鉴设计（未来实施时）**
- 事件信封（纯共享，内存/可选持久化日志）：

```ts
export interface TodoEvent {
  id: string            // 唯一 eventID，幂等键
  type: 'task.created' | 'task.updated' | 'task.stage-changed' | 'task.review-submitted' | 'task.review-returned' | 'proposal.closed' | 'memo.updated' | 'research.report-changed' | 'run.finished' | string
  at: string
  actor: 'human' | 'mcp' | 'agent' | 'system'
  subject: { kind: 'task' | 'proposal' | 'memo' | 'project' | 'report'; id: string; uri?: string }
  data: Record<string, unknown>  // 仅必要字段，避免复制正文
  causationId?: string           // 触发它的事件 id（追踪链）
  depth?: number                 // 触发器链深度
}
```

- `TriggerBinding`：`{ id, eventType, when?: 过滤表达式（复用项目过滤器/确定函数）, actions: [update-field | create-task | link-memo | write-report | run-skill?], enabled, maxDepth? }`；同一 binding 一次事件链最多执行一次；同一 subject 的循环检测；深度默认 10 与 ONES 对齐（可配更小）；`causationId` 串链；动作失败不回滚已完成动作（或明确事务边界），记录执行日志。运行记录状态 `success | failed | partial | loop_aborted | running`，写入现有运行/审计入口（不建新后台）。
- **静默/dry-run**：新增/编辑规则必须支持 `dryRun` 模拟将命中的事件与将执行的字段前后值，不真正写入；脚本/动作执行前校验（字段名/动作类型/权限）。外部 webhook 推送（若未来有）必须：同步只做验签与去重后快速 200/204，异步处理；支持 `eventID` 去重表；失败重试与健康探测；乱序按 timestamp/version 或幂等处理。Compute a signed payload (HMAC) if external；本地单机可先用进程内事件总线，但保留 `eventID`/`causationId` 以便未来持久化/外发。
- **ONEScript 式脚本层（P2 以后）**：若需要复杂逻辑，优先做“项目技能/脚本 + 明确 manifest（触发/动作/所需权限）+ validate/dry-run/publish + 执行日志”，而不是可视化规则编辑器；脚本通过稳定 shared API（如 `task.field('stage').is('doing')` 或现有 TS 类型）操作，不直接触碰 SQLite；变量/密钥与项目文件分离（本地 keychain/app.store，不写进库）。安装/启用技能时可附带 `Skill.md` 教 Agent 如何编写和测试规则——对齐 ONEScript 随包提供 AI Skill 的做法。
- 迁移：先只把现有“拖到 Doing 自动 pi 开工”等硬编码行为包成内置 binding，保持零回归，确认事件/幂等/日志语义后再开放用户绑定。

**边界**：不做可视化规则编辑器、不做 cron 调度平台、不做多租户 App 生命周期；不自动执行高风险动作（删除/批量完成）除非人类确认；不绕过验收门禁。

### 4.9 内置能力清单（Project Feature Manifest）与扩展点分类

**文档依据**
- ONES 的模块化来自多层清单：Project 模板/组件可增删；Hosted App `opkx.json`/External `manifest.json` 声明 metadata、oauth、events、extensions、storage、runtime；Extensions 明确分类（workflow display/validation/post、form control、approval handler、manhour validator、wiki macro、setting pages）；Web SDK 提供 `getExtensionContext`/`getExtensionConfig` 等上下文。
- 扩展边界原则：扩展只接管特定能力点，宿主保留核心状态机/审批/权限/审计；扩展配置存宿主带版本，敏感数据存应用后端。

**Tiny-Todo 现状**
- 项目 Tab 列表 `TODO_PROJECT_TABS`（`board/home/list/research/proposals/git/stages/skills/snapshots/code`）与 `ProjectView` 的分支、`src/shared/mcpTools.ts` 的 family/tool 注册表、`src/shared/uri.ts` 路由、`ProjectOverview`/`ProjectCapabilityPanels` 等分别维护；已有 MCP 工具注册表完整性测试（新增工具必须登记）。没有统一“能力/组件 manifest”。

**借鉴设计**
- 建一个纯共享的 `ProjectFeatureManifest[]`（或 `src/shared/features.ts`）作为单一事实源，每项声明：
  - `id`（如 `research`/`stages`/`proposals`/`git`/`code`/`skills`）、`label`、`tab?`、`panel?`、`uri segment?`、`mcpFamilies?`、`resources?`、`defaultEnabled`、`dependsOn?`、`ownedRouteKinds?`。
  - 由它派生项目 Tab 列表（替代 `TODO_PROJECT_TABS` 手写同步，保留测试同步）、项目 Overview 能力卡片、MCP `capabilities` 的能力摘要（可选把 feature 映射到 tool families）、设置页模块开关（若未来需要组件可增删）。先从内置模块开始，不执行外部代码/iframe。
  - 把 Project 模板/初始化（`project:init`、`.ProjectTask/project.json` 的 `skills/commands/stack`）与 feature manifest 对齐：创建项目时可选择轻量模板（Research/Stages/Proposals 默认开启，Git/Code 需要 repo），不复制整个 Issue 数据树。
- 扩展点映射（如果未来做轻量插件化）：
  - ONES `workflowDetailValidation` ≈ Tiny-Todo 验收/提交门禁的只读规则贡献（`GateRule`：返回 unmet/met，纯函数、可测试）；
  - `workflowPostFunction` ≈ 事件触发后的副作用（记录/通知/写回，失败不回滚核心）；
  - `wiki macro`/表单控件 ≈ Markdown 自定义块渲染器（`todo-table` 是第一个内置 block renderer）、TaskDetail 只读/可编辑字段面板；
  - `app setting pages` ≈ 项目设置分区/项目能力面板；
  - 所有扩展点先做成 in-process 类型接口 + 注册表，不引入 JWT/OAuth/iframe/hosted runtime；将来若真需要外部插件，再借 ONES 的签名、幂等、短时 token 思路。
- 命名空间扩展数据：若未来加 `cardType`/自定义字段/插件数据，遵守既有核心边界报告结论——`extensions: { [pluginId]: {...} }` 命名空间，JSON 可序列化、可迁移、卸载不破坏读模型；不要直接往 `Task` 根上加字段。

**边界**：不做 ONES 式 App Center/`.opkx` 打包/运行时容器/对象存储/iframe 扩展；不做可视化字段/工作流设计器；manifest 只服务内置模块与少量受信任扩展，避免“核心空壳化”。

### 4.10 Git/Commit 关联增强与项目概览卡片

**文档依据**
- Code Integration：commit/MR 里 `#ID` 关联多个 Issue；Issue 详情 Code link 展示分支/Commit/MR；Sprint 统计提交频率、趋势、影响行数；可从 Issue 详情直接创建合并请求；代码事件可触发工作流状态转换（[code-integration](https://docs.ones.com/ones-devops/code-integration)、[github-and-public-gitlab](https://docs.ones.com/ones-devops/code-integration/github-and-public-gitlab)）。
- Project Overview 由 13 类 widget 组成（项目信息、字段、两周完成趋势、公告、数字、进行中 Sprint、Issue 列表、Issue 类型统计、报表、日期、工时、里程碑、交付物数），支持全屏与轮播播放（[project-overview-component](https://docs.ones.com/ones-project/components/other-basic-functional-components/project-overview-component)）。

**Tiny-Todo 现状**
- 已有 `commit/branch/worktree/stageUri`、Git 标签页按 sha 前缀匹配、Run manifest 记录 git 证据；ProjectView 有 board/home/list/research/proposals/git/stages/skills/snapshots/code 等页。提交关联偏手工（需在任务上填 commit），一条 commit 可对应多个任务时靠前缀匹配自然支持，但缺“候选关联/点击证据链”。

**借鉴设计（低优先）**
- Git/提交增强：
  - 在 `Git` 页的 commit 详情中，除已匹配的 to-do 外，增加“候选关联”：解析 commit message 中形如 `todo:task_xxx` / `tiny-todo://...` / 项目 key + 编号（若采用短编号）；或分支名包含 task id/关键词；仅作为建议按钮“关联到此任务”，需要人类确认写入 `Task.commit`（不自动改状态）。
  - TaskDetail/ReadinessPack 中展示「实现证据」卡片：commit（可点开 diff）、branch/worktree、run manifest 的起止 sha/diff/test、Stage 审计链接；与来源图节点一致。
- Project Overview 卡片（复用现有只读数据）：Waiting review 数、Running/failed runs、Research 待落地、缺口数（来源图）、最近提交/证据、Skills 状态等；固定布局 + 点击跳转，不做可拖拽 BI/dashboard（ONESBI/Performance 不借）。

### 4.11 面向 Agent 的文档与用例库

**文档依据**
- ONES MCP 把六个 use case 写成“场景 + 使用角色 + 文字流程 + 使用的工具列表”，MCP 概览列全工具表与 scope 分组；FAQ 逐项解释连接失败/工具为空/权限不足/重新授权/撤销（[mcp-service-overview](https://docs.ones.com/ones-mcp/mcp-service-overview)、[mcp-use-cases](https://docs.ones.com/ones-mcp/mcp-use-cases)、[mcp-integration-faq](https://docs.ones.com/ones-assistant-new/faq/mcp-integration-faq)）。
- 文档站提供 `llms.txt` + `.md` 直出版本 + 分片索引与 token 估算（§1.3）。

**Tiny-Todo 现状**
- `docs/for-agents.md` 已非常详细地讲项目文件夹约定、`ensure_project`、冲突规则、Stage/Research URI；`README.md` 有工具表和治理说明；缺一份按“工作流”组织的 Agent cookbook 与 `llms.txt` 索引；MCP capabilities 已经很好，但外部 Agent 需要读多份文档才知道“用户说帮我调研/落地/验收时该按什么顺序调用哪些工具”。

**借鉴设计**
- `docs/agent-cookbook.md`（或 `docs/for-agents.md` 新增章节）：按场景列步骤与工具序列，例如：
  1. **调研→报告→跟进**：`create_task { tags:["💻 Research"], stage:"doing" }` → 写 `Research/<主题>.md` → `create_memo`（finding）或写报告 URI → `update_task` notes 写报告 URI → `complete_task` → 新建 follow-up（`sourceTaskId/sourceMemoId`）。
  2. **派单→执行→验收**：`get_task`（读 actions/readiness）→ `move_task`（只做 allowed 动作）→ agent 执行并 `record_verification` / `report_run_progress` → 人审（`ask_human` 可选）→ 验收通过写 `stageUri`。
  3. **提案收尾**：`get_proposal`（读 readiness）→ 子任务验收 → 写 Stage/Research 文档 → `update_proposal` status done（视现有状态推导）。
  4. **外部 Agent 接入**：复制 `mcp.json` 配置 → `capabilities` 自检 → 先读后写 → 遇到权限/工具禁用按错误提示去 Settings 处理。
- `llms.txt` 索引：指向 `docs/for-agents.md`、`docs/agent-cookbook.md`、`README.md` 的 MCP 段、`docs/routes.md`、Research/Stage 约定、skill 路由；如站点发布，提供 `site/llms.txt` 或静态 Markdown 路由（GitHub Pages 可生成 `/docs/*.md` 副本，成本低）。
- `docs/for-agents.md` 增加“停止/降级约定”：工具被禁用、项目缺 MCP 支持、冲突目录、证据缺失时如何报告给人类，而不是静默绕过。对齐 ONES FAQ 的透明错误口径。

---

## 5. 设计草案：关键数据契约

> 以下为建议草案，不是已实现结构；优先保持纯 shared、无新依赖、旧库可加载。

### 5.1 可执行动作（`src/shared/actions.ts`）

```ts
export type TaskActionId = 'start' | 'submit-review' | 'accept' | 'return' | 'complete' | 'reopen'

export interface ActionGate {
  id: string
  label: string
  reason?: string
}

export interface TaskActionView {
  id: TaskActionId
  allowed: boolean
  unmet: ActionGate[]
  met: ActionGate[]
  requiresReason: boolean
}

export interface TaskActionsView {
  taskId: string
  stage: Task['stage']
  grade: DoneGrade | null
  actions: TaskActionView[]
  policy: { requireEvidence: boolean; review: boolean }
}
```

- 输入只读 `Task` + 项目策略 + 最近 run/verification（可复用 `buildTaskPack` 的输入片段）；不写库。
- 返回给 `get_task`（新增 `actions` 字段）与 UI（按钮 disabled + tooltip/readiness 面板）。旧客户端忽略未知字段即可。

### 5.2 Assistant 结构化上下文（`src/shared/assistant.ts`）

```ts
export type AssistantContextScope =
  | { kind: 'view-filter'; view: string; date?: string; status?: string; tag?: string; scope?: string }
  | { kind: 'task' | 'proposal' | 'memo' | 'project'; id: string; uri: string; label?: string }
  | { kind: 'research-report' | 'stage-note'; projectKey: string; file: string; uri: string }

// AssistantContext 增量字段（保持 selection/refs 兼容）
export interface AssistantContext {
  // ...现有字段
  scopes?: AssistantContextScope[]
}
```

- 后端 prompt builder 只按 scope 白名单取数据并截断；`refs` 与 `scopes` 合并时去重、限制总数；MCP 不需要变。

### 5.3 `todo-table` Markdown 块

````markdown
```todo-table
mode: live
source: filter { project: tinytodo, tag: "💻 Research", status: open }
columns: [title, stage, reviewAt, commit]
showGaps: true
updatedAt: 2026-12-20T05:00:00Z
```
````

- `mode: snapshot` 时块体存 `rows`（具体行数组）；`mode: live` 时只存查询条件，渲染时解析；解析失败/项目不存在时显示空态与原因（像 ONES 的 “No issues”）。
- 渲染器只读；编辑仍是源码编辑器。块解析器放 `src/lib/markdown/` 现有渲染管线旁，纯函数解析/序列化，便于单测。

### 5.4 Suspect 记录

```ts
export interface SuspectRelation {
  id: string
  from: { kind: 'memo' | 'task' | 'proposal' | 'report' | 'stage'; id: string; uri?: string }
  to: { kind: 'task' | 'proposal'; id: string }
  relation: 'source-memo' | 'parent-proposal' | 'report-task' | 'stage-task'
  sourceHash: string       // sha256(触发字段文本) 前 N 位
  confirmedHash: string    // 上次人工确认时的 hash
  detectedAt: string
  clearedAt?: string
  note?: string
}
```

- 建议存入 additive 数组或独立轻量表；`sourceHash !== confirmedHash` 即 suspect（读时派生）。清除时写入 `confirmedHash = sourceHash` 并可选追加一条决议/审计记录。

### 5.5 事件与触发器（未来）

```ts
export interface TodoEvent {
  id: string                 // eventID，幂等键
  type: string               // 如 'task.stage-changed'
  at: string
  actor: 'human' | 'mcp' | 'agent' | 'system'
  subject: { kind: string; id: string; uri?: string }
  data: Record<string, unknown>
  causationId?: string
  depth?: number
}

export interface TriggerBinding {
  id: string
  eventType: string
  when?: string              // 复用可测试的纯过滤表达式或具名过滤器 id
  actions: { kind: 'update-field' | 'create-task' | 'link-memo' | 'write-report' | 'run-skill'; params: Record<string, unknown> }[]
  enabled: boolean
  maxDepth?: number          // 默认 10，对齐 ONES 状态联动上限
}
```

- 约束：一次事件链内同一 binding 最多一次；同 subject 循环检测；`depth > maxDepth` 中止并记录 `loop_aborted`；执行日志落既有运行/审计入口；支持 `dryRun`。

### 5.6 Project Feature Manifest（可选）

```ts
export interface ProjectFeatureManifest {
  id: string                 // 'research' | 'stages' | 'proposals' | 'git' | 'code' | ...
  label: string
  tab?: string               // 对应 ProjectTab
  routeSegment?: string
  mcpFamilies?: string[]     // 关联 MCP family（用于 capabilities/设置页摘要）
  resources?: string[]       // 如 'research-report' | 'stage-note'
  defaultEnabled: boolean
  dependsOn?: string[]
}
```

- 由 manifest 派生 `TODO_PROJECT_TABS`（同步单测）、项目导航、能力摘要；不执行外部代码。

---

## 6. 建议落地优先级与验收

| 优先级 | 建议 | 借鉴来源 | 主要落点（参考） | 验收（可测） | 风险/边界 |
| --- | --- | --- | --- | --- | --- |
| **P0** | 可执行动作 + unmet/met 派生契约 | ONES MCP 用例 + 工作流明细校验 Unmet/Met | `src/shared/actions.ts`、`readiness.ts`、MCP `get_task/get_proposal`、TaskDetail/ReviewPanel | 同一状态 UI 与 MCP 返回一致；单测覆盖 accept/return/start/complete 的 unmet 原因；不改门禁语义 | 规则分叉/UI 与 MCP 不一致 → 单一纯函数来源 |
| **P0** | Assistant 上下文 chips（筛选/日期/Tag/文档 + selection）与结构化 `scopes` | Assistant Context Scope / 页面感知 | `src/shared/assistant.ts`、`AssistantPanel.tsx`、`backend/assistant.ts` | 移除 chip 后请求不包含该范围；后端仍只送 bounded 上下文；项目切换自动更新；已有 selection/refs 不回归 | 不要把正文塞进 context；权限仍服务端校验 |
| **P0** | 页面/选中项建议技能（复用 `route_skills`） | Assistant Suggested Skills + 动态页面建议 | 现有 skill routing + AssistantPanel + Project tabs | 不同视图给出不同建议；禁用技能不出现；点击后走既有动作确认 | 不引入模型猜测；建议仅填充 prompt/打开确认卡 |
| **P0** | Agent cookbook + `llms.txt` 索引 | ONES MCP use cases + llms.txt | `docs/for-agents.md` / 新 `docs/agent-cookbook.md` / 站点文档 | 外部 Agent 仅读 `llms.txt` 能定位：项目约定、tools、readiness、URI、Research/Stage 流程 | 文档与代码易漂移 → 用测试/脚本校验工具名与链接 |
| **P1** | `todo-table` Live/Snapshot Markdown 块 | Wiki 插入 Issue 表格（快照/自动更新） | `src/lib/markdown/`、Research/Stage/Memo 渲染、导出 | live 随库更新并可明确“转快照”；snapshot 离线可读且进 git diff；任务链接可跳转 | 不要把 live 结果自动写回文件；解析失败显示空态 |
| **P1** | 来源/影响图 + 缺口视图 | Relationship Graph + Traceability Matrix | 新纯读模型 `shared/provenance.ts`、TaskDetail/Proposal/Research、MCP 读字段 | 图节点可解析为 URI；缺口规则可列原因；只读不写；无新表/迁移 | 关系种类有限，不做自定义层级/关系配置 |
| **P1** | Suspect 变更传播 + 确认清除 | Issue suspect links + version/baseline | `shared/suspect.ts`、库 additive 记录、Decisions/Readiness | Memo/报告/Proposal goal 变更后下游标 suspect；对比确认后清除；不阻塞默认操作 | 触发字段过多会噪声 → 先内置少量规则，可关 |
| **P1** | Skills 生命周期（enabled/auto-trigger/`/`/自建） | ONES Assistant Skills | `Skills/` 项目文件或库实体、`route_skills`、`/` 菜单、Project Skills 面板 | disabled 不进建议/`/`；auto-trigger 只建议不定时跑；名称/长度校验；MCP 仍只读 | 不做 MCP 管理写工具；删除确认 |
| **P1** | 命名文档版本 + 轻量基线对比 | Wiki 版本历史/页面基线 + Issue Baseline | Memo 版本记录、Proposal/Project 基线快照、复用 deltaReview | 关键节点命名快照可列出与对比；不复制大报告（文件用 hash/git）；基线只读 | 控制库体积；不锁字段/不走审批 |
| **P2** | 事件/触发护栏（含 dry-run） | Workflow 联动防循环 + Automation 运行历史 + Events + ONEScript | 新 shared event/trigger 类型、运行/审计日志；先把现有硬编码开工迁为内置 binding | 循环停止并记 `loop_aborted`；幂等/depth=10；dry-run 不写入；单测 | 不先做可视化规则编辑器；高风险动作需确认 |
| **P2** | 内置 Project Feature Manifest | Components/App manifest/Extensions 分类 | `shared/features.ts`、`TODO_PROJECT_TABS`、ProjectView、capabilities | Tab/能力面板/MCP family 摘要由 manifest 派生；测试保持一致 | 只内置模块，不做外部运行时插件 |
| **P2** | 本地 MCP scoped token / per-client 策略 | ONES Authorized MCP Clients + scope ∩ permission | `mcpPolicy.ts`/`mcpService.ts`/Settings | 可创建只读/限 family/限项目 token；可撤销并显示 lastUsed；capabilities 反映 scope | 不抄 OAuth 云端；保留现有单 token 兼容 |
| **P2** | Git 候选关联 + Overview 卡片 + 文档模板/归档 | Code Integration + Project Overview + Wiki 模板/归档 | Git 页/任务详情、ProjectOverview、Research/Stage 文件约定 | 候选需人工确认；Overview 只读卡片跳转；模板不覆盖旧报告 | 不自动改状态/不做 BI Dashboard |

**与既有报告的衔接**：`ONEs-Project 报告` P0（合法动作+缺失条件）被本报告 §4.6 细化为可直接实现的契约；其 P1（事件联动/布局模板）与本报告 §4.8、§4.9 对齐；本报告新增重点是 **§4.1–§4.5、§4.7、§4.11**（来源图、suspect、live/snapshot 文档块、上下文盒、技能生命周期、文档版本、Agent cookbook）。建议先做 4 个 P0 + P1 的 `todo-table` 与技能/来源图验证，再决定是否进入事件/脚本层。

---

## 7. 不借 / 暂不借清单

| ONES 能力 | 不借原因 | 重新考虑条件 |
| --- | --- | --- |
| 企业级组织/空间/项目成员/角色权限、SSO/AD/LDAP/SAML、水印、会话/密码策略、审计后台 | Tiny-Todo 是单用户本地桌面应用，无多租户与云端账号 | 出现多人共享/团队同步场景时再评估本地最小权限/共享；不照搬企业 IAM |
| 多级审批流（审批人/抄送/转交/撤回/动态审批人/字段锁定/变更审批）、Wiki 页面审批 | 单人工具不需要组织签批；现有 `reviewAt`/`reviewNote`/`ResolutionRecord` 已覆盖人工验收与证据留痕 | 仅当需要跨人多角色签批时；可先做只读基线对比而非审批引擎 |
| 可配置工作流编辑器（Diagram/Table/Details 三视图、显示条件嵌套 5 层、后置函数、状态联动深度配置） | 会显著膨胀核心与 UI；Tiny-Todo 核心是流程骨架与门禁，不是通用 BPM | 只有当出现无法通过纯函数/内置流程表达的刚性规则时，考虑极简规则 DSL，优先脚本层 |
| 多级 Issue Hierarchy（1:n/n:n 自定义树引擎）、字段管理后台、Issue 类型/布局可视化编辑器、Issue Link Type 配置后台 | 偏离个人任务管理；现有 Proposal 一层父子 + 固定关系已够用 | 若未来做内容/知识管理工作流需要多级分类，可先做只读分组/标签 |
| 60+ 工具全量 MCP、9 类 OAuth scope、授权客户端浏览器流程、工作账号体系 | 本地 MCP 63 工具/11 family 已足够且治理更贴合；云端 OAuth 与个人应用无关 | 若 Tiny-Todo 上云或开放给第三方云端 Agent，再借 OAuth/scoped token 模式 |
| 测试管理套件（用例库、模块树、测试计划/执行/报告）、项目群/Gantt/里程碑/交付物、资源管理/工时日历、ONESBI、Performance 报表、ONES Desk 工单门户/表单门户、Wiki 电子表格/思维导图/公开分享发布/空间复制 | 属于企业研发管理套件外延；与“个人本地任务 + Agent 协作”方向不符 | 只保留已验证的轻量概念：evidence 已在 run 里、Overview 只读卡片、Live/Snapshot 文档块；不扩产品边界 |
| Hosted App 商店/`.opkx` 打包/容器运行时/Hosted Storage/Object Storage、Web SDK iframe 扩展、外部插件 OAuth/JWT 完整体系 | 单机本地无需云端托管与多租户隔离；引入成本远高于收益 | 仅借清单/扩展点/幂等/签名思路做进程内受信任模块；不做外部插件市场 |
| 自动定时/后台任务式 Skills（ONES 的 auto-trigger 明确不调度）、自动化规则可视化后台、ONEScript 完整 REST/沙箱平台 | 先有真实高频需求再做；当前以 skill/pi seat 与手动触发为主 | 先做 §4.8 的事件信封 + 内置 binding + dry-run，再按需加脚本层 |

---

## 8. 开放问题

| # | 问题 | 影响 | 初步倾向 |
| --- | --- | --- | --- |
| 1 | `todo-table` 块 live 模式的数据源用什么语法：保存过滤器 id、固定任务 id 列表，还是轻量查询 DSL？ | 解析复杂度、跨设备稳定、Agent 能否读懂 | 先支持 `tasks:[id...]` + 具名 filter（项目/Tag/阶段/状态/日期）两种；DSL 后置 |
| 2 | Suspect 首期内置哪些触发关系？Memo 正文、Research 报告文件 hash、Proposal.goal、Stage 文件分别是否默认开启？ | 噪声与实现范围 | 先做 `source-memo → follow-up`、`proposal.goal → child`、`report → proposal/task` 三个；Stage 文件 hash 可选开关 |
| 3 | Skills 自建先用项目 `Skills/<name>/SKILL.md` 还是 Library 实体？是否需要在 App 外也可编辑？ | 同步、MCP 可见性、实现成本 | 先项目文件（git 可携带、Agent 可读），并支持 `enabled/auto_trigger` frontmatter；纯个人技能后续再评估 |
| 4 | 本地 scoped MCP token 是否现在需要？还是保持单 token + 机器级 tool policy？ | 安全边界与设置页复杂度 | 先保持现状，先做 `capabilities` 返回调用方 scope 语义；有外部多客户端需求再做 per-client token |
| 5 | 事件/触发层是否值得做？还是把复杂自动化交给 skill/seat？ | 架构投入、维护成本 | 只做一个内部事件信封 + 把现有“drag to Doing 自动开工”迁为内置 binding 验证；不急着开放用户规则 |
| 6 | 命名基线是否新建实体，还是复用 `ResolutionRecord.snapshot` + 现有 delta `since`？ | 迁移与 UI | 复用 `ResolutionSnapshot` 与 `deltaReview` 显式 `since`，先做“命名基线 = 一条带标签的只读快照记录”，不新增复杂版本模型 |
| 7 | Overview 卡片/来源图是否放 Project 首页还是 TaskDetail 侧栏？ | 信息密度与 400 行组件预算 | 来源图先做 TaskDetail/Proposal 内折叠面板，Project 首页只放缺口摘要卡；遵守组件体量预算 |

---

## 9. 来源清单（均为 ONES 官方文档，访问日期 2026-12-20）

**入口与文档形态**
1. [ONES Guide 总览](https://docs.ones.com/) — 产品家族（Project/Wiki/Test Management）与文档首页。
2. [llms.txt](https://docs.ones.com/llms.txt) — 机器可读索引、分片、页面数与 token 估算、多语言/多版本入口。
3. [ONES Project 产品页](https://docs.ones.com/ones-project/what-is-ones-project) — 项目/组件/Issue/工作流/需求/任务/迭代/Bug/进度/发布总览。
4. [ONES Project 产品入口](https://docs.ones.com/ones-project) / [ONES Wiki 入口](https://docs.ones.com/ones-wiki) / [ONES MCP 入口](https://docs.ones.com/ones-mcp) / [ONES Assistant 入口](https://docs.ones.com/ones-assistant-new)。

**ONES Project**
5. [Project](https://docs.ones.com/ones-project/projects) — 模板、项目复制、自定义模板、标识符。
6. [Components](https://docs.ones.com/ones-project/components) — 组件类型与增删；[Directory Component](https://docs.ones.com/ones-project/components/other-basic-functional-components/directory-component)。
7. [Issues / Issue link type](https://docs.ones.com/ones-project/issues/issue-link-type) — 关系方向、字段名、权限。
8. [Issue hierarchy](https://docs.ones.com/ones-project/issues/issue-hierarchy) — 层级定义、1:n/n:n、树与汇总。
9. [Issue status and workflow](https://docs.ones.com/ones-project/issues/issue-status-and-workflow) — 五段规则、Unmet/Met、显示条件嵌套/上限、联动深度 10。
10. [Issue approval](https://docs.ones.com/ones-project/issues/issue-approval) — 审批规则、字段锁定、变更审批、审批流。
11. [Issue layout](https://docs.ones.com/ones-project/issues/issue-layout) / [Details page configuration](https://docs.ones.com/ones-project/issues/issue-layout/details-page-configuration) / [New page configuration](https://docs.ones.com/ones-project/issues/issue-layout/new-page-configuration) / [Global and local layout](https://docs.ones.com/ones-project/issues/issue-layout/global-and-local-layout) / [Tagged fields](https://docs.ones.com/ones-project/issues/issue-layout/tagged-fields) / [Suspect trigger fields](https://docs.ones.com/ones-project/issues/issue-layout/suspect-trigger)。
12. [Issue field types](https://docs.ones.com/ones-project/issues/issues-field-types) / [Formula field](https://docs.ones.com/ones-project/issues/issues-field-types/formula-field) / [Cascade field](https://docs.ones.com/ones-project/issues/issues-field-types/cascade-field) / [External data reference field](https://docs.ones.com/ones-project/issues/issues-field-types/external-data-reference-field)。
13. [Issue suspect analysis](https://docs.ones.com/ones-project/issues/issue-suspect-link) / [Issue version](https://docs.ones.com/ones-project/issues/issue-version) / [Relationship graph](https://docs.ones.com/ones-project/issues/relationship-graph)。
14. [Issue notification](https://docs.ones.com/ones-project/issues/issue-notification) / [Issue reminder](https://docs.ones.com/ones-project/issues/issue-reminder) / [Issue permission settings](https://docs.ones.com/ones-project/issues/issue-permission-settings)。
15. [ONESQL Filter](https://docs.ones.com/ones-project/onesql-filter)。
16. [Automation overview](https://docs.ones.com/ones-project/automation-management/overview) / [Trigger event](https://docs.ones.com/ones-project/automation-management/configure-an-automation-rule/trigger-event) / [Trigger condition](https://docs.ones.com/ones-project/automation-management/configure-an-automation-rule/trigger-condition) / [Conditional branches](https://docs.ones.com/ones-project/automation-management/configure-an-automation-rule/conditional-branches) / [Link Data Objects](https://docs.ones.com/ones-project/automation-management/configure-an-automation-rule/link-data-objects) / [Actions](https://docs.ones.com/ones-project/automation-management/configure-an-automation-rule/actions) / [Run history](https://docs.ones.com/ones-project/automation-management/query-the-running-history)。
17. [Issue Baseline Management](https://docs.ones.com/ones-project/other-practices/baseline-management) / [Issue Baseline Component](https://docs.ones.com/ones-project/components/other-basic-functional-components/baseline-component)。
18. [Traceability Matrix](https://docs.ones.com/ones-project/components/other-basic-functional-components/traceability-matrix) / [Filter Component](https://docs.ones.com/ones-project/components/other-basic-functional-components/filter-component) / [Project Overview Component](https://docs.ones.com/ones-project/components/other-basic-functional-components/project-overview-component) / [Report Component](https://docs.ones.com/ones-project/components/other-basic-functional-components/report-component)。
19. [What is Test Management?](https://docs.ones.com/ones-project/test-management/what-is-test-management) / [Test cases](https://docs.ones.com/ones-project/test-management/test-cases) / [Test case field](https://docs.ones.com/ones-project/test-management/test-cases/test-case-field) / [Test plan and execution](https://docs.ones.com/ones-project/test-management/test-plan-and-execution) / [Test reports](https://docs.ones.com/ones-project/test-management/test-reports)。
20. [Program management](https://docs.ones.com/ones-project/program-management/what-is-program-management) / [Resource management](https://docs.ones.com/ones-project/resource-management/overview) / [Resource planning](https://docs.ones.com/ones-project/resource-management/resource-planning) / [Progress tracking](https://docs.ones.com/ones-project/resource-management/progress-tracking) / [Worklog management](https://docs.ones.com/ones-project/other-practices/worklog-management) / [Worklog settings](https://docs.ones.com/ones-project/other-practices/worklog-management/worklog-settings) / [Dashboard](https://docs.ones.com/ones-project/performance-management/dashboard) / [Widget](https://docs.ones.com/ones-project/performance-management/widget)。
21. [Product Management](https://docs.ones.com/ones-project/other-practices/product-management) / [Version Management](https://docs.ones.com/ones-project/other-practices/version-management)。

**ONES Wiki**
22. [What is ONES Wiki?](https://docs.ones.com/ones-wiki/what-is-ones-wiki) / [Spaces](https://docs.ones.com/ones-wiki/spaces) / [Pages](https://docs.ones.com/ones-wiki/pages) / [Wiki Homepage](https://docs.ones.com/ones-wiki/wiki-homepage)。
23. [Page approval](https://docs.ones.com/ones-wiki/pages/page-approval) / [Publish pages](https://docs.ones.com/ones-wiki/pages/publish-pages) / [Archive pages](https://docs.ones.com/ones-wiki/pages/archive-pages) / [Link with other products](https://docs.ones.com/ones-wiki/link-with-other-products)。
24. [Insert an issue](https://docs.ones.com/ones-wiki/pages/edit-and-manage-collaborative-pages/insert-an-issue) / [Insert an issue table](https://docs.ones.com/ones-wiki/pages/edit-and-manage-collaborative-pages/insert-an-issue-table) / [Insert status](https://docs.ones.com/ones-wiki/pages/edit-and-manage-collaborative-pages/insert-status)。

**ONES Assistant 与 Skills**
25. [ONES Assistant](https://docs.ones.com/ones-assistant-new) / [Quick Start](https://docs.ones.com/ones-assistant-new/quick-start) / [Use skills](https://docs.ones.com/ones-assistant-new/skill)。
26. [Intelligent Conversation and Context Awareness](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/chat-and-context-awareness) / [Context Scope Insertion](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/introducing-context-scope) / [Issue Creation and Management](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/issue-creation-and-management) / [Notification Summaries](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/notification-summaries) / [Data Query and Analysis](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/data-query-and-analysis) / [ONES Wiki Q&A](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/ones-wiki-q-and-a) / [Web Search](https://docs.ones.com/ones-assistant-new/ai-core-capabilities/web-search)。
27. [Model Configuration](https://docs.ones.com/ones-assistant-new/configuration-and-management/model-configuration) / [Feature Configuration](https://docs.ones.com/ones-assistant-new/configuration-and-management/feature-configuration) / [Usage and Permission](https://docs.ones.com/ones-assistant-new/configuration-and-management/usage-statistics-and-permission-management) / [AI Usage FAQ](https://docs.ones.com/ones-assistant-new/faq/usage-faq) / [MCP Integration FAQ](https://docs.ones.com/ones-assistant-new/faq/mcp-integration-faq)。

**ONES MCP**
28. [ONES MCP Overview](https://docs.ones.com/ones-mcp/mcp-service-overview) — 60+ 工具表、9 类授权 scope、客户端管理与撤销。
29. [MCP Use cases](https://docs.ones.com/ones-mcp/mcp-use-cases) — 六个用例与工具序列。
30. [IDE Integration Setup and Usage](https://docs.ones.com/ones-mcp/ide-integration-setup-and-usage)。

**Developer / 开放平台**
31. [Getting Started](https://docs.ones.com/developer/guide/getting-started) / [Access Open API](https://docs.ones.com/developer/guide/getting-started/app-oauth) / [Subscribe to Events](https://docs.ones.com/developer/guide/getting-started/app-events) / [Use Extensions](https://docs.ones.com/developer/guide/getting-started/app-extensions) / [Use Web SDK](https://docs.ones.com/developer/guide/getting-started/app-websdk)。
32. [App Lifecycle](https://docs.ones.com/developer/guide/advanced/app-lifecycle) / [App Security](https://docs.ones.com/developer/guide/advanced/app-security) / [Hosted App Manifest](https://docs.ones.com/developer/guide/advanced/ones-hosted-app/manifest) / [Hosted App Storage](https://docs.ones.com/developer/guide/advanced/ones-hosted-app/storage)。
33. [Events](https://docs.ones.com/developer/abilities/events) / [Change issue status](https://docs.ones.com/developer/abilities/events/project/issue/issue-status-changed) / [Change Wiki Page](https://docs.ones.com/developer/abilities/events/wiki/page/page-common)。
34. [Workflow extensions](https://docs.ones.com/developer/abilities/extensions/workflow) / [Form Custom Control](https://docs.ones.com/developer/abilities/extensions/form-control) / [Approval Process Handler](https://docs.ones.com/developer/abilities/extensions/approval-process-handler) / [Manhour Validator](https://docs.ones.com/developer/abilities/extensions/manhour-validator) / [App Setting Pages](https://docs.ones.com/developer/abilities/extensions/app-setting-pages)。
35. [Credential Management](https://docs.ones.com/developer/openapi/auth/credential-types) / [Scopes](https://docs.ones.com/developer/openapi/auth/scope) / [App Identity Delegation](https://docs.ones.com/developer/openapi/auth/app-identity-delegation) / [Personal API keys](https://docs.ones.com/developer/openapi/auth/personal-api-keys) / [OpenAPI About](https://docs.ones.com/developer/openapi)。

**DevOps / Desk / ONEScript / ONESBI / 其他**
36. [Code Integration](https://docs.ones.com/ones-devops/code-integration) / [GitHub & Public GitLab](https://docs.ones.com/ones-devops/code-integration/github-and-public-gitlab) / [Pipeline Integration](https://docs.ones.com/ones-devops/pipeline-integration)。
37. [ONES Desk](https://docs.ones.com/ones-desk/ones-desk) / [Configure a form](https://docs.ones.com/ones-desk/configure-a-form) / [Handle tickets](https://docs.ones.com/ones-desk/handle-tickets) / [Ticket escalation](https://docs.ones.com/ones-desk/ticket-escalation)。
38. [ONEScript Get started](https://docs.ones.com/onescript/get-started)。
39. [ONESBI Get started](https://docs.ones.com/onesbi/get-started) / [ONESBI Reports and Charts](https://docs.ones.com/onesbi/reports)。
40. [Integrations](https://docs.ones.com/integrations)；Release Notes：[6.42.0](https://docs.ones.com/release-notes/6.42.0-release-notes)、[6.20.1](https://docs.ones.com/release-notes/6.20.1-release-notes)、[6.93.2](https://docs.ones.com/release-notes/6.93.2-release-notes)、[7.19.0](https://docs.ones.com/release-notes/7.19.0-release-notes)、[7.23.0](https://docs.ones.com/release-notes/7.23.0-release-notes)、[7.30.0](https://docs.ones.com/release-notes/7.30.0-release-notes)、[7.32.0](https://docs.ones.com/release-notes/7.32.0-release-notes)、[7.44.0](https://docs.ones.com/release-notes/7.44.0-release-notes)、[7.79.0](https://docs.ones.com/release-notes/7.79.0-release-notes)、[7.80.0](https://docs.ones.com/release-notes/7.80.0-release-notes)。

> 备注：以上均为 ONES 官方英文文档（Cloud 版为主）在 2026-12-20 的可访问内容；部分能力在不同版本/套餐/部署形态下可用性不同（文档多处标注版本要求如 v7.1.0 / v7.2.0 / v7.7.0 / v7.22.0 / On-Premises 专属等），本报告只提炼机制与设计思路，不构成对套餐功能的承诺。Tiny-Todo 相关文件均为当前仓库路径，建议部分为调研推论，未实施。
