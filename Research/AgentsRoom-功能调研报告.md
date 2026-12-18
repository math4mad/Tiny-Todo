# AgentsRoom App 功能调研报告

> 关联任务：`tiny-todo://projects/tinytodo/tasks/task_53757fe7bbad`（调研 AgentsRoom app 功能）
> 调研对象：AgentsRoom 桌面端（`/Applications/AgentsRoom.app`，Electron）＋ 官方文档 `https://agentsroom.dev/docs`（290 页知识库）
> 调研方式：官方文档逐页抽取 ＋ 本机桌面端 computer use 观察（中文界面，Accessibility 树 + 截图；核对了首页、资源库分组、技能/工具包/待办入口、设置页）
> 对照基线：Tiny-Todo 当前实现（`src/shared/types.ts`、`docs/for-agents.md`、[`Research/人类信箱调研报告.md`](./人类信箱调研报告.md)、[`Stage/Stage73.md`](../Stage/Stage73.md)、[`Stage/Stage77.md`](../Stage/Stage77.md)）
> 结论先行：**AgentsRoom 是「多 CLI、多 agent 的项目控制台」，Tiny-Todo 是「单人本地任务管理 + 可选 pi 协作层」。它最值得借鉴的不是庞大的功能清单，而是四套工程化的“资源治理”思路：作用域阶梯（scope ladder）、引用式工具包（Toolkit）、MCP 工具裁剪/描述重写、以及“证据→人决策”的闭合（Structured Questions / 决议 / 测试卡 Send to agent）。团队共享、远程 SSH/DB 连接、多机 fleet、多 provider 编排、约 130+ 个 MCP 工具全量照搬，都会直接违背 Stage 73「收缩 Agent Harness 为 pi-only、聚焦任务管理」的方向，不建议引入。**

---

## 一、六个着重点的一句话结论

| # | 着重点 | 结论 | 取舍建议 |
| --- | --- | --- | --- |
| 1 | 资源部分的处理 | AgentsRoom 把资源做成「账号 → 文件夹 → 项目 → 保存的 agent → 工单」五级作用域、按知识向下累积/按连接向上收窄的运行时能力库；Tiny-Todo 目前是单库共享的任务域数据 + 外部技能引用（`SkillLink`），没有独立的 prompt/命令/连接/工具包实体 | **借“作用域 + 引用 + 生效预览”的模型**；不建五层目录，先在现有全局/项目两级上补轻量作用域说明与包复用 |
| 2 | AgentsRoom MCP | 本机共享工具进程 + 按 CLI 写配置 + 每会话 token；工具按家族可开关、描述可重写；读缓存和离线拒绝有明确策略；工具面高达 130+ 个 | **借治理机制**：工具开关/只读标注、描述重写、`capabilities` 自检、长任务异步轮询与 stale 约定；不扩成上百个工具，共享进程多此一举（Tiny-Todo 已是单一后端 MCP） |
| 3 | ACP agents 的实现 | ACP 是无终端界面的 agent（如 DeepSeek Harness）；AgentsRoom 不改 agent 本身，在“agent 的终端里”跑一层 ACP bridge，把回答、工具调用、权限提问显示到终端，并接入 Working/Done、手机、团队、backlog、agent mail 与 MCP 工具 | **不照搬**。Tiny-Todo 已 pi-only（Stage 73），再自建 ACP 桥只会重新长出一个 Agent Harness；只需保留其状态语义：外部 agent 的“等待输入/权限”应成为人类待决项，而不是自己造协议 |
| 4 | Unit Tests Card | 右侧 Tests 面板自动发现 Vitest/Jest/pytest/PHPUnit/.NET 套件，实时树形结果，点 `file:line` 跳转；失败可 **Send to an agent**（放入输入框不自动发送，并附“不得通过禁用/跳过/删除测试来修复”）；MCP 有 `tests_results` / `tests_run` | **借“证据呈现 + 失败交回 agent”的交互**；不照搬内置 runner/发现器。Tiny-Todo 已有 `AgentRun.verification` 只存证据元数据（命令/退出码/测试计数/diff），保持“证据不是第二份存储” |
| 5 | Todo list | 账号级个人清单，Today/Tomorrow/Later 三个**标签**（不按日期自动迁移），**agent 永不启动它**，与项目账本（backlog）严格分账；支持语音/文字、发送给当前聚焦 agent、离线手机队列 | **不新增第二套待办实体**。Tiny-Todo 的任务模型已经比它强（项目/标签/日程桶/截止/重复/checklist/验收）；只借“轻量捕获 + 长文本拆短标题 + 发给聚焦 agent”的姿态，融进现有 Inbox/Today 与助理 |
| 6 | 其他值得注意 | Backlog 看板与 epics、Structured Questions/Decisions/Needs Input、Project Memory、Teams 画布、Worktrees、Workspaces（mission）、Local Status API、Feature switches、Local mode/私有存储、Triggers、Agent Mail、Browser QA 等 | 只取符合“个人任务 OS”的：**结构化提问/决议、项目知识镜像、只读状态 API、feature flag、轻量 worktree、项目 mission**；团队画布、多机 fleet、配额规则、浏览器 QA、社区目录明确不做 |

> 建议落地顺序见 [第九章](#九对-tiny-todo-的分阶段建议)。所有建议均以“不改库结构”或“加派生只读视图/可选实体”为先。

---

## 二、AgentsRoom 是什么（定位与体量差）

从桌面端中文界面与文档可见，产品围绕“代码项目 + 多 agent 控制台”组织：

- 左侧主导航：**主页 / 助理 / 对话**，下面是**代码项目**、**助理**、**对话**三组入口；资源库分组（文档、技能、提示词、工具包、数据库、密钥、命令、连接等）与状态栏「待办」chip、右侧「测试」面板等。
- 一个项目对应一个仓库或一个“工作区”（无仓库时填 name + mission）；一个项目可同时开多个 CLI agent（Claude Code、Codex、Copilot、OpenCode、Qwen、Kiro、oh-my-pi、Custom CLI、ACP agent 等），每个 agent 有独立终端、状态、权限、技能、记忆、MCP 工具。
- 账号同步：项目、backlog 工单、memory、技能库、工具包、团队等通过账号在桌面/手机/其他机器同步；凭据走本机 vault 与端到端加密；另有 local mode 离线模式。

与 Tiny-Todo 的体量差：

| 维度 | AgentsRoom | Tiny-Todo 现状 |
| --- | --- | --- |
| 核心 | 多 agent、多 CLI 的项目控制台 | 个人任务管理 + 可选 pi 协作层 |
| 数据 | 账号/文件夹/项目/agent/工单多作用域 + 云端同步 | 单文件 `Library`（version 16）整库同步到其他设备（当前为 Tailscale peer sync；代码注释说明 iCloud Drive 已移除） |
| Agent | 多 provider、多账号、可保存 agent、团队流水线、远程 SSH offload、手机 | Stage 73 已收缩为 pi-only + 全局助理；外部经 MCP/卡片协作 |
| 资源 | 技能/提示词/记忆/工具包/模板/连接/MCP servers 多套实体 | 任务/备忘录/提案/标签/技能挂载 `SkillLink`/链接等；没有独立 prompt、command、connection、toolkit 实体 |
| 协作 | 团队共享库、社区目录、agent 间通信、团队画布 | 单人本地；人类信箱「待决」队列 + 决议留痕（Stage 77） |

---

## 三、资源体系：AgentsRoom 的处理方式与对照

### 3.1 AgentsRoom 的资源地图

**（1）作用域阶梯（scope ladder）**

AgentsRoom 把“agent 知道什么”和“agent 能碰什么”放在一条从宽到窄的阶梯上：

```
账号 account（所有项目/设备）
  └─ 文件夹 folder（通常是一个客户/雇主；可嵌套，子文件夹覆盖父级，技能/记忆累积）
       └─ 项目 project（一个仓库；随 git 仓库共享）
            └─ 保存的 agent（个人可复用配置）
                 └─ 工单 ticket（单次任务的技能 Merge/Replace 等）
```

- **知识向下累积**：项目里的 agent 依次读到账号 → 文件夹（含祖先）→ 项目 → agent 的建议/记忆；项目的 `defaultSkillIds` 是基线，文件夹 zone skills 逐层叠加，agent 的 Default skills 再叠加，工单可只对本次用 `Merge`（合并）或 `Replace`（替换）。
- **连接反向收窄**：SSH/数据库/dev commands 连接按 family 授权；某个 agent 只要 pin 了 ≥1 个连接，该家族就变成白名单，列表工具只返回被授权的，动作工具拒绝其他（`scopeNote` 提示已收窄）。
- 每类资源的作用域并不相同：技能到 ticket 级；prompt 只有账号/项目；memory 到 agent 级（agent 有独立“笔记本”）；env/CLI options/MCP servers 到 Settings/folder/project/agent 四级；SSH/DB/命令到账号/项目且可按 agent 限制；team 到账号/folder/project。

**（2）资源类型一览**

| 资源 | 作用域 | 关键机制 |
| --- | --- | --- |
| **Skills 技能库** | 账号 / 文件夹 / 项目 / agent / 工单 | `SKILL.md`＝name + “Use when…” description + markdown 正文；按需加载；`skillsDelivery` 可选 `Prompt text and native skills`（默认）/ `Native skills only`（仅 Claude Code、Antigravity、oh-my-pi，会话目录 `~/.agentsroom/session-skills/<agent>/`）/ `Prompt text only`；Import from disk 扫描 `.claude/skills`、`.agents/skills`、`.omp/skills`、`.cursor/rules`、`.windsurf/rules` 及 home（默认不勾选）；可导出到 Claude/Cursor/Windsurf/Codex/Aider/markdown；History 最近 50 版可恢复；Git source 浅克隆到 `~/.agentsroom/skill-sources/`，支持 Update available / Update all / 约每 10 分钟 Auto-update；bundle 上限 200 文件、单文件 2MB、合计 5MB 文本；库记录 14MB 上限 |
| **Prompts 提示词库** | 账号（全局）/ 项目（随仓库同步）/ personal 私有 | 文件夹 + 标签；composer 触发键（`/ $ @` 可配）补全；Save 草稿为 prompt；键盘快捷键粘贴不发送；**Send** 直接发给当前打开 terminal 的 agent；Linked prompts / reference token 延迟引用；Community 标签页；项目与全局可互复制/搜索 |
| **Project memory 项目记忆** | 项目 / 文件夹 zone / Global / agent 笔记本 | markdown 笔记，根目录 `features/` 与 `global/`，`[[wiki-links]]`；**镜像成项目内只读文件**供 agent grep；读写由 agent 执行（`memory_*`）；“Memorize now”/关闭时 Memorize 弹窗（<10 分钟与 quick agent 不问）；Note 更新为 update-or-create；可在 Changes 的 Non-code changes 看到；支持 Obsidian 导入/同步、Import from project |
| **Toolkits 工具包** | 账号级，按**引用**挂到 agent / 工单 / 团队步骤 / 项目 / 文件夹 | 把 skills + 保存的 SSH/DB/dev commands + MCP servers + env vars 打成一个可复用包；编辑工具包会影响所有引用者（下次启动生效）；移除 MCP server 保存前有 **Before you save** 影响面预览（列出会失去访问的 agents/teams，以及仍经其他 toolkit 保留者）；`memoryMode`（off/read/write）独立于 persona/tools，可按 agent 与 ticket 设置；`{{secret:NAME}}` 引用 Secret Manager；限制 20 个/层、200 个/账号 |
| **Agent templates（Your agents）** | 账号级 | 保存完整 agent 配置：角色/专长、provider、variant/model、CLI 账号 pin、system prompt、权限模式、默认 skills/connections、颜色、capabilities、CLI options、env、MCP servers、personal 标记、worktree mode；文件夹/分类带颜色图标；添加时复制配置；不保存绝对路径与团队权限；与社区发布 personas（My agents）区分 |
| **MCP servers** | Settings / 文件夹 / 项目 / agent 四层合并 | 用户自己的 `mcpServers` JSON 声明一次；窄层覆盖宽层、可逐层 switch off；catalog 约 50 个热门服务带 OAuth/API token 引导；From my projects 扫描已有项目/CLI 配置；Paste JSON；OAuth 由 app 代管、token 存本机 vault，Synced passwords 端到端同步 |
| **Connections（SSH / DB / dev commands / Kube）** | 账号 / 项目，可按 agent 白名单 | SSH 可导入 `~/.ssh/config`、jump host、内建终端、AWS SSM/WinRM/WSL，agents 可 offload 到远程 host；DB 支持 MySQL/MariaDB/PostgreSQL/SQL Server/MongoDB/SQLite/BigQuery，schema 树、保存查询，默认只读、写默认关闭、production 需输入库名确认，`db_query` 即使人对库可写也拒写；dev commands 支持 Process/Snippet、文件夹、一键 Start/Restart、AI 自动发现约 15s、分屏、独立窗口、手机启动；`kube_*` 为 K8s 连接 |
| **Team shared library** | 团队 | 项目级 dev commands / SSH / DB / prompts / skills 一键 **Share with my team** 发布为**独立副本**；密码/口令/私钥/token 一律剥离，成员首次用时输入自己的凭据存本机 vault；成员从 Settings > Account > Team library 导入；应用内聊天可拖拽单个资源（最多 6 个）发卡片让对方一键 Import |
| **Todo list** | 账号级个人 | 与项目 backlog 分开的个人清单（见第七章） |
| **Community catalog** | 账号 | 技能/agent 模板/工具包等社区目录，需登录 + 人工审核；另有 Library Curator 等账号侧功能 |

**（3）数据与隐私边界**：本机/云分段，隐私开关；Local mode 让整个应用无网工作；On this computer only 为加密本地私有存储；账号可导出/删除数据。凭据不随库/模板/共享库扩散，只留本机 vault，共享时剥离。

### 3.2 与 Tiny-Todo 逐项对照

| 资源/能力 | AgentsRoom | Tiny-Todo 现状（代码事实） | 差距判断 |
| --- | --- | --- | --- |
| 数据容器 | 多作用域同步 + 本地私有/离线模式 | 单个 `Library`（`tasks/memos/projects/areas/tags/proposals/skillLinks/linkCategories/links/agentRuns/resolutions`），整库同步 | Tiny-Todo 更简单、单人友好；缺“仅本机、不进库”的资源层（目前靠 `.env` 约定，库内不得出现密钥） |
| 技能 | SKILL.md 正文可存库，分层叠加、import/export、版本、git 源、投递模式 | `SkillLink` 只存外部 SKILL-ROUTE 目录的 `skillId/projectId/note/order`，**不持久化正文**；只有“挂到项目”一层 | 方向不同：Tiny-Todo 是有意引用外部目录避免把技能正文塞进同步库。缺口是**项目/任务/提案级的分层与“合并/替换”语义**、以及投递方式选择；无需照搬 import 扫描器与 git 源 |
| 提示词 | 账号/项目库 + composer 触发 + Send 到 agent | 无独立实体；提示词散落在 `docs/`、`Stage/`、各任务/提案 memo、`AGENTS.md` 与代码内常量 | 有真实缺口：常用指令没有可检索、可复用的库；但应借“项目内 markdown 即库”的低成本方式，不新增同步实体 |
| 项目记忆 | 结构化 wiki 笔记 + 只读文件镜像 + 多层 notebook | 项目的 `Research/`、`Stage/`、`AGENTS.md`、`Project.notes`、任务/提案 memo；`get_alignment` 读置顶 GLOSSARY/ADR/Open Questions | Tiny-Todo 已用“仓库文件 + memo”形成事实上的项目记忆；缺统一的检索/索引入口与只读镜像约定；不要新增第二份笔记数据库 |
| 工具包/预设 | Toolkit 引用包 + 影响面预览 + 包级 memoryMode | 无；技能以 `SkillLink` 逐个挂项目；agent 配置只有全局 pi 设置 | 可借“引用式预设包 + 修改前影响面预览”的模式；Tiny-Todo 当前最接近的场景是“技能/链接挂载”与“任务模板”，但复杂度应大幅收缩 |
| Agent 模板 | 账号级完整配置复制 | Stage 73 后仅全局 pi；没有 per-agent 模板 | 不需要；最多把 pi 的提示词/技能偏好做成可切换预设 |
| 连接资源（SSH/DB/命令） | 一整套连接管理、远程 offload、隧道、只读 SQL | 无；后端只读封装过 T3 MCP（Stage 72），MCP 服务由本机提供 | 不需要。引入连接层会把个人任务工具变成运维控制台 |
| 团队共享 | 团队库独立副本 + 去密导入 | 无团队概念，设备间同步同一份库 | 不需要（单人产品） |
| 作用域表达 | 设置/资源处处带 scope，解释弹窗 | 设置已有 `ScopeBadge` / `ScopeExplain` 概念（`src/components/settings/ScopeBadge.tsx`），但资源本身无 scope | 可把已有 scope 解释组件复用到任务/技能/备忘的“生效范围”提示 |
| 凭据/密钥 | Secret Manager、vault、`{{secret:NAME}}`、同步密码 E2E | 只存 `apiKeyEnv` 变量名，后端从本机 `.env` 读取并只回报是否命中；同步库内不得有字面密钥（T3Code 采纳建议的硬约束） | 保持现有边界即可；若做 Toolkit，也只能存“变量名/引用”，不能存值 |

### 3.3 类似点

1. **都以 markdown/纯文本为核心内容载体**：AgentsRoom 的 SKILL.md、prompt、memory note、agent system prompt 都是文本；Tiny-Todo 的任务 notes、memo、Research/Stage 文档也是文本。两边的资源都能被 git 或人直接读写。
2. **都区分“库内数据”与“外部能力”**：AgentsRoom 的连接/密钥留本机 vault、OAuth 不写项目；Tiny-Todo 的技能正文留在外部目录、只存 `SkillLink`，密钥只留 `.env`。这是同一条安全直觉。
3. **都做作用域与最小惊讶**：AgentsRoom 用累积/覆盖规则并显式解释；Tiny-Todo 在设置里已有 scope 标注与解释、项目标签页用 `tiny-todo://projects/<key>/<tab>` 稳定寻址，提案/任务/memo 都有稳定 URI 可被 MCP 与页面双向引用。
4. **都在把“上下文”做成可治理对象**：AgentsRoom 有工具开关/技能 deivery/上下文占用 `agents_context`；Tiny-Todo 有 `get_alignment` 门禁、证据义务 `RunVerification`、人类信箱待决队列。

### 3.4 关键不同点

1. **资源是运行时能力 vs 任务是第一公民**：AgentsRoom 的资源最终都服务于“启动一个 agent 时注入什么上下文/工具/连接”；Tiny-Todo 的资源是“人如何组织任务与决策”，Agent 只是执行者。照搬资源类型会本末倒置。
2. **多用户/团队/账号同步 vs 单人/单库/设备同步**：AgentsRoom 必须在每个资源上记录作用域、共享副本、去密、权限；Tiny-Todo 同步的是同一份 `Library`，加作用域字段反而增加合并复杂度。
3. **云目录与外部生态 vs 本地可离线**：AgentsRoom 大量功能依赖登录与云端（技能社区、团队库、catalog、OAuth、fleet、手机）；Tiny-Todo 的价值在本地优先、可离线、无外部服务也能用。
4. **Agent Harness 的深度 vs 有意收缩**：AgentsRoom 有 7+ CLI 适配、ACP/Terminal 双协议、多 provider、多账号、worktree、远程主机；Tiny-Todo 在 Stage 73 明确收缩为 pi-only。任何把 ACP、连接层、多 provider 带回来的方案都应默认拒绝。

### 3.5 可借鉴处（资源部分）

| 优先级 | 借鉴点 | 在 Tiny-Todo 的最小落法 |
| --- | --- | --- |
| **P0（不改库结构）** | **“生效范围”可见** | 复用 `ScopeBadge` / `ScopeExplain`，对技能挂载、项目笔记、pi 配置显示“哪里生效/谁会读到”，避免用户以为绑定是全局或仅当前任务 |
| **P0** | **外部技能分层 + 任务级覆盖** | 在现有 `SkillLink` 上支持“项目基线 / 提案或任务级追加（Merge/Replace）”的派生逻辑；正文仍留在外部目录，不改 `SkillLink` 为全文存储 |
| **P1** | **引用式预设包（Toolkit-lite）** | 新增轻量 `TaskPreset`（名字 + 引用的一组 skillId + 提示词片段 + 备注），挂到项目或任务；保存/修改前展示“会影响哪些任务/提案”的引用列表（影响面预览）。不做 SSH/DB/命令 |
| **P1** | **项目知识索引而非新知识库** | 项目页把 `Research/*.md`、`Stage/*.md`、置顶 memo、`AGENTS.md` 聚合成只读目录/搜索（复用文档解析与 `tiny-todo://` 链接）；仍以仓库文件为唯一事实源 |
| **P1** | **Prompt 片段库 = 仓库内 markdown 约定** | 约定 `prompts/*.md` 或复用 memo 作为可复制/可插入的指令片段，在任务/提案编辑器与助理输入里提供 slash/`@` 插入；不新增同步实体，不向 agent 自动发送 |
| **P2** | **技能投递方式** | 给 pi 的技能加载区分“提示词文本 / 原生技能（若 pi 支持）/ 仅引用”；先确认 pi 实际能力再决定，不预先抽象多 CLI |
| **P2** | **Agent 模板（限一个）** | 若未来 pi 支持多套角色，可把“全局 pi 配置”做成可命名的少量预设；不保存绝对路径，不做账号级跨设备模板 |
| **不做** | 五层文件夹、团队共享库、连接/密钥库、社区目录、Obsidian 同步、import 扫描器、Kube/SSH/DB | 与单人本地任务管理无关，或与 Stage 73 冲突 |

---

## 四、AgentsRoom MCP 的特点与借鉴

### 4.1 架构与接入

- **工具面**：文档中可点名的 MCP 工具约 130 个（按 20 多个家族组织）。家族包括：Capabilities、Backlog（工单/列/评论/依赖/验收）、Terminal commands、Libraries & memory（prompts/skills/memory）、Agents（`agents_list/get/save/spawn/close/delete/recover/restart/rename` 等）、Agent Mail、Delegation ledger（assignments）、Agent catalog/custom agents、Teams、Triggers、Ideas、Connections（ssh/db/kube/secrets_list 仅名字）、Keep awake、Quota rules、Settings（global/project/folder/agent scope）、Workspaces、Project setup、Product knowledge、Git（`git_set_commit_message` 一次写一次提交）、Phone（`notify_user`）、Team Chat bridge、View present（`view_present` 展示页面）、Clock（`clock_get` 默认关）、Account/support（用量、项目统计、`report_issue`）、Changelog/Board、Browser/QA。
- **接入方式**：每个 CLI 用自己的配置格式在启动时写入 AgentsRoom 的工具声明（Claude Code/Copilot 等读 `.mcp.json`；Codex 用生成的 `CODEX_HOME`；Cursor 写 `.cursor/mcp.json`；Qwen `.qwen/settings.json`；Kiro `.kiro/settings/mcp.json`；等等）。`mcpTransport` 默认 **Shared**：桌面端一个本机 127.0.0.1 共享进程服务所有 agent，每个 console 用**自己的会话 token** 鉴权；也可切 **Per agent**（每 agent 各自进程）。机器没装 Node 或版本过旧时，用 app 内置 Node 引擎运行，无需安装。
- **不污染项目**：`preserveMcpJson`（“Leave this project's .mcp.json untouched”）让项目自己的 `.mcp.json` 不被改写、也不加入 `.gitignore`，而通过启动命令把工具交给 agent。
- **可裁剪**：Settings > **AgentsRoom tools** 有总开关和每个 family/单工具开关，folder/project/agent 可覆盖；关闭的工具**根本不向 agent 列出**，相关启动提示词也移除；还能重写任意工具的描述（`mcpToolToggles` / `mcpToolDescriptions`），用来节省上下文或防误用。
- **启动提示词**：agent 启动时被明确告知工具清单、读写礼仪（读不必确认；写要遵守请求礼仪；删除需点名；越权/要密码应拒绝）、工具名前缀等。
- **失败与离线语义**：账号会话过期时本地直接拒绝（“signed out or expired”），不重试、不产生网络请求；服务端慢/不可达时，`backlog_list/get/comments/internal_comments` 和 `memory_list/get` 返回 12 小时内的最后好副本并标 `stale: true`；内部评论/追加记忆可在 console 内排队重发（最多 30 分钟/20 次写），其余写不排队。
- **上下文可观测**：`agents_context` 返回调用者（或同 checkout 队友）真实上下文占用（tokens、窗口、百分比、目标上限），CLI 给不出可靠数字时明确返回 `unknown` 和原因；`capabilities_get` 可回答“这个连接器有哪些工具家族、读写/破坏性标注、哪些加载了/为什么没加载”。
- **跨项目寻址**：`projects_list` 返回账号下所有项目（本机已开的在前并标 `openHere`）；读工具可带 `project` 参数看兄弟项目，重名会被拒绝（除非只有一个在本机打开）；`projects_open` 可接管远程已存在的文件夹；`workspaces` 支持无仓库项目（name + mission + agent）。
- **长任务与外部集成**：终端命令可 propose/run/output/stop；`tests_run` 长任务先返回 `finished:false` 再轮询 `tests_results`；`teams_*` 支持增量 patch 与 `team_complete_step needsInput` 暂停问题。

### 4.2 对 Tiny-Todo MCP 的对照

Tiny-Todo 当前 MCP（`backend/mcp.ts` + `backend/mcp/tools/*`，约 51 个工具）特点：

- 单一后端进程直接挂载 `/mcp`（streamable HTTP + SSE），带 Bearer token；写入走与页面相同的写队列，逐项与磁盘合并后推回页面 `sync:remote`，**单一事实源**，无独立共享 host 概念。
- 工具域紧扣任务模型：任务 CRUD/移动、项目/标签、提案、memo、技能挂载、链接、运行证据 `record_verification`/`list_runs`/`get_run`、决议 `list_resolutions`、对齐 `get_alignment`、黑板（Blackboard 协作）与 `seat_send`。
- 有一套“契约式”工作流：阶段 ① 的置顶 GLOSSARY/ADR/Open Questions 写回，阶段 ② 只读 `get_alignment`；提案可收尾折叠；人类信箱决定写 `ResolutionRecord`。
- 文档（`docs/for-agents.md`）已经明确“项目 key / URI 寻址”、`ensure_project` 幂等、写标准。

差距与可借点：

| 维度 | AgentsRoom | Tiny-Todo 现状 | 建议 |
| --- | --- | --- | --- |
| 工具开关/上下文预算 | 每 family/单工具开关 + 描述重写 + 四层覆盖 | 无；51 个工具全部暴露给接入的 agent | **P0**：设置里加工具家族开关与可重写描述；被关的工具不出现在 `tools/list`，说明从 prompt/文档隐藏。初期至少按“读/写/黑板/对齐/运维”分组 |
| 自检与能力发现 | `capabilities_get` | 有 `/health`、`schema` 版本 | **P1**：加一个 `capabilities`/`server_info` 类只读工具（版本、schema、可用家族、只读/写标注、长任务支持），让外部 agent 少猜 |
| 只读/写/破坏性标注 | 工具目录带 read/write/destructive 标记 | `list_resolutions` 等只读，但未在协议层显式标注 | 在工具描述与 `capabilities` 里显式标注；删除类要求点名（与 AgentsRoom 礼仪一致）已在 `delete_*` 语义里体现，补文档约束 |
| 离线/过期语义 | 12h 只读缓存 + `stale`；会话过期本地拒绝不重试 | 本机服务，无云端会话；健康检查、写队列 | 无需缓存层；保持“服务不可达快速失败”，不要发明假离线数据 |
| 长任务异步 | `tests_run` 先返回 `finished:false` 再 poll | 运行由页面触发，MCP 记录证据 | 若未来 MCP 触发运行/批量操作，采用相同 `finished:false + waitSec` 约定，不阻塞单次请求 |
| 共享工具进程 | 桌面级共享 HTTP host + 每会话 token | 已是 app 内单一 MCP server | **不适用，勿加** |
| 配置写入隔离 | `preserveMcpJson` 等 | 由各客户端自行接入 `mcp.json` | 可参考其“工具接入文档”写法，把“复制配置”做成一键（已有 `mcpStatus`/设置页可强化） |
| 跨项目 | `project` 参数、`openHere`、同名拒绝 | URI/项目 key 寻址已稳定；`list_tasks` 可按 project | 已够用；可在工具结果中返回 `tiny-todo://` 深链（已有）并补充 `open_here`/当前项目提示 |
| 工具数量 | 130+，覆盖团队/远程/运维 | 51 个，边界清晰 | **P0 约束：工具数封顶/按域开关**；借鉴的是治理，不是规模 |

**借鉴清单（MCP）**

- **P0**：`mcpToolToggles` 式开关（全局 + 可选项目覆盖）、工具描述可重写、给每个工具标 read/write/destructive、补一份“面向 agent 的调用礼仪”到 tool descriptions（读不确认、写按请求、删除点名）。
- **P1**：`capabilities` 自检工具；长任务 `finished:false` 轮询约定（用于任何未来异步工具）；设置页的 MCP 接入说明按客户端给出一键配置片段（参考其按 CLI 生成配置的做法，但保持轻量）。
- **不做**：共享 host 进程、每会话 token（Tiny-Todo MCP 本身就在 app 内，已有 Bearer）；150 工具式铺开；远程 SSH 安装工具；产品知识/更新日志/社区板工具；跨项目写。

---

## 五、ACP agents 的实现方式

### 5.1 它解决什么问题

ACP（Agent Client Protocol）agent 是**没有终端交互界面**的 agent（官方例子：DeepSeek Harness）。它们不提供一个可以直接 `claude`/`codex` 那样对话的 TUI，而是作为“会说话、会调用工具、会请求权限”的协议服务运行。

AgentsRoom 的做法是**不改 agent、不要求它长终端 UI**：Agent 仍然从 AgentsRoom 启动，运行在它自己的终端标签里；中间由 AgentsRoom 的 **ACP bridge** 负责把协议事件翻译成人能看/能回的终端视图，并接入 AgentsRoom 的其余能力。

### 5.2 文档明确的外部行为

1. **安装与启动**
   - DeepSeek Harness 在任意 provider 列表选择；安装：`npm install -g @deepseek-ai/dsh@latest`（**必须带 `@latest`**，否则 npm 报 “No matching version found”，因为只发布 preview 版本）；要求 Node 24.9+（旧 Node 会有 Unsupported engine 警告）。
   - 任意其他 ACP agent：`⚡ 菜单 → Custom CLI… → New custom CLI`，**Protocol 选 ACP**，填“启动 ACP server 的命令”。
   - DeepSeek Harness 需要模型 key：在 Settings > AI providers > DeepSeek Harness > 环境变量设 `DEEPSEEK_API_KEY`，或用它自己的 web 界面（`dsh --profile web`）配置模型。
2. **终端内交互**
   - 启动后终端显示 “Starting …”、agent 名称以及是新建还是重开会话。
   - 输入消息；工作中 `Ctrl+C`/`Esc` 中断，期间输入的消息排队。
   - **权限提问**：当 agent 请求使用工具时，终端列出选项，按数字选择：`y` allow once、`a` always allow、`n` reject，或 `Esc` 取消；**Autonomous 模式**下 bridge 自动回答（启动时带 `--yolo`）。
   - 斜杠命令：`/model` 列出 agent 提供的模型，`/model <name>` 切换；`/effort` 同理切推理强度；`/exit`（或 Ctrl+C 两次）关闭。
3. **与平台功能打通**：ACP agent 像其他 agent 一样拥有 **Working / Done 状态、手机端、teams、backlog tickets、agent mail、AgentsRoom MCP 工具**。启动时把 AgentsRoom 工具与用户自己的 MCP servers 交给 agent（远程 HTTP servers 只对声明支持的 agent 生效）。
4. **限制**：不支持远程 SSH offload；恢复会话依赖该 agent 自己是否支持；没有 Changes 的文件归因；DeepSeek Harness 仍是 developer preview。

### 5.3 对照 Custom CLI（Terminal 协议）

| | ACP 协议 | Terminal 协议（Custom CLI） |
| --- | --- | --- |
| 适用 | 说 ACP 的 agent | 任意只有命令行 UI 的 CLI（Goose/Hermes/Kiro/Qwen Code/Rovo Dev 等） |
| 状态 | bridge 直接读协议事件得到 Working/Done | 按终端静默/输出**估算**状态，容易误判 Done |
| 模型 | `/model` 查询 agent 提供的模型 | 无模型列表，依靠 Model flag |
| 恢复 | 依赖 agent 支持 | 靠 `Resume` 参数 |
| 权限提问 | 结构化选项，可自动回答（`--yolo`） | 终端里的文本/交互 |
| 限制 | 无远程 SSH、无 Changes 归因、preview | 50 个/账号 |

### 5.4 实现分层（文档外部行为 + ACP 常规协议推断）

> 说明：AgentsRoom 文档只描述外部行为；以下“桥接层内部”是按 ACP 协议（JSON-RPC over stdio）的常规实现推断，不是其源码事实。

```
终端/UI（AgentsRoom 渲染）
   ⇅ 事件与按键（文本、权限选项、/model）
ACP bridge（AgentsRoom 进程内）
   ⇅ Agent Client Protocol（JSON-RPC 消息流：会话初始化、提示、流式更新、工具调用/权限请求）
ACP agent 子进程（如 dsh --profile acp）
   ⇅ 自身模型与工具执行
```

- bridge 持有 ACP 会话生命周期，将 agent 的流式输出/工具调用渲染成终端文本；把 `request_permission` 映射为 `y/a/n` 选项，Autonomous 时按策略自动应答。
- 启动前准备：把 AgentsRoom MCP 工具与用户 MCP servers 通过 ACP 会话配置/环境传给 agent（文档说明“会话打开时交付”）；会话状态映射为平台的 Working/Done；暂停提问（如需要）可进入 needs input。
- 因为 ACP 会话本身不提供终端 TUI，平台将交互全部“降维”到终端面板里展示，因此不需要为每个 ACP agent 做专用 UI。

### 5.5 对 Tiny-Todo 的意义

- **不要自建 ACP bridge**。Tiny-Todo 在 Stage 73 已删除多 provider/model/agent 配置与 `agents.ts`/`dispatch.ts`，只保留 pi + 全局助理；再引入 ACP 就是把刚收缩掉的 Agent Harness 重新长回来。
- 可借的只有语义：
  1. **权限/提问是一等状态**：外部 agent 卡在“需要你批准”时，应该出现在类似“待决/Needs Input”的队列里，而不是只留在终端滚屏里；Tiny-Todo 已有 `decisions` 队列与 `ResolutionRecord`，可将来把外部运行的“等待输入”接入其只读派生模型。
  2. **状态从协议来，而不是靠终端猜测**：如果未来 Tiny-Todo 通过 MCP 接收外部 agent 回报，应要求显式状态（running/ok/error/canceled + 证据），与现有 `AgentRun` 模型一致；不要解析终端输出猜状态。
  3. **工具交付**：pi 侧技能/工具仍走现有 seat/pi 配置与 MCP，不为外部协议新增适配层。

---

## 六、Unit Tests Card

### 6.1 AgentsRoom 的能力

- **位置**：右侧面板 > Tests > **Unit tests** 卡片（与 Browser、Chrome、Device、Apps、Electron 并列；窄面板只显示图标）。
- **发现**：自动发现项目三层目录内的 **Vitest、Jest、pytest、PHPUnit、.NET** 测试套件（含 TUnit/MTP、xUnit/NUnit/xUnit 等）；无需手写清单。Docker 等特殊环境可在悬停套件时设置 **Run command + Report file**（例如 `docker compose exec -T php bin/phpunit --log-junit .phpunit.cache/junit.xml`），卡片启动自定义命令并读取其写出的报告，展示与普通运行一致。
- **运行**：Run all（全部套件）、单套件播放键、Run failed（只重跑失败）、单测重跑、Refresh；实时进度（Jest/Vitest 按文件级，pytest/PHPUnit/.NET 按测试级），可停止；同一时间一个套件执行队列。
- **结果**：结束时给出树（文件/类 → 测试），每项 passed / failed / skipped + duration；失败项含 message、stack trace，以及 **`file:line` 链接**，点击跳到文件查看器并高亮该行。人手动跑的运行与 agent 跑的运行落在同一张卡片，便于观察 agent 的测试并在失败时接手。
- **Send to an agent**：悬停失败测试或 header 的 Send all failures，选择 agent（**本轮启动该运行的 agent 置顶**，标 “Started this run”）；把**测试名 / 文件行 / 错误 / 截断后的栈**填入该 agent 的输入框，**不自动发送**，并附上指令 “fix the cause without disabling, skipping or deleting the test”。最多 10 个失败。
- **MCP**：`tests_results` 读取结果；`tests_run` 可触发（all/suite/failedOnly/group+test）；长任务先返回 `finished:false`，再带 `waitSec` 轮询 `tests_results`。
- **限制**：runner 必须已安装在环境里（`node_modules`/venv/vendor/dotnet）；一次只跑一个套件；10 分钟无输出或 1 小时超时；结果仅存本机；worktree 中运行的测试不进主文件夹卡片；手机不支持；功能受 `unitTests` feature flag 控制。

### 6.2 与 Tiny-Todo 现状对照

Tiny-Todo 没有“项目测试运行器面板”，但已有同构的“证据→验收”链路：

- `AgentRun.verification: RunVerification`（Stage 53）：只存元数据——`commands[{command, exitCode, summary}]`、`tests{total, passed, failed, summary}`、`diff{files, insertions, deletions}`、`source: agent|manual|git`、`recordedAt`；**不存命令输出正文**。
- `hasRunEvidence` 与 `gradeTask`（`src/shared/rubric.ts`）：按项目策略要求证据，决定 `complete / mostly-complete / needs-rework / needs-human`。
- `ReviewPanel`（待验收面板）按“证据 → 验收标准 → 判定”排序；`DecisionsView` 聚合待验收/失败运行/可收尾提案；`ResolutionTimeline` 展示含 tests 证据的决议记录。

### 6.3 借鉴建议

| 优先级 | 借鉴点 | 落法 |
| --- | --- | --- |
| **P0（零结构改动）** | 证据摘要保持“只存元数据 + 可追溯” | 维持 `RunVerification` 现状；在待验收/决议卡把 `tests` 摘要、失败数、命令退出码展示得更可读（已有 `ResolutionTimeline` 可扩展），不存日志正文 |
| **P1** | **“失败测试 → 交回 agent” 的输入模板** | 若后续给任务/运行增加“再次派单”输入框，可复用其文案：失败定位（测试名/文件行/错误/截断栈）预填、**不自动发送**、附“不得通过禁用/跳过/删除测试来修复”；这对 pi 的返工提示有直接价值，即使没有内置 runner |
| **P1** | **长任务异步工具约定** | 若 MCP 将来触发批量检查/测试类操作，采用 `finished:false + waitSec` 轮询，不阻塞请求；失败/超时给出明确状态 |
| **P2** | **只读测试摘要卡（可选）** | 在项目页只聚合“已有运行证据”（`agentRuns.verification.tests`）的通过/失败趋势或最近失败，不做进程启动器、不做套件发现器 |
| **不做** | 内置 Vitest/Jest/pytest/PHPUnit/.NET runner、文件监听、Docker 容器内执行、worktree 测试归集、手机同步 | 超出 Tiny-Todo 的任务管理定位，且引入多语言运行时依赖与长驻进程，违背轻量约束 |

---

## 七、Todo list

### 7.1 AgentsRoom 的 Todo list 是什么

- **定位**：挂在**账号**上的个人清单，用于自己的杂事和提醒（“上传 Hogans 的文件”“给银行打电话”）。**它不是项目 backlog：这里的条目永远不会被 agent 启动**。
- **形态**：桌面端状态栏底部的 **“Todo” chip** 打开 “Todo list” 浮层；手机端是标签栏的 Todo tab。三个标签 **Today / Tomorrow / Later**；同一账号在每台电脑和手机看到同一列表。
- **操作**：
  - 输入任务回车，落到当前标签顶部；
  - 勾选完成；双击标题重命名；
  - 粘贴长文本时，保留全文作为 **details**，并自动生成**短标题**；
  - 行菜单：提前/延后（在 Today/Tomorrow/Later 间移动）、**发送给当前聚焦的 agent**、删除；
  - 标签**只是标签，不是日期**：不会到点自动从 Tomorrow 移到 Today；
  - 可让 agent 或个人助理通过**文字或手机语音**增删/查询（“把上传文件加到明天”“今天清单有什么”“勾掉银行电话”），桌面与手机实时同步；
  - MCP：`todos_list` / `todos_add` / `todos_update` / `todos_delete`；手机离线时写入进入队列，联网后同步；
  - 限制：需登录；无条数上限；标题 280 字符上限。

### 7.2 与 Tiny-Todo 对照

| 维度 | AgentsRoom Todo list | Tiny-Todo |
| --- | --- | --- |
| 数据归属 | 账号级，独立于项目 backlog | 同一个 `Task` 实体，可 `projectId: null`（Inbox）或挂项目 |
| 时间组织 | 三个静态标签，不自动迁移 | `when` 日程桶（today/upcoming/anytime/someday 等）+ `deadline` 硬截止 + `repeat` + `priority` + `checklist` |
| Agent 关系 | agent **永不启动**这些条目；可被手动“发给聚焦 agent” | 任务本身就是 agent 执行单元；拖入/派单触发 pi，带 `AgentRun` 与验收 |
| 捕获体验 | 快速输入、长文本自动拆短标题+details、语音/助理 | 有任务创建与全局助理/语音入口（Stage 70 P2）；长文本处理没有明确的“短标题+全文 details”规则 |
| 视图 | 一个浮层三标签 | inbox/today/upcoming/anytime/someday/logbook/kanban/blackboard 等多视图 |
| 同步 | 账号云同步 + 手机离线队列 | 整库设备同步（Tailscale peer sync）；无手机 App |

Tiny-Todo 的 Inbox 已经承担“非项目任务”，`someday/anytime` 比 AgentsRoom 的三标签更强；**真正的差异不是能力，而是边界哲学**：AgentsRoom 刻意把“个人杂事”和“会被 agent 启动的项目工单”分账，避免个人提醒被 agent 自动拿去执行。

### 7.3 借鉴建议

1. **不新增第二套 Todo 实体**：否则同步、搜索、评审、统计都要维护两套；用现有 `Task`（`projectId: null` 即 Inbox；`when` 管日程）即可。
2. **借“分账”原则而非实体**：若未来给 Inbox 引入“个人提醒”标签或类型，默认**不派单、不进入待决/验收**；或者仅用现有 `tag` 约定 + 派单 UI 不显示即可，零 schema 改动。
3. **借轻量捕获**：快速录入时若粘贴多行长文，标题截成短标题、全文放 `notes`；一键“移到今天/明天/以后/发给 pi”。
4. **借“发送给当前聚焦 agent”**：Tiny-Todo 已有卡片拖拽触发 pi 与 `seat_send`；可在任务行菜单补一个“发给全局助理/当前 pi”（预填上下文，不自动执行写操作），与 AgentsRoom 的“unsent”一致，把是否执行留给用户确认。
5. **不借**：独立账号级清单、静态三标签、手机离线队列（Tiny-Todo 无手机端）、独立的 todos MCP 家族（现有任务工具已覆盖）。

---

## 八、其他值得注意的功能

### 8.1 列表与判断

| 功能 | AgentsRoom 的做法 | 对 Tiny-Todo 的判断 |
| --- | --- | --- |
| **Backlog board / epics / 自定义列** | 每项目一块看板，默认 TODO / Development / Pending / Done（In Review 可选），可加自定义列；卡片拖入 Development 即启动临时 agent（标题、prompt、私有备注、图片、关联工单、报告对话作为首条指令），卡片显示 agent 实时状态、多卡并行各自终端；ticket 账号同步；大工作拆 epics/tasks/subtasks | **部分已有**：Tiny-Todo 有 board/kanban、提案嵌套（Stage 77 `parentProposalId`）、stage。借“卡片显示运行状态/子任务关联”即可；**不照搬自定义列与“入列即起 agent”**（Tiny-Todo 是有意由人拖拽/派单确认） |
| **Structured Questions 结构化提问** | agent 以卡片提问：问题 + 选项 + 每项影响 + 可选 HTML mockup；可暂停倒计时；可把问题转给项目助理/个人助理；团队运行可配置未回答时自动采用推荐项或禁止提问；提供推荐项/自动选项 | **值得借鉴的交互原则**：提问要带选项、影响与推荐，并且“等输入”要进统一队列（Tiny-Todo 的 `decisions` 已有入口）。Tiny-Todo 已在 memo 里用 GLOSSARY/ADR/Open Questions；可把“待决”卡的决议动作做成选项+影响+默认推荐，P2 |
| **Decisions 决策实体** | backlog 中独立决策实体：options + 推荐 + decider；工单可 **wait on decision** 进 Pending；答案持久在工单；Sections 分组；待办决策显示在 needs input | Tiny-Todo 的 `ResolutionRecord` 是“事后留痕”，尚无“事前决策实体”。按 [`人类信箱调研报告.md`](./人类信箱调研报告.md) 的结论，**先做读模型队列，不急着造 packet 表**；若未来出现“一个决定被多个任务/提案等待”，再考虑轻量 Decision 实体（P2） |
| **Needs Input Inbox** | 标题栏红色 needs input pill、`Cmd+Shift+I`、按等待时长排序、单选问题可直接 popover 回答、手机锁屏可答 | 与 Tiny-Todo「待决」视图高度同构（已落地 P0/P1）；可借**等待时长排序**与“单选项即答”，作为后续小改进 |
| **Project Memory** | markdown 笔记（`features/`、`global/`）+ `[[wiki-links]]`，镜像为项目只读文件；用户/agent 都可写；Obsidian 导入；Non-code changes 可见 | 借“只读镜像 + 索引”用于 `Research/`、`Stage/`、置顶 memo 的统一视图；不复制 Obsidian/双向链接数据库 |
| **Teams 可视化流水线** | Start / Agent 步骤 / End 画布，连线条件、并行分支、循环上限保护；Relay/Team 两种模式；每步独立 provider/model/skills/check 命令/权限；Wait for me；自由对话；team.json 导入导出；5 个模板；手机/他机可用 | **不做**。Stage 73 已删除 ChatRoom/多 agent 编排；这是另一个产品的复杂度 |
| **Worktrees / Linked folders** | 工单可开独立 git worktree 并自动合并清理；项目可加多个同级仓库（不移动/复制/软链），Changes 分仓库 review/commit | 仅当 Tiny-Todo 的“任务→提交”链路继续加强时可考虑**单任务 worktree 提示**（P2）；多仓库 linked folders 不做 |
| **Workspaces（无仓库项目）** | 普通项目 + `mission` 字段；mission 持久，所有 agent 启动时读取；自动隐藏 Changes/branch 等代码界面；任何项目都可加 mission | Tiny-Todo 已支持无 repo 项目（`Project.repo = null`）并有 `notes`。可把“项目使命/边界”模板化进 notes 或提案 brief（P1，零结构或仅约定），不新增必填字段 |
| **Local Status API** | 本机 HTTP（`~/.agentsroom/local-api.json`）：`/v1/projects`、`/v1/agents?project=` 返回 `pid/cwd/repoRoot/worktreePath/branch/status/blockedReason` 等；仅两个写接口（通知 agent inbox、回答问题卡）；Settings > Dev tools 默认关闭 | **P2 可借**：Tiny-Todo 已有后端 HTTP 与 MCP，可开一个默认关闭的**只读** `/status`（当前任务/运行/待决数量），供脚本、菜单栏/桌面小组件读取；不借“回答问题”写接口，避免绕过页面权限 |
| **Feature switches** | 可整功能关闭（如 `unitTests`、`devCommands`）；关闭后工具、启动提示词、后台行为移除，但**数据保留** | **P0 可借**：给现有可选能力一个清晰的开关矩阵（如字段级/视图级），关闭即不暴露给 agent 且不注销数据；与 Stage 73“聚焦”一致 |
| **Local mode / On this computer only / 隐私** | 本机/云分段；Local mode 离线；设备私有加密存储；导出/删除账号 | Tiny-Todo 本就本地 SQLite + 设备同步；保持“库内不存密钥、同步内容可解释”的边界即可，可在设置里补数据边界说明 |
| **Agent Mail / Delegation ledger** | agent 间消息、assignments 状态机（accepted/declined/blocked/submitted/verified/returned/closed） | 单人单 pi 不需要；若未来多外部 agent 经 MCP 协作，可借“委派状态显式化”到黑板/提案字段，先不做 |
| **Triggers / Ideas / Quota rules / 多账号 fleet** | 定时/Webhook 触发器、Idea Radar、配额规则、多账号用量 | 不做；Tiny-Todo 只有本机与个人 pi |
| **Browser automation / QA test runner** | 内嵌 Chromium、QA context、截图回传、委派临时 QA agent 给 pass/fail/inconclusive verdict | 不做；Tiny-Todo 没有网页自动化测试场景 |
| **社区目录 / Library Curator / Team library** | 社区技能/agent 目录、审核、团队库副本、去密导入 | 不做；单人本地，无账号体系 |
| **Prompt 触发键与 Send** | 输入框 `/ $ @` 补全、粘贴不发送、Send 到聚焦终端 | P2 可借“slash 插入片段 + 默认不自动发送”到助理/任务输入 |

### 8.2 最值得注意的三条产品思想

1. **资源治理先于资源数量**：AgentsRoom 每加一种资源（skills/prompts/memory/connections）都配套作用域、覆盖规则、影响面预览和开关；Tiny-Todo 要加资源时也应先定规则（谁能读、何时失效、如何撤回）。
2. **“等待人”是明确状态**：Needs Input / Structured Questions / Decisions / Unit Tests 的 Send to agent 都围绕同一个闭环——机器做到哪、卡在哪、需要人给什么、结果如何留痕。Tiny-Todo 的人类信箱（Stage 77）方向正确，可继续用“选项 + 影响 + 推荐 + 等待时长”增强。
3. **不让自动化悄悄扩大权限**：写入/删除需点名、发送到 agent 默认不自动提交、连接默认只读、共享剥离凭据、关闭的功能工具不暴露。Tiny-Todo 应保持同样的“人的确认是执行前提”。

---

## 九、对 Tiny-Todo 的分阶段建议

> 总原则：遵守 Stage 73（pi-only、聚焦任务管理）、Stage 77（先读模型后实体）、AGENTS.md（组件 ≤400 行、根目录只放代码与配置、密钥不入库）。

### P0：不改库结构、低风险、直接提升现有体验

1. **MCP 工具治理**：在设置里加入工具按家族/单工具的开关与描述重写（被关工具不出现在 `tools/list`）；给工具标注 read / write / destructive；补一份“调用礼仪”说明。
2. **生效范围可见**：用 `ScopeBadge` / `ScopeExplain` 标注 `SkillLink`、项目笔记、pi 配置的生效范围；避免“挂载了却不知道谁生效”。
3. **技能分层（派生逻辑，不改存储）**：在现有项目级 `SkillLink` 之上支持“项目基线 / 提案或任务级追加（Merge/Replace）”的解析规则，正文仍不落库。
4. **Feature switches 原则**：明确哪些可选能力可整体关闭并从 agent 提示中移除、数据保留；把这项写进设置说明。
5. **长文本捕获规则**：快速创建任务时自动生成短标题、全文进 `notes`（若尚未实现）。

### P1：小实体/派生视图，增强资源复用与决策质量

1. **Toolkit-lite（预设包）**：账号级轻量预设（名称 + 引用 skills + 提示片段 + 备注），按引用挂到项目/提案/任务；保存前展示引用影响面（列出受影响任务/提案）。不包含连接与密钥。
2. **项目知识索引**：把项目仓库内的 `Research/`、`Stage/`、置顶 memo、`AGENTS.md` 聚合成只读目录/搜索；沿用仓库文件为事实源。
3. **Prompt 片段约定**：仓库内 markdown 或 memo 作为可插入片段，输入框支持 slash/`@` 插入，默认不自动发送。
4. **MCP 自检与接入增强**：`capabilities` 只读工具（版本/家族/读写标注）；设置页按客户端给出接入配置说明；任何异步工具采用 `finished:false + waitSec` 约定。
5. **失败返工输入模板**：如增加“再次派单”输入框，预填失败证据摘要（命令退出码/测试计数/错误栈截断），默认**不自动发送**，附“不得禁用/跳过/删除测试”。
6. **Project mission 模板**：在 `Project.notes` 或提案 brief 里约定“目标/非目标/边界”，供 pi 启动时作为上下文（零 schema 改动）。

### P2：按需扩展，先想清楚再做

1. **结构化提问选项**：在待决卡/任务评审里支持“选项 + 影响 + 默认推荐 + 等待时长排序”，记录到 `ResolutionRecord`（扩展字段前先确认是否必要）。
2. **轻量 Decision 实体**：只有当“一个决定被多个任务/提案等待”成为高频场景时，才从待决读模型升级为可被 `wait on` 的实体。
3. **只读 Local Status API**：默认关闭，只暴露当前任务/运行/待决计数等只读状态，供本机脚本/小组件使用。
4. **只读测试证据卡**：聚合 `AgentRun.verification.tests` 的最近失败/通过摘要，不启动测试进程。
5. **单任务 worktree 提示**：仅在“任务→提交”流程继续加重时考虑；不碰多仓库 linked folders。
6. **技能投递方式**：等 pi 明确支持原生 skills 后，再提供“文本/原生/仅引用”的选择。

### 明确不做

- 五层 folder 体系、团队共享库、社区目录、账号云同步与手机端
- SSH / 数据库 / Kube 连接管理、远程 SSH offload、内置终端命令面板
- ACP bridge / 多 provider / 多模型 / 多账号 / 多 agent 团队画布 / fleet / 配额规则
- 内置多语言测试 runner / 浏览器自动化 QA / 社区目录 / Obsidian 同步
- 第二套 Todo 实体、为 personal reminder 新增并行数据模型

---

## 十、验收自查与来源

### 10.1 六个着重点覆盖情况

| 要求 | 本报告章节 |
| --- | --- |
| 1. 资源部分处理与 Tiny-Todo 的类似、不同、可借鉴 | 第三章（3.1–3.5） |
| 2. AgentsRoom MCP 特点及可借鉴 | 第四章（4.1–4.2） |
| 3. ACP agents 的实现方式 | 第五章 |
| 4. Unit Tests Card | 第六章 |
| 5. Todo list | 第七章 |
| 6. 其他值得注意的功能 | 第八章 |

### 10.2 调研来源

- 官方文档（`https://agentsroom.dev/docs`，重点页）：
  - 资源：`skills-library`、`prompt-library`、`project-memory`、`toolkits`、`agent-templates`、`team-shared-library`、`scope-levels`、`mcp-servers`、`dev-terminals`、`ssh-connections`、`database-connections`、`workspaces`、`linked-folders`、`your-data`
  - MCP：`agentsroom-mcp`、`agentsroom-tools-settings`、`agentsroom-mcp` 的接入/离线/共享进程/自检段落
  - Agent 协议：`acp-agents`、`custom-cli`
  - 测试：`unit-tests`、`unit-tests-run-command`
  - 清单：`todo-list`
  - 其他：`backlog-task-board`、`structured-questions`、`decisions`、`needs-input-inbox`、`teams`、`worktrees`、`local-status-api`、`browser-automation`、`feature-switches` 等
- 桌面端 computer use：本机 `AgentsRoom.app` 中文界面（AX 树 + 截图）核对了首页导航、资源库分组（文档/技能/提示词/工具包/数据库/密钥/命令/连接）、技能/工具包/待办入口与设置页；未改动其任何用户数据。
- Tiny-Todo 现状：源码与文档（`src/shared/types.ts`、`backend/mcp.ts`、`backend/mcp/tools/*`、`docs/for-agents.md`、`docs/routes.md`、`docs/rooms.md`）、[`Stage/Stage73.md`](../Stage/Stage73.md)、[`Stage/Stage77.md`](../Stage/Stage77.md)、[`Research/人类信箱调研报告.md`](./人类信箱调研报告.md)、[`Research/T3Code-对-tiny-todo-采纳建议.md`](./T3Code-对-tiny-todo-采纳建议.md)。

### 10.3 局限说明

- 未实际登录 AgentsRoom 账号运行团队/共享库/手机/远程 SSH/数据库连接等依赖账号或外部环境的流程；这些部分以官方文档描述为准，报告中已标明。
- 未实际运行其 Unit Tests Card 或 ACP agent；行为与限制来自文档。
- 第五章 5.4 的桥接层内部结构是基于 ACP 协议的合理推断，非 AgentsRoom 源码事实，已在文中注明。
- Tiny-Todo 的同步实现现状以其代码/注释为准（当前为 Tailscale peer sync；任务描述中的“iCloud 同步”是早期约定）。
