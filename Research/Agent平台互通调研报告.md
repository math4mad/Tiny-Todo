# 与其他 Agent 平台互通调研报告

关联任务：`tiny-todo://projects/tinytodo/tasks/task_4a1a46f2879a`「打通与其他Agent 平台的联系」
调研日期：2026-12-19
调研问题：

1. 如何自动发现其他 agent harness？如果不能发现，如何配置？
2. 如何通过 Task URI **附带 agent 需求 schema** 传递任务？
3. 如何与复杂流程（例如 Matt Pocock 六步法：多个不同 Agent 分工 + 人类检查点）融合？

调研方式：本仓库现状审阅（MCP、URI、Proposal/六步法、咨询/决议、worktree/运行清单、T3 Code 桥接）+ 本机已安装/运行中的平台配置与 CLI 能力探查（只读取结构，不读取/记录 token 明文）+ 2026-12 公开文档对照（ACP Registry、MCP 各客户端配置约定）。未启动真实模型调用、未修改任何外部平台配置。

---

## 一、结论先行

| 问题 | 结论 |
| --- | --- |
| **1. 能否自动发现其他 Agent harness？** | **没有统一可靠的"自动发现所有已安装/已运行 harness"机制。** 各家配置路径、格式、传输方式、鉴权方式都不同；运行状态和 token 也无法从公开元数据推导。可行的是一条 **"用户显式登记 / 读本机已知描述文件（只读探测） + 能力自报"** 的分层发现路径，而不是魔法扫描。Tiny-Todo 已有 T3 Code 的 runtime descriptor 只读发现（`backend/t3/`），可以把它抽象成通用 `HarnessAdapter`。 |
| **2. 如何传递 agent 需求 schema？** | **URI 只做身份，不把大 JSON 塞进 URI。** 保持 `tiny-todo://projects/<key>/tasks/<id>` 作为稳定身份；通过 **representation（表示视图）** 如 `...?view=agent` 或在 MCP 资源/工具里提供 `AgentTaskEnvelope v1`：带 `schemaVersion`、输入/输出 URI、验收标准、能力要求、人类检查点、证据义务和写回约定；schema 本身也有可寻址资源。前端可继续打开原任务卡，外部 Agent 拿到的是可校验 JSON。 |
| **3. 如何与复杂流程融合？** | **Tiny-Todo 做控制面 / 契约 / 状态与人类检查点；外部 Agent 做执行面。** 不内置 harness，也不把六步法硬编码进调度器：用 Proposal 嵌套 + 阶段卡 + 置顶 memo（GLOSSARY/ADR/Open Questions/Spec/Review/Retro）+ 现有 `get_alignment` / `ask_human` / `answer_consultation` / `record_verification` / `review: true` / `ResolutionRecord` / per-run worktree（Stage 84）组成 **拉取式（pull）步骤契约**；每一步由不同 harness / 模型的 Agent 认领，按 `AgentTaskEnvelope` 读取输入、提交结果，碰到人停下（待验收 / 咨询 / 审批），再进入下一步。 |
| **4. 谁有 task card 写权限？** | **外部 Agent 没有直接写 task 的权力。** 外部 Agent 只拿到只读工具 + `submit_agent_report`（提交候选写入/证据/产物到待校验队列，不落 Library）；本 App 的 **autopilot agent（目前 pi）** 作为内部验证者与代理写者，按 `AgentTaskEnvelope` / submission schema 校验 schema 逻辑与语义（目标、修订号、Stage/commit/证据一致性、权限边界），再经受限写入工具把结果写回 task card；后端做确定性硬校验与原子落库，并记录审计。 |

**推荐路线（P0 先做，低风险）**：

1. 定义 `AgentTaskEnvelope v1` 纯构建器 + JSON Schema + MCP 资源视图（`?view=agent`）与 MCP 工具读取入口；不改现有任务卡默认展示。
2. **拆分 MCP 角色/凭据**：外部 token（只读 + `submit_agent_report`）与内部 pi token（仅 app 启动的 pi seat 持有，不进 `mcp.json`）；同一 MCP server 按调用者角色硬拦截写工具；新增候选提交队列与 pi 校验代理写入链路（详见第六节）。
3. 把六步法每一步的输入 / 输出 / gate 写进 `docs/for-agents.md` 与示例 envelope；用现有 Proposal / 阶段卡 / memo / 咨询 / 证据承接。
4. 设置页增加「Agent 平台」只读发现列表：显式配置 + 已知描述文件探测 + 复制客户端 MCP 配置；不自动改写外部客户端配置、不自动安装 CLI、不把 token 写入 Library。

**P1 再做**：通用 `HarnessAdapter` 接口（抽离 T3 适配；补 OpenCode/pi/Cora/通用 MCP 探测）；可选 `Task.agentSpec` 持久化结构化需求；多 Agent 认领/租约与并行 worktree 协作；T3/OpenCode 的"带确认的 handoff"。

**明确不做**：不把 Tiny-Todo 改成 Agent Harness / 终端管理器；不内置 ACP 全协议栈/多 CLI 登录/下载器（与 Stage 73 pi-only 收缩一致）；不自动 merge/push；不做"全盘扫描 + 自动执行发现到的 CLI"。

---

## 二、Tiny-Todo 现状基线（互通的起点）

| 能力 | 现状 | 位置 |
| --- | --- | --- |
| 本机 MCP HTTP 端点 | 已内置，默认开；写 `mcp.json` 描述文件（URL / Bearer token / `config.mcpServers`）；设置页可复制配置 | `backend/mcpService.ts`、`src/components/settings/AgentSettings.tsx`、`~/Library/Application Support/com.todo.desktop/mcp.json` |
| MCP 工具治理 | 工具家族/单工具开关、描述重写、access/annotations、`capabilities` 自检、`GET /health` 摘要 | `src/shared/mcpTools.ts`、`backend/mcp/tools/capabilities.ts`、`docs/for-agents.md` §11 |
| URI 契约 | `tiny-todo://` 路由：view / area / tag / project / tab / proposal / task / memo / skill / **stage 文件**；hash 与浏览器历史；MCP `resources/read` 支持 task/memo/资源（Stage 85 加 stage） | `src/shared/uri.ts`、`src/lib/router.ts`、`backend/mcp.ts` |
| 任务卡 | `title/notes/checklist(required)/stage/reviewAt/reviewNote/commit/branch/worktree/stageUri/machine/model/proposalId`，可挂 memo、证据 `RunVerification` | `src/shared/types.ts`、`src/shared/library.ts` |
| 派单契约 | `buildDispatchPrompt`：目标 / 验收标准 / 项目规则 / 退回原因 / 人工介入 / 交付要求；上限 4000 字符 | `src/shared/dispatch.ts` |
| 聚合与嵌套 | Proposal 父子嵌套；六步阶段卡识别 ①`/grill-with-docs`、③`/to-tickets`、④`/implement`；子提案挂父层 | `src/shared/proposals.ts`、`src/components/ProposalsPanel.tsx` |
| 对齐门禁 | ① 置顶 memo：`GLOSSARY` / `ADR` / `Open Questions`；`get_alignment` 返回 ready / missing / blockingQuestions / 解析后的决策与问题 | `src/shared/alignment.ts`、`backend/mcp/tools/alignment.ts`、`docs/for-agents.md` §8 |
| 人类信箱 | `ask_human`（问题 + 1–4 选项 + 推荐 + 风险 + evidenceLinks + blocking）/ `list_consultations` / `get_consultation` / `answer_consultation`；回答写 `consult-answered` 决议 | `src/shared/consultations.ts`、`backend/mcp/tools/consultations.ts`、Stage 82 |
| 评审 / 介入 | 锚定评论 `add_review_comment` / `list_review_comments` / `resolve_review_comment`；人工介入 `human-intervention` 决议；计划账本 | Stage 81、`docs/for-agents.md` §18 |
| 运行证据 | `record_verification` / `report_run_progress`；后端自动 `RunManifest`（env / diff / tools / workspace）；`review: true` 待验收 | Stage 80/84、`src/shared/runManifest.ts` |
| 隔离工作区 | autopilot / per-run linked worktree + 分支；成功自动提交到 run 分支；失败保留可回滚；`seat:workspace:rollback` | Stage 84、`backend/runWorkspace.ts` |
| 外部平台桥接 | T3 Code 只读封装：读 `~/.t3/userdata/server-runtime.json` + `T3_MCP_BEARER_TOKEN`，只暴露 `t3_project_list` / `t3_thread_list`，做项目/线程匹配与排序 | `backend/t3/`、Stage 72 |
| 项目文档 / Stage | `project:docs` 读 README / AGENTS / `Stage/*.md` / `Snapshot/`；Stage 文件已有 URI | `backend/docs.ts`、Stage 85 |
| 阶段定位 | Stage 73 已收缩为 pi-only + 全局助理；外部 Agent 通过 MCP / 卡片协作，不内置多 provider harness | `Stage/Stage73.md`、`docs/for-agents.md` §12/§16 |

**关键缺口**：

1. 任务卡目前只有面向人的派单 prompt 与普通 `presentTask` JSON，没有一份"给外部 Agent 的、带版本/检查点/输入输出/能力要求的任务契约视图"。
2. 外部平台没有统一登记/发现/状态模型；T3 是唯一硬编码的只读桥接，OpenCode / pi / Cora Atlas / Claude Code / Codex 等没有统一的 `HarnessAdapter`。
3. 六步法已有全部零件（memo、gate、咨询、证据、worktree），但"哪一步交给哪种 Agent、吃什么、产出什么、卡在哪个检查点"仍主要写在文档和 agent 自觉里，缺少机器可读的 workflow 视图与可验证的步骤交接。

---

## 三、问题 1：Agent harness 的发现与配置

### 3.1 为什么没有"自动发现一切"的标准

本机与公开资料对照：

| 平台 / 生态 | 本地存在形式 / 可探测线索 | 配置与鉴权特征 | 能否自动发现 |
| --- | --- | --- | --- |
| **T3 Code** | `~/.t3/userdata/server-runtime.json`（本机 0.1.16：`origin: http://127.0.0.1:3773`、`port`、`pid`、`startedAt`）；`t3 status --json`、`t3 project/thread/workflow` CLI；MCP 端点 `+ /mcp` | MCP 还要有效 Bearer token；`T3_MCP_BEARER_TOKEN` 没有 runtime 回退（Stage 72 实测无 token 返回 401 `invalid_mcp_credential`）；部分 CLI 写入（`t3 thread start/send`）也需要自己的鉴权 | **部分**：能发现 endpoint/CLI 存在，不能自动拿 token |
| **OpenCode** | 用户配置 `~/.config/opencode/opencode.json`（v2 为 `mcp.servers`）；服务描述 `~/.config/opencode/service.json`（含 service `password` / remote route，不应外泄）；CLI `opencode service status` / `opencode mcp list` / `opencode api` / `opencode acp`；会话存储 `~/.local/share/opencode/opencode.db` | 配置是 JSONC、本地/远程 MCP 区分 `type`；本地服务有自己的 password；支持 ACP stdio server 与 v2 HTTP API | **部分**：读配置/CLI 可探测；服务 password 不能当普通配置暴露 |
| **pi** | `~/.pi/agent/mcp.json`（及受信任项目 `.pi/mcp.json`）；`pi mcp list --json`；`~/.pi/agent/settings.json`、`auth.json`（凭据，不应读入 Library）；`--mode rpc` / `--session-dir` | 全局 + 项目覆盖；MCP 支持 `--bearer-token-env-var` / OAuth；本身是 Tiny-Todo 已集成的本地 seat | **能发现已配置 MCP / 安装状态**，但凭据靠环境或 OAuth 缓存，不能跨用户直接假设可用 |
| **Cora Atlas** | `~/Library/Application Support/com.cora.atlas/mcp.json`（`url` / `token` / `config.mcpServers`）；本机 60141 端口 | 自己的 MCP 描述文件；docs 已注明它正接管"新项目注册" | **可读描述文件**（且它是 Tiny-Todo 的同源产品，可做首选合作方） |
| **Tiny-Todo 自身** | `~/Library/Application Support/com.todo.desktop/mcp.json`（URL / token / apiToken / config） | 本机 MCP + HTTP `/api` + `/health` | 自己无需发现；可给其他客户端生成配置 |
| **Claude Code** | `~/.claude.json`（user/local scope）、项目 `.mcp.json`；`claude mcp list/add`（本机当前未安装 CLI） | JSON `mcpServers`；`url` 必须显式 `type: "http"`；有 local/project/user 三种 scope | **可读配置**；CLI 未安装时只能按配置路径探测 |
| **OpenAI Codex CLI** | `~/.codex/config.toml`、受信任项目 `.codex/config.toml`；`codex mcp add`（本机当前未安装 CLI） | **TOML**，`[mcp_servers.<name>]`；远程用 `url` + `bearer_token_env_var` | **可读配置**；格式与 JSON 阵营不同 |
| **Cursor / Copilot / Windsurf / VS Code** | 各自的 `~/.cursor/mcp.json`、`.cursor/mcp.json`、`~/.copilot/mcp-config.json`、`.vscode/mcp.json`、`~/.codeium/windsurf/mcp_config.json` 等 | JSON / JSONC，根键 `mcpServers` 或 `servers`；`url`/`command`/`env` 字段不同 | 只能逐个适配，且随版本变化 |
| **ACP Registry（Agent Client Protocol）** | 远端 `https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`；2026-03-09 稳定；条目含 `id/name/version/description/distribution(binary/npx/uvx)/auth` | 目录/安装元数据，不是"本机正在运行哪些 Agent"的注册表；认证方式由 registry 校验 | **能发现可安装的 ACP agent 目录，不能发现本机运行态/凭据**；不会自动证明本地 agent 已装或已登录 |
| **Agent Communication Protocol（同名 ACP，易混）** | 另一生态：manifest / `.well-known/agent.yml` / HTTP `/agents` | 与 Agent Client Protocol 不是同一协议 | 仅作概念参考，不纳入本轮 |

**结论**：标准层面只有 MCP（工具/资源）与 ACP（客户端- Agent 协议 + Registry）在收敛，但：

- **MCP 解决"怎么调用工具"，不定义"本机有哪些 harness / 怎么找到它们"**；
- **ACP Registry 解决"去哪下载/安装 ACP 兼容 agent"，不解决本机运行态发现、配置与鉴权**；
- 客户端的 MCP 配置路径/格式高度碎片化（JSON / JSONC / TOML，`mcpServers` / `mcp.servers` / `mcp_servers` / `servers`，user/project/local scope）。

因此不应承诺"自动发现所有平台"。

### 3.2 推荐：显式登记 + 只读探测 + 能力自报（三层）

```text
┌──────────────────────────── 发现三层 ────────────────────────────┐
│ L1 显式登记（主路径，可靠）                                        │
│    用户/Agent 在 Settings → Agent 平台添加：类型/endpoint/配置引用   │
│    或 MCP 客户端连上后通过 register/handshake 自报身份与能力         │
│                                                                    │
│ L2 只读探测（辅助，需用户授权；只读已知路径/只读 CLI）                │
│    T3 runtime JSON、OpenCode config/service、pi mcp list --json、    │
│    Cora/Todo mcp.json、Claude/Codex/Cursor 配置文件                  │
│    → 只产出候选 + 状态，不自动改配置、不读取 token 明文               │
│                                                                    │
│ L3 手动配置（兜底，始终可用）                                       │
│    Settings 复制当前客户端的 MCP 配置片段 / curl fallback / 文档     │
└────────────────────────────────────────────────────────────────────┘
```

#### 数据模型（机器本地，不进 Library）

```ts
// 建议放 app.store（machine-local），绝不把 token / 绝对密钥放进 Library
interface AgentPlatform {
  id: string                      // 't3' | 'opencode' | 'pi' | 'cora' | 'claude-code' | 'codex' | 'custom:...'
  label: string                   // 'T3 Code 0.1.16' / 'OpenCode (MCP)' ...
  adapter: 't3' | 'opencode' | 'pi' | 'cora' | 'generic-mcp'
  source: 'manual' | 'detected' | 'registered'   // 怎么来的
  transport: 'http-mcp' | 'stdio-mcp' | 'cli' | 'acp'
  endpoint?: string               // 可展示，若含 token 必须剥离
  configRef?: string              // 如 'env:T3_MCP_BEARER_TOKEN' / 'keychain:...'，只存引用
  capabilities: {
    canListProjects?: boolean
    canListThreads?: boolean
    canResumeThread?: boolean
    canSendMessage?: boolean       // 只有显式确认才用
    supportsWorktree?: boolean
    supportsSubagents?: boolean
    supportsMcpResources?: boolean
    supportsHumanQuestion?: boolean
  }
  status: 'configured' | 'reachable' | 'needs-auth' | 'unreachable' | 'not-installed' | 'manual-only'
  discoveredAt: string
  lastProbeAt: string | null
  lastError?: string               // 只留分类/短错误，不存响应正文与 token
}
```

#### 探测策略（只读 + 显式动作）

- **T3 Code**：已有 `backend/t3/config.ts` 的 runtime 路径回退 + 环境变量 token 模型可直接保留；`t3 status --json` / `t3 project` / `t3 thread list` 可作为可选只读探针（进入通用 `HarnessAdapter.probe()`，不在页面自动轮询）。显示 `needs-auth` 时给"配置 `T3_MCP_BEARER_TOKEN` / 查看 T3 设置"提示，不尝试 `t3 auth` 自动取 token（Stage 72 明确不持久化 token）。
- **OpenCode**：读 `~/.config/opencode/opencode.json` / `service.json` 只解析键结构；若 CLI 可用，可用 `opencode mcp list`（CLI 自己持有本地凭据）返回状态，而不是把 service password 读进 app；复制配置时生成 `mcp.servers` 片段（注意 v1/v2 配置键差异）。
- **pi**：已在本机有 seat 运行时；`pi mcp list --json` 只读列出配置状态；Tiny-Todo 可继续作为 pi 的 MCP server，同时 pi 也可作为外部 harness 被发现（区分"内置 seat"和"外部 CLI"）。
- **Cora Atlas / Tiny-Todo**：读同源 `mcp.json` 描述文件即可（含 token 时只用于本次探测，不落库、不回显）。
- **Claude Code / Codex / Cursor 等**：仅提供已知路径的**只读存在性检查**和"复制配置"按钮；文件解析失败/版本变化按 `manual-only` 处理，不自动写入它们的配置（避免覆盖用户设置与 secrets；参考 AgentsRoom 的 `preserveMcpJson` 思路，但 Tiny-Todo 更克制：只给片段，用户自己粘贴/或用客户端命令添加）。
- **ACP Registry**：作为可选的"推荐 ACP Agents 目录"展示，仅当用户明确想接 ACP 时抓取 `registry.json`；P0 不做，避免引入安装器与协议桥。

#### UI / 安全边界

- Settings → **Agent 平台**（新分区或放入 Agent 设置）：列出以上状态、能力、来源、最后探测时间；操作：`复制 MCP 配置`、`复制 handoff 命令`、`只读探测`（手动触发）、`配置说明`。
- **永不**：把 token/apiKey/password 写入 Library 或 board.json；自动修改 `.mcp.json` / `opencode.json` / `~/.claude.json` / `.codex/config.toml`；自动安装/升级 CLI；后台定时扫描全盘。
- MCP 客户端自报（P1）：新增只读/注册型握手约定（例如 MCP `clientInfo.name/version` + `initialize` 的 `clientInfo` 已在协议里）可让 Tiny-Todo 在活动面板显示"最近连接的客户端"；不要求每个客户端支持自定义注册工具。

---

## 四、问题 2：Task URI 携带 agent 需求 schema

### 4.1 设计原则

1. **URI 是稳定身份，不是数据容器**：`tiny-todo://projects/<key>/tasks/<id>` 继续用于人、链接、MCP 资源寻址；不要把整个需求 JSON 塞进 query/fragment（长度、转义、diff、同步、版本演进都不可控）。
2. **表示与身份分离（Representation）**：同一 Task URI 通过 `?view=agent`（或子资源）返回面向 Agent 的表示；人打开链接仍是任务卡；MCP 客户端通过 `resources/read` 或工具读取同一份数据。
3. **契约先行、可版本化**：`schemaVersion` + 独立 JSON Schema 文件/资源；加字段向后兼容，破坏性变化升 `v2`。
4. **能力协商**：envelope 声明 `requiredCapabilities`（如 `git-worktree`、`filesystem-write`、`subagents`、`mcp-resources`）；不满足时 Agent 必须先 `ask_human` / 标记 blocked，而不是降级硬做。
5. **上下文尽量用 URI 引用**：任务正文/验收/规范/审计文档按 URI 引用，envelope 只带有界摘要与引用列表，避免 prompt 爆炸与数据陈旧；Agent 需要时再读（progressive disclosure）。
6. **写回契约成对出现**：读 schema 的同时明确 evidence / checkpoint / writeback 工具与字段；所有写入仍走既有 MCP 工具与权限/审计。

### 4.2 推荐 URI 形态

| 用途 | URI | 说明 |
| --- | --- | --- |
| 任务身份（人 / 默认） | `tiny-todo://projects/tinytodo/tasks/task_abc` | 不变；App 打开任务卡；MCP 默认返回 `presentTask` |
| Agent 任务视图 | `tiny-todo://projects/tinytodo/tasks/task_abc?view=agent` | 返回 `AgentTaskEnvelope v1` JSON（MCP `resources/read` / HTTP `/api`）；App 遇到 `view=agent` 可忽略参数仍打开原卡片，或后续加「Agent 视图」只读面板 |
| 工作流视图（Proposal） | `tiny-todo://projects/tinytodo/proposals/proposal_x?view=workflow` | 返回 Proposal 嵌套结构、阶段卡、依赖/阻塞边、各步产物与 gate 状态；供多 Agent 编排器读取 |
| JSON Schema 本体 | `tiny-todo://schemas/agent-task/v1`（或 `docs/agent/agent-task.v1.schema.json` + MCP 资源） | Agent 先校验再执行；schema 和样例随 repo 发版，MCP `resources/templates/list` 登记 |
| 写回 | 既有 `update_task` / `record_verification` / `report_run_progress` / `ask_human` / `create_memo` / `add_review_comment` 等 | 不新增第二套写接口；P1 再评估 `claim_task` 租约 |

> 实现提示：现有 `parseTodoRoute` 只保留 `q/scope/date/status/tag/settings` 这些 query 参数，`view` 会被丢弃；MCP `resources/read` 可以单独解析原始 URI 的 `view`，或把 `view` 作为正式 `TodoRouteParams` 扩展。路由 hash 应保持无 `view` 的默认任务路径，避免改变人类书签/历史行为。

### 4.3 `AgentTaskEnvelope v1` 草案

```jsonc
{
  "schemaVersion": "tiny-todo.agent-task/v1",
  "$schema": "tiny-todo://schemas/agent-task/v1",
  "taskUri": "tiny-todo://projects/tinytodo/tasks/task_abc",
  "generatedAt": "2026-12-19T09:40:00.000Z",
  "project": {
    "key": "tinytodo",
    "title": "TinyTodo",
    "repo": { "kind": "local", "target": "/Users/mac/.../Tiny-Todo" },
    "commands": { "test": "npx vitest run", "lint": "npx oxlint", "build": "npm run build" },
    "docs": ["README.md", "AGENTS.MD", "Stage/init.md"]
  },
  "task": {
    "id": "task_abc",
    "title": "……",
    "notes": "……（有界摘要）",
    "stage": "doing",
    "priority": 1,
    "deadline": "2026-12-26",
    "proposalId": "proposal_x",
    "acceptance": [
      { "id": "check_1", "title": "……", "required": true, "done": false }
    ],
    "reviewNote": "上次退回原因（如有）",
    "stageUri": "tiny-todo://projects/tinytodo/stages/Stage84.md"
  },
  "workflow": {
    "template": "matt-pocock-six-step",
    "step": "implement",                  // 枚举或自定义字符串，由模板定义
    "stepIndex": 4,
    "proposalUri": "tiny-todo://projects/tinytodo/proposals/proposal_x",
    "dependsOn": ["tiny-todo://projects/tinytodo/tasks/task_spec"],
    "inputs": [
      { "kind": "memo", "uri": "tiny-todo://memos/memo_spec", "required": true },
      { "kind": "stage", "uri": "tiny-todo://projects/tinytodo/stages/Stage84.md", "required": false }
    ],
    "outputs": [
      { "kind": "commit", "required": true },
      { "kind": "verification", "required": true },
      { "kind": "stage", "required": true, "instruction": "write Stage/StageN.md and set stageUri" }
    ]
  },
  "agent": {
    "profile": "implementer",             // grill-interviewer | spec-writer | ticket-planner | implementer | reviewer | retro
    "rolePrompt": "可选：本次角色补充说明",
    "requiredCapabilities": ["git-worktree", "filesystem-write", "tests"],
    "suggestedTools": ["record_verification", "report_run_progress", "ask_human", "update_task"],
    "limits": { "maxTurns": null, "timeoutSec": 900 }
  },
  "checkpoints": [
    {
      "id": "cp-review",
      "when": "before-done",              // before-start | before-write | before-done
      "kind": "human-review",             // human-review | consultation | approval
      "description": "完成后以 review: true 交为待验收；人接受或退回，不自动完成"
    },
    {
      "id": "cp-ambiguous",
      "when": "on-ambiguity",
      "kind": "consultation",
      "description": "遇到未决问题用 ask_human（选项 + 推荐 + 风险）等待回答"
    }
  ],
  "evidence": {
    "requireCommands": true,
    "requireTests": true,
    "requireDiff": true,
    "requireStageUri": true,
    "requiredFields": ["commit", "branch", "worktree", "stageUri", "machine", "model"]
  },
  "writeback": {
    "mode": "submit-only",
    "submitTool": "submit_agent_report",
    "validator": "internal-autopilot-pi",
    "pollTool": "get_agent_submission",
    "taskUpdateTool": "update_task",
    "verificationTool": "record_verification",
    "progressTool": "report_run_progress",
    "humanInboxTool": "ask_human",
    "stageUriRule": "tiny-todo://projects/<key>/stages/<file>",
    "note": "外部 Agent 不具备 task 写权限；以上 update/verification 等只能由内部 pi 验证代理执行"
  }
}
```

**构建规则（P0 纯函数，不新增表）**：

- 默认 envelope 由现有 `Task` / `Project` / 项目 `project.json`（commands）/ checklist / `reviewNote` / `stageUri` / 关联 proposal / 现有 `buildDispatchPrompt` 规则派生；没有新字段时也能生成最小可用的 envelope。
- 需要 workflow / role / gates 时，P1 增加可选的 `Task.agentSpec`（additive JSON 对象，进 Library JSON payload 与 board.json，和 `branch/worktree/stageUri` 一样做 normalize 与长度/枚举限制，不新增 SQLite 表）；或先由 workflow 模板/Proposal 步骤推导。
- Envelope 大小设硬上限（如 16–32 KB）；`notes` 只放截断摘要，完整内容用 URI；不包含 token、绝对凭据、日志正文。
- 验证路径：MCP `resources/read` 返回前用共享 normalizer/schema 校验；`get_task` 增加可选 `view: "agent"` 复用同一 builder；给外部 Agent 的文档写清"先读 `$schema` 校验 `schemaVersion`"。
- 旧契约兼容：默认不带 `view=agent` 的 task resource 输出不变（`presentTask` 现有字段），只在 agent view / 新字段上做增量。

### 4.4 传递/使用流程（外部 Agent 视角）

```text
Human / 编排器
   │  给出 Task URI（可带 ?view=agent）或复制 handoff 命令
   ▼
外部 Agent Harness（T3 / OpenCode / Claude Code / Codex / pi / 自定义）
   │  0. 使用只读外部 MCP token（无 update_task / create_task / delete 等写权限）
   │  1. MCP tools/list + capabilities → 确认 schemaVersion/工具可用
   │  2. resources/read(tiny-todo://...?view=agent) 或 get_task({view:'agent'})
   │  3. 校验 schemaVersion / requiredCapabilities / checkpoints
   │  4. 认领任务（P1 租约），在 per-run worktree / 自己的分支工作
   │  5. 提交：submit_agent_report { taskUri, baseUpdatedAt, changes, evidence, artifacts, ... }
   │         （只写入待校验队列，不直接修改 Library / task card）
   │         + get_agent_submission 轮询校验/落卡结果；需要人决策时在 submission 中带 consultation 请求
   ▼
本 App autopilot（internal pi，持有内部 token / 受限写工具）
   │  6. 校验 schema + 语义（Stage/commit/证据/权限/版本）；通过后代理写回 task card
   │     失败/需人确认 → 拒绝原因 / Decisions 队列（不污染 task）
   ▼
Tiny-Todo 控制面：任务卡 / 决议 / 人类信箱 / 证据 / 运行清单 / Stage 审计
```

**为什么不让 URI 直接带整个 schema**：如果 URI 变成 `tiny-todo://...?schema=<urlencoded JSON>`，会导致复制/分享困难、URL 长度限制、消息/路由 layer 丢 query、schema 与任务数据不一致，以及无法做版本校验；而 `?view=agent` 只增加一个窄而可缓存的表示选择器，身份仍唯一。

---

## 五、问题 3：与复杂流程的融合（六步法 / 多 Agent / 人类检查点）

### 5.1 现成零件与缺口

Tiny-Todo 已经具备六步法需要的"大脑"：

- **Proposal 嵌套 + 阶段卡**：①–⑥ 六张阶段卡、③ `/to-tickets` → 子提案、④ `/implement` 聚合徽标（`src/shared/proposals.ts`、`site/workflow.html` 图 4）。
- **对齐产物**：① 阶段卡置顶 memo `GLOSSARY` / `ADR` / `Open Questions`，`get_alignment` 给 `ready` / `blockingQuestions`（`docs/for-agents.md` §8）。
- **人类信箱**：`ask_human` 结构化选项、`answer_consultation` 写 `consult-answered` 决议；`review: true` 待验收 / 退回 `reviewNote`；`ResolutionRecord` 全量留痕。
- **协作修订**：锚定评论、人工介入、计划账本、审批/证据门禁（Stage 81/78/56）。
- **执行隔离与审计**：per-run worktree/分支（Stage 84）、`RunManifest`、Stage URI（Stage 85）、commit/branch/worktree/stageUri 写回。
- **可寻址协议**：Task / Proposal / Memo / Stage 全部有 `tiny-todo://` URI，跨流程可互相引用。

缺的不是新实体，而是**步骤契约的机器可读表达**、**Agent 认领/并行协议**与**平台适配层**。

### 5.2 六步法映射（推荐默认编排）

> 下表"输出（写回）"表示最终落盘的语义产物；**外部 Agent 的写入统一通过 `submit_agent_report` 提交**，由内部 pi 验证后代理写入（见第六节），不是外部 Agent 直接调用 `update_task` / `create_memo` 等写工具。


| 步 | 阶段卡 / 命令 | 建议 Agent profile | 输入（URI） | 输出（写回） | 人类检查点 / 门禁 |
| --- | --- | --- | --- | --- | --- |
| 1 | ① `/grill-with-docs` 澄清与决策 | interviewer / architect（可多个候选 Agent 轮流） | Proposal / 初始任务 / 项目文档 | 置顶 memo `GLOSSARY` / `ADR` / `Open Questions`；必要时 `ask_human` | 人通过 `review: true` 验收；`get_alignment.ready === true` 且 accepted 后 ② 才能开始 |
| 2 | ② `/to-spec` 写 Spec | spec-writer | import `get_alignment` 返回的 memo URI + ADR/D 编号 | 单一 `Spec · <topic>` 置顶 memo（目标/非目标/决策引用/模块边界/可验证验收） | 人审 Spec；不得重新提问/改动 ADR；退回写 `reviewNote` |
| 3 | ③ `/to-tickets` 拆票 | ticket-planner | Spec memo + 现有阶段卡 | 子 Proposal（`parentProposalId`）+ 票卡（含 `agentSpec`/blocking 边/验收/依赖） | 人确认票集合与阻塞边；父层只留阶段卡 |
| 4 | ④ `/implement` 实现 | implementer（可多模型并行按票分工） | 子票 + 规范 + 票的 `dependsOn` | 每票独立 worktree/branch 的 commit / `stageUri` / `record_verification` / `report_run_progress` / `update_task` | 每票 `review: true` 待验收；人接受/退回；不自动 merge/push |
| 5 | ⑤ `/code-review` 双轴评审 | reviewer（建议与实现者不同模型/不同 Agent） | 票的 commit diff + 证据 manifest + Spec/验收 | Standards memo + Spec memo（每轴最严重一条）+ 锚定评论/介入 | 人处理评论/退回；不合并成单一赢家；评审者不改那次 bug 的代码（retro 规则除外） |
| 6 | ⑥ `/retro` 复盘 | facilitator / retro | 会话摘要、决议、评论、lessons、Stage | Retro memo + 规则回写 `AGENTS.MD` / 文档 / 工具（`stageUri` 记录） | 人批准规则变更；规则合入后 Proposal `done` 并写 `proposal-close` 决议 |

**编排语义**：

- **Pull，而非 push**：Tiny-Todo 只维护"哪张卡可做、依赖是否满足、产物 URI 是否齐、gate 是否通过"；外部编排器 / 人 / 各 harness 自己拉取下一步。Tiny-Todo 不常驻调度外部 CLI。
- **步骤即卡片 + memo**：每一步的产物都是可寻址资源（memo / Stage / commit / 证据），下一步只吃上一步的 URI 与已解析结构，不读聊天记录。
- **人类检查点都在既有 Inbox**：`review: true`、`ask_human` 选项卡、必要的工具确认；不新建第二套审批 UI/队列。安全权限确认仍保持同步（不迁移为异步）。
- **状态可见**：Proposal 行展示阶段进度、④ 子票聚合 `child n/m`、待验收/阻塞数；`Decisions` 队列聚合待验收 / 咨询 / 失败运行 / 可收尾提案。

### 5.3 多 Agent 并行与交接

1. **按票并行、每票单写者**：票是并行单位（不是同一个任务卡）；每张票一个 Agent/模型，使用独立 worktree/分支（Stage 84 已有 `agent/run-*` 分支与回滚；外部 Agent 也可用自己 worktree，但要把 `branch/worktree/commit` 写回卡片/阶段文档）。
2. **认领 / 租约（P1）**：为避免两个 Agent 同时做同一张票，在 `AgentTaskEnvelope`/MCP 增可选 `claim_task(taskUri, agentId, runId, ttlSec)` / `release_task`（或只在 `AgentRun` manifest 记录 claim，不污染 Library schema）；过期可回收，写回前校验 claim 归属；单卡单写者仍是硬约束。
3. **依赖与阻塞边**：用 Proposal 嵌套 + 票间 `dependsOn`（可从 memo/自定字段或 `agentSpec` 读出）；只把 `dependsOn` 全部完成的票标为 ready；人可在 `ask_human` / 待验收卡上拍板放行。
4. **冲突与合并**：不同 Agent 分支各自提交；**不自动 merge/push**。由人在 code-review / 验收 gate 后执行合并，或后续在确认弹窗下做 fast-forward/PR。冲突时回到票卡 `reviewNote` 说明并让原 Agent 处理。
5. **不同 Agent 间交接**：上游产物用稳定 URI（memo/Stage/commit/Proposal）写进下游 envelope 的 `inputs`；不要求两个平台共享内存或会话——Tiny-Todo 是"公告板 + 契约 + 审计账本"。

### 5.4 平台适配与 handoff 模式

| 平台 | 推荐定位 | P0/P1 接入方式 | 边界 |
| --- | --- | --- | --- |
| **T3 Code** | 已接入的只读发现；可升级为外部线程 handoff | 复用 `backend/t3`：runtime descriptor + token 配置，列项目/线程、按 task URI/标题匹配；handoff 只生成"给已有 T3 线程的草稿/提示"或用户确认后调用 `t3 thread send` | 不把 T3 前端搬进 Tiny-Todo；不默认写 T3 线程；token 不落库 |
| **OpenCode** | 本机可选外部执行器 | 探测 `opencode.json`/`service.json` 与 `opencode mcp list`；Settings 提供 `mcp.servers` 片段；可选 `opencode run -w` 从票生成新 worktree/session（需用户确认） | 不管理账号/服务 password；不后台常驻 |
| **pi** | 内置 seat（已存在）+ 可选外部 MCP client | 现有 `seat:send` / autopilot 已用 `buildDispatchPrompt`；可把 envelope 摘要注入派单 prompt，仍保留人类权限门 | 不改 pi-only 收缩定位；不引入多 CLI 驱动 |
| **Cora Atlas** | 同源项目管理合作方 | 读其 `~/Library/Application Support/com.cora.atlas/mcp.json` 描述文件；跨应用用 URI/MCP 而非私有数据库耦合 | 避免两套 project manager 争抢 `.ProjectTask` / `.cora` 项目注册（docs 已有边界说明） |
| **通用 MCP 客户端（Claude Code / Codex / Cursor / 自定义）** | 手动配置优先 | Settings 复制 `mcp.json` 片段（HTTP streamable + Bearer）或 `curl` fallback；任务卡复制 `?view=agent` handoff URI；文档 `docs/for-agents.md` 教读取 envelope/写回 | 不自动改各客户端的 `.mcp.json` / `config.toml`；不存储其会话凭据 |
| **ACP Registry / ACP agents** | 观察 / P2 | 仅提供发现目录与安装建议（ACP Registry JSON）；**不在 App 内实现 ACP client/server**（否则重新长成 harness，违背 Stage 73） | 若未来用户明确要用 ACP 执行器，做成外部 launcher/adapter，而不是核心依赖 |

---

## 六、权限边界：外部 Agent 只提交，autopilot（pi）验证并代理写回

这条规则是本方案的安全核心之一：**外部 Agent（T3 / OpenCode / Claude Code / Codex / 通用 MCP 客户端）拥有"读 + 提交候选结果"的权力，没有直接写 task card 的权力；task card 的最终写入由本 App 的 autopilot Agent（目前是内部 pi）在验证 schema 逻辑与语义后代理完成。**

### 6.1 现状缺口（为什么现在权限不够）

当前实现只有一个 MCP token 与一套全局工具策略：

- `backend/mcpService.ts` 把唯一的 `mcpToken` 写进 `mcp.json` 的 `config.mcpServers.todo.headers.Authorization`，所有外部 Agent 共用它；
- `backend/mcp.ts` 的 `authorize()` 只比较 `Bearer token`，`tools/list` / `tools/call` 只受全局 `options.toolPolicy()` 约束，**没有"调用者角色"概念**；
- `backend/mcp/dispatch.ts` 的 handler 直接执行 `update_task` / `create_task` / `complete_task` 等写操作，不区分是内部 pi 还是外部 Agent（**注意：前面阶段人工通过 MCP 写回任务卡的路径也使用同一 token**，改造需要迁移）；
- `src/shared/mcpTools.ts` 只把工具标为 `read/write/destructive`，没有 `externalAllowed` / role 字段；
- `backend/seatRuntime.ts` 启动 pi 进程时只传 `cwd/args`，还没有专用的内部 MCP 凭据注入通道（pi 若连 Tiny-Todo MCP，需通过会话级配置/环境变量拿到内部 token）。

因此当前外部 Agent 可以直接 `update_task` / `record_verification` / `delete_task`，无法保证"写入经过验证与审计"。

### 6.2 目标架构

```text
                 ┌──────────────────────────── 外部 MCP token（只读 + submit） ───────────────────────────┐
外部 Agent ─────▶ │ tools/list: 只列 read 工具 + submit_agent_report + get_agent_submission                 │
（任何 harness）   │ tools/call: 写工具（update_task/create_task/delete/...）直接拒绝；                         │
                 │ submit_agent_report 只写 machine-local 待校验队列 agent_submissions，不改 Library           │
                 └─────────────────────────────────────────────────────────────────────────────────────────┘
                                                        │ pending submission
                                                        ▼
                 ┌────────────────────────── 本 App 内部（autopilot → pi） ────────────────────────────────┐
                 │ 1. 确定性预校验（纯函数，不信任 LLM）：JSON Schema / 字段白名单 / 版本 / 范围 / 关系        │
                 │ 2. 内部 pi 校验运行（internal token / 受限工具集）：读取 envelope + 提交 + 当前卡片 + 仓库   │
                 │    → 语义校验：Stage/commit/证据/验收/权限/门禁；输出 approve/reject/needs_human           │
                 │ 3. 后端硬校验并原子 apply：只允许提交里出现且被批准的字段；baseUpdatedAt 冲突拒绝           │
                 │ 4. 审计：submissionId / validator run / 变更摘要 / 拒绝原因；写 Resolution/Audit/AgentRun   │
                 └─────────────────────────────────────────────────────────────────────────────────────────┘
                                                        │ applied
外部 Agent ◀── get_agent_submission(submissionId) 查询结果、拒绝原因、是否需要人回答 ──────────────┘
```

**核心原则：LLM 不是安全边界。** pi 负责"语义验证 + 代理写入"的动作与判断，但 schema/字段白名单/版本/权限/原子落库由后端确定性代码强制校验；pi 不能发明字段、绕过版本检查或覆盖人类改动。

### 6.3 角色与凭据模型

| 凭据 / 角色 | 谁持有 | 能做什么 | 不能做什么 / 存储 |
| --- | --- | --- | --- |
| **external token** | 写入 `~/Library/Application Support/com.todo.desktop/mcp.json`，给外部 Agent 配置 | 读工具/资源（`list_*` / `get_*` / `board` / `get_alignment` / `capabilities` 等）；`submit_agent_report`；`get_agent_submission`；读取自己的提交结果 | 不能调用任何 direct task/proposal/memo/run/blackboard 写工具；不能读 internal token；可轮换，可被 `mcp.json` 暴露（与现在相同级别） |
| **internal token** | 仅 App 启动时生成（每次启动可轮换/临时），只注入 App 自己 spawn 的 pi seat（不写入 `mcp.json`、不参与 Library 同步、不出现在日志/错误/`capabilities` 返回值） | 全部内部写工具（包括 `apply_agent_submission` 与现有 `update_task` / `record_verification` / `create_memo` 等）；仍受人类策略/确认门禁与后端校验 | 外部无法获得；不落盘到用户可分享文件；不进入 `mcp.json` 的 `config` |
| **human** | App UI / 本机输入 | 在 UI 上验收/退回、编辑任何字段、回答 consultation、执行删除等；需要时用确认弹窗 | 人类不需要 token；MCP 工具不提供"人类直写"旁路 |

**pi 注入方式（P0 可落地）**：

- 为每次 pi session 创建临时 agent 配置目录（`pi --agent-dir <app-data>/pi-sessions/<runId>/config`，配合 `--session-dir`），生成该目录下的 `mcp.json`，用 `pi mcp add --url <internal loopback endpoint> --header "Authorization: Bearer ${TODO_MCP_INTERNAL_TOKEN}"` 等价的 `bearer_token_env_var` 引用；`seatRuntime` spawn 环境只在该子进程注入 `TODO_MCP_INTERNAL_TOKEN`（短生命周期），父进程/页面不暴露。
- 外部 Agent 继续用 `mcp.json` 的 external token；`Settings → MCP` 明示 "External token is read-only + submit；task writes are proxied by autopilot (pi)"，并保留 curl fallback 说明。
- 如果暂时无法改 pi 的 MCP 配置注入，也可先让 pi 走 App 内部 `dispatchTodoTool` 服务层（直接进程内调用，不经过 HTTP token）——但**必须给内部调用携带 `role: 'internal'` 上下文**，不能退回无角色全局 token。
- 角色解析放在 `backend/mcp.ts` 的 `authorize()` 返回 `{ role }`；`effectiveToolDefinitions(policy, role)` 与 `callTool(name, args, { role })` 双处检查。外部角色调用写工具返回明确错误（`External agents cannot write tasks directly; call submit_agent_report`），而不是只从 `tools/list` 隐藏。

### 6.4 外部提交契约：`AgentReportSubmission v1`

外部 Agent 只调用两个提交相关工具（P0 新增，加入 `MCP_TOOL_METADATA` / 家族）：

- `submit_agent_report(input)`：校验基本形态（schemaVersion / 大小上限 / taskUri 存在 / external 身份）后落 `agent_submissions` 待校验队列，返回 `{ submissionId, status: 'pending', receivedAt }`；**不修改 task / memo / proposal / Library**。
- `get_agent_submission(submissionId)`：只读查询状态、校验结果、拒绝原因、是否需要人类回答（供外部 Agent 轮询）。

```jsonc
{
  "schemaVersion": "tiny-todo.agent-report/v1",
  "submissionId": "sub_20261219_abc",          // 幂等键；重复提交返回已有状态
  "taskUri": "tiny-todo://projects/tinytodo/tasks/task_abc",
  "baseUpdatedAt": "2026-12-19T09:40:00.000Z", // 乐观并发：卡片已被别人改过则拒绝重读
  "agent": {
    "platform": "t3-code",                     // 来自 Settings → Agent 平台（仅审计/展示，不能当权限）
    "model": "provider/model",
    "sessionId": "thread-...",
    "runId": "seat_..."                        // 可选，平台自己的 run 标识
  },
  "kind": "work-result",                       // work-result | task-update | consultation | progress | memo-proposal
  "summary": "完成实现并跑通测试（≤500 字）",
  "taskPatch": {
    "commit": "b44685a",
    "branch": "agent/run-seat_x",
    "worktree": "/path/to/main-run-x",
    "stageUri": "tiny-todo://projects/tinytodo/stages/Stage85.md",
    "notesAppend": "## 结果\n……",
    "checklistTicks": [{ "id": "check_1", "done": true }],
    "reviewRequest": true                      // 只是请求交验；由校验/人决定
  },
  "evidence": {
    "source": "agent",
    "commands": [{ "command": "npx vitest run", "exitCode": 0, "summary": "86 files passed" }],
    "tests": { "total": 828, "passed": 828, "failed": 0, "summary": "828 passed" },
    "failures": [],
    "diff": { "files": 5, "insertions": 120, "deletions": 8 }
  },
  "artifacts": [
    { "kind": "stage", "uri": "tiny-todo://projects/tinytodo/stages/Stage85.md" },
    { "kind": "memo",  "title": "Spec · …", "body": "…" }   // 如需创建/更新 memo，走代理写入
  ],
  "consultation": {                            // kind=consultation 时：请求人回答；不直接写 task
    "question": "…",
    "options": [{ "label": "A", "tradeoff": "…", "recommended": true }, { "label": "B" }],
    "recommendation": "A",
    "riskNote": "…",
    "blocking": true
  }
}
```

**字段白名单与禁止项**：

| 类别 | 允许外部提交的字段 | 仅内部/人类可改（外部禁止提交或直接忽略/拒绝） |
| --- | --- | --- |
| task 提交信息 | `commit` / `branch` / `worktree` / `stageUri` / `reviewRequest` / `notesAppend` / `checklistTicks`（须对应证据） | `title` / `status` / `stage` / `projectId` / `proposalId` / `priority` / `deadline` / `deletedAt` / `completedAt` / `reviewNote` / 任务 schema 字段增删 |
| 证据 | `commands` / `tests` / `failures` / `diff` / manifest 摘要（复用现有 `RunVerification` 上限与 normalizer） | 任意 stdout/stderr 日志正文、密钥、环境变量值、命令参数全文 |
| 产物 | Stage URI（必须存在于项目 `Stage/` 且匹配项目 key）、commit sha（正则 + 仓库可解析）、待创建 memo（标题/正文上限） | 直接改 `board.json` / SQLite / 其他 task / 项目配置 / 删除任何实体 |
| 人类决策 | `consultation` 请求（问题 + 1–4 选项 + 推荐 + 风险 + 证据链接） | 直接回答、直接设置 `reviewAt` / `done` / 删除、创建决议记录 |

> 说明：`reviewRequest: true` 是"请求交验"，可以由内部 pi 校验后调用 `update_task { review: true }`；但"验收通过 → done"、"退回"，以及删除/项目迁移等仍由人操作（与现有测试门禁/权限语义一致）。

**存储与幂等**：

- `agent_submissions` 建议为 **machine-local**（本地 SQLite 独立表或 app data JSON；**不放进 Library / board / 同步**），字段：`id / taskId / projectId / payload (bounded JSON) / status / reasons[] / decision / validatorRunId / receivedAt / decidedAt / appliedPatch? / clientInfo`。保留期可设 30 天或自动清理。
- `submissionId` 幂等：相同 id + 相同内容返回原状态；相同 id + 不同内容拒绝 `IDEMPOTENCY_CONFLICT`。
- `baseUpdatedAt` / task revision 乐观锁：不匹配返回 `STALE_TASK`（附当前 task `updatedAt`），要求外部重新读 `?view=agent` 后重新提交；human 修改永远优先，不会被外部并发覆盖。
- 大小/速率限制：submission ≤ 32 KB、memo ≤ 20 KB、evidence 复用 `RUN_FAILURE_LIMIT` 等上限、每任务/每分钟提交限流；超限结构化拒绝。

### 6.5 验证与代理写入流程（autopilot / pi）

#### 第 1 层：确定性校验（纯函数，先于 LLM）

新增共享模块（如 `src/shared/agentSubmission.ts`），`validateAgentSubmission(library, envelope, submission, context)` 返回 `{ ok, errors[], warnings[], requiresHuman[] }`：

1. JSON Schema 校验（`schemaVersion`、必填/长度/枚举）；拒绝未知顶层字段与不允许的 `taskPatch` 字段；
2. 目标解析：`taskUri` → task/project 存在、未删除；`baseUpdatedAt` 与当前 task 一致；提交者角色/平台合法；
3. `stageUri` 必须解析到该项目 `Stage/` 下真实文件（复用 Stage 85 `matchStageDoc` / `projectDocs`），且 `stageUri` 与 `artifacts` 一致；
4. `commit` 必须是仓库可解析的 sha（`git cat-file -e` 或既有 graph/cache），`branch`/`worktree` 若存在需匹配 `git worktrees` / manifest 记录；不得指向主树之外的任意路径；
5. `evidence` 由现有 `normalizeRunVerification` 归一化并检查非空/上限；禁止日志正文、stack、token、超大字符串；
6. `checklistTicks` 仅允许把结合证据的项置 true；若任务要求 evidence 而证据为空，标记 `requiresHuman`/warning；
7. 幂等/冲突/限流检查；任何失败 → 队列状态 `rejected`（不进入 pi，绝不落卡）。

#### 第 2 层：pi 语义校验与代理写入（本 App autopilot）

- 触发：`agent_submissions` 队列中出现 `pending` 且 deterministic 校验通过 → 创建一个内部 `AgentRun`（`agentName` 可记 `pi` + `submissionId` 关联）或专用 validation job，使用 **internal token / 受限 validator profile**。
- **最小权限校验 profile**：pi 只获得读取仓库/卡片/证据的工具 + 专用内部工具 `apply_agent_submission`（以及失败时发 `ask_human`），不给通用 `delete_task` / `create_project` / `write_project_file` 等能力；是否允许 pi 直接调用 `update_task` 取决于实现：P0 推荐专用 `apply_agent_submission` 由后端原子应用，pi 只提交结构化决策，避免 LLM 越权。
- pi 检查（语义/逻辑，不替代确定性校验）：
  - `stageUri` 指向的 Stage 文档内容是否与 `summary` / 验收项 / `commit` 改动相符（例如 Stage 中写明需求/实现/验证，且不是空文件或旧 Stage）；
  - `commit` diff / 修改文件是否支持 `evidence.commands` / `tests` / `diff` 的结论；失败测试是否被错误宣称通过；
  - `checklistTicks` 是否有证据支撑；未满足 required 项时是否应拒绝/退回；
  - 是否违反 workflow 门禁（例如六步 ② 依赖 ① `get_alignment.ready`、④ 票依赖阻塞边、⑤ 评审完成）；
  - 是否存在需要人类拍板的歧义/冲突/越界（`needs_human`）。
- pi 输出结构化结果（经专用工具，不是自由文本）：
  ```jsonc
  {
    "submissionId": "sub_…",
    "decision": "approve",            // approve | reject | needs_human
    "reasons": ["Stage85 与 3 个改动文件一致；828 tests 与 manifest 匹配"],
    "applyPlan": {                     // 只能引用 submission.taskPatch/evidence/artifacts 中已出现的字段
      "taskPatch": { "commit": "b44685a", "branch": "agent/run-…", "stageUri": "tiny-todo://…" },
      "reviewRequest": true,
      "memoProposals": [{ "title": "Spec · …", "body": "…" }]
    }
  }
  ```
- **后端再次校验（最后防线）**：
  - `applyPlan` 必须是 submission 的子集/允许字段（值不得被 pi 改写）；再次检查 `baseUpdatedAt`/锁；`store.write` 原子应用；
  - 通过后写 `AuditEvent`（submissionId、原提交者、校验 runId、应用字段摘要、前后值摘要）+ 关联 `AgentRun`（校验运行记录）+ 任务卡时间线/ReviewPanel 可见校验摘要；不把大段 submission 原文复制进 Library（只存有界摘要/URI）；
  - `decision: reject` → submission `rejected` + 原因；`needs_human` → 写一条 `Consultation`（复用现有 `ask_human`，进入 Decisions 队列）并挂起 submission；人回答后（`answer_consultation` 写决议）再回到 pi/应用流程；
  - 任何失败/超时/冲突都不改 task card；外部通过 `get_agent_submission` 读取状态与原因。
- 校验运行本身也可回滚/可审计：pi validator 的临时目录/工作区不污染项目主树；记录 `AgentRun` manifest（不要求修改代码；默认只读校验）。

### 6.6 为什么不让外部 Agent 直接写（收益）

| 风险 | 直接外部写 | 外部 submit + pi 代理写 |
| --- | --- | --- |
| 幻觉/格式错误写入卡片 | 直接污染 Library | schema + 语义双校验，失败不落卡 |
| 越权改 `status/stage/projectId/deletedAt` | 现有工具全开可做 | 字段白名单 + 内部角色 + 后端硬校验 |
| 并发覆盖人类修改 | 最后写入者胜 | `baseUpdatedAt` 乐观锁 + 拒绝重读 |
| 不可信的 Stage/commit/证据声明 | 只能靠人发现 | deterministic 校验 + pi 语义核对 + 审计 |
| 恶意 prompt/提交内容注入 | 无可控面 | submission 视为不可信数据；pi 受限工具 + 绝不由提交内容执行命令 |
| 多平台行为不一致 | 各 Agent 各写一套 | 统一 `AgentReportSubmission v1` + 统一审计/拒绝原因 |
| 迁移成本 | 零 | 需要角色 token + 提交队列/校验器；P0 先做小闭环，外部写工具保留给内部/人类确认流程 |

### 6.7 落地拆分与验收（补充到路线图）

**P0（与 envelope 同阶段，最小闭环）**

1. `backend/mcp.ts` / `backend/mcpService.ts`：`McpOptions` 增加 token→role（external/internal）解析；`mcp.json` 只写 external token；internal token 运行时生成、通过 pi 临时 `--agent-dir` 配置 + 子进程环境变量注入；external 角色在 `tools/list` 移除 / `tools/call` 硬拒绝所有写工具（含 `update_task/create_task/complete_task/move_task/delete_task/create_memo/...`）。
2. 新增工具 `submit_agent_report` / `get_agent_submission`（`src/shared/mcpTools.ts` 元数据 + `backend/mcp/tools/submissions.ts` + dispatch 接入；工具数与 governance 测试同步更新）；`capabilities` 返回 `agentWrite: { external: 'submit-only', validator: 'internal-pi' }` 与当前 schema 版本。
3. machine-local `agent_submissions` 队列 + `validateAgentSubmission` 纯函数（schema + 白名单 + 版本 + stage/commit/worktree 关系）+ 拒绝原因；不写 Library。
4. internal pi 校验/代理写入闭环：pi 校验 run + `apply_agent_submission` 受限工具（或复用内部写工具但后端按 applyPlan 子集校验）；应用后写 Audit / AgentRun；`needs_human` 建 Consultation；测试覆盖：external 调 `update_task` 被拒、合法 submit 经 pi 落卡、schema/字段/版本/Stage/commit 失败不落卡、幂等重复提交、并发冲突、需人回答。

**P1**

- Settings → Agent 平台展示 external/internal 权限说明 + 提交队列/校验历史（只读面板：submissionId、来源平台、校验结论、应用字段摘要）；外部 Agent handoff 文档改教 `submit_agent_report` 而不是直接写工具。
- pi 校验 profile/skill 模板（六步语义检查表）；`apply_agent_submission` 支持 memo/proposal/ticket 批量代理写回；任务详情展示"外部提交 → pi 校验 → 已代理写入"时间线（复用 audit/AgentRun，不在 P0 新 Library 集合）。
- 多 Agent 认领/租约与提交合并冲突策略；按平台限流/配额。

**P2**

- 让用户可选"本机受信任的外部 CLI 使用 internal token"（显式确认 + 审计，默认关闭；不放进 `mcp.json` 通用配置）；
- 其他写入类型（proposal 状态、删除等）经人类确认的代理通道；与六步流程的更细粒度审批策略。

**验收标准**：

- 用 `mcp.json` 的外部 token 调用 `tools/list` 看不到任何 direct task 写工具；直接 `tools/call update_task` 返回明确拒绝；
- `submit_agent_report` 合法提交 → 队列 `pending` → 内部 pi 校验运行（可在审计/运行记录中看到）→ 任务卡字段/State 原子更新，且 `commit/branch/worktree/stageUri/evidence` 与提交一致；
- 非法 schema / 越权字段 / 过期 `baseUpdatedAt` / 不存在 Stage / 不可解析 commit / 不可信证据 → 不修改任务卡，submission `rejected` 且有可读原因；
- 需要人确认的提交进入现有 `Decisions`（consultation），人回答后才继续；外部无任何绕过直接写卡的路径；
- 全部既有测试（含 MCP 工具计数/治理、autopilot、worktree、stage URI）通过，并新增角色权限/提交校验/代理写入测试。

---

## 七、实施路线图与验收

### P0（本轮可落地，改动小、收益直接）

| # | 交付 | 落点（建议） | 验收 |
| --- | --- | --- | --- |
| P0-1 | **AgentTaskEnvelope v1 纯构建器 + JSON Schema** | 新 `src/shared/agentTask.ts`（纯函数，输入 Library/Task/Project 或 presentTask，生成 envelope）+ `schemas/agent-task.v1.schema.json`/`docs`；单测覆盖最小任务、六步票、截断/上限/无敏感字段 | 同一任务默认 `get_task` 不变；`buildAgentTaskEnvelope` 稳定、无 token、≤32KB、可被 schema 校验 |
| P0-2 | **agent 视图 entry** | `backend/mcp.ts` resources/read 支持 `?view=agent`（或新增 `tiny-todo://.../tasks/{id}/handoff` 资源模板）；`get_task` 可选 `view?: 'agent'`；`capabilities` 返回 schema 版本与 view 说明 | MCP 客户端读 task URI + `view=agent` 返回 envelope；错误/未知 task 结构化错误；不破坏现有 `presentTask`/路由；App 打开同一 URI 仍正常 |
| P0-3 | **文档与六步契约** | `docs/for-agents.md` 新节：如何发现/读取 envelope、六步各步的 profile/输入/输出/gate、写回清单；`docs/for-agents.md` §8 链接 envelope；任务卡 WorkSection 增加"复制 Agent handoff URI / 复制 envelope"（可复用 TaskDetail copy menu） | 外部 Agent 只看文档+URI 能完成一张票的读取→执行→写回→交验；现有测试全绿 |
| P0-4 | **Agent 平台设置页（只读发现 + 配置复制）** | 设置新分区/面板：列出已配置/探测到的平台（T3/OpenCode/pi/Cora/Tiny-Todo/通用），状态/能力/source；复制当前客户端 MCP 配置片段（可切换 Claude Code / Codex / OpenCode / pi / 通用 JSON），复制 handoff 命令；token 不落 Library、不回显 | 不自动改外部配置/不安装 CLI；T3 无 token 显示 needs-auth；所有展示字段脱敏；UI 单测 + 既有 `AgentSettings` 不回归 |
| P0-5 | **外部只提交 + pi 验证代理写回**（详见第六节 6.7） | `backend/mcp.ts`/`mcpService.ts` token→role（external/internal）；external 只读 + `submit_agent_report`/`get_agent_submission`；internal token 仅注入 pi seat；`agent_submissions` 本地队列 + 纯函数 schema/字段/版本/Stage/commit 校验；internal pi 校验 + 受限 `apply_agent_submission` 原子落卡 + Audit/AgentRun；external 写工具硬拒绝 | external 调 `update_task` 被拒；合法 submission 经 pi 校验后落卡；非法/过期/越权提交不改卡；幂等/冲突/需人确认路径有测试；`mcp.json` 不含 internal token |

### P1（有了真实多 Agent 需求后）

1. **`HarnessAdapter` 抽象**：把 `backend/t3` 抽象为 `probe()` + 只读能力；新增 OpenCode/pi/Cora 适配（只读探测 + 手动配置复制）；machine-local `agentPlatforms` store + 测试（不把 secrets 写入任何同步数据）。
2. **`Task.agentSpec`（可选 additive）**：normalizer/limits/board 导入导出/表单（可选高级折叠）；供六步模板写 `profile/gates/outputs/requiredCapabilities`；不升 schema 表，旧库默认空。
3. **Proposal workflow 视图** `?view=workflow`：返回阶段卡、子提案、依赖/阻塞边、各步状态与产物 URI（从现有 Proposal/Task/Memo/Resolution 派生）；给外部编排器读取。
4. **认领/租约 & 并行票**：`claim_task` / `release_task`（或 run manifest 内的 claim 记录）+ 每票 worktree；明确"单票单写者、不同票可并行"；旧单飞/队列回归保持。
5. **可选确认式 handoff**：T3/OpenCode 选中目标线程/项目/模型后，经确认写入草稿消息（仅草稿/显式确认发送；记录到 `ResolutionRecord`/审计，不把 token 存库）。
6. **提交校验中心 UI / 审计**：Settings 或任务详情展示"外部提交 → pi 校验 → 已代理写入"时间线、拒绝原因、重试；pi validator profile/skill 模板与六步语义检查表；memo/proposal/ticket 批量代理写回；任务详情可回看 submissionId / validator runId。

### P2（观察/触发条件）

- ACP Registry 作为"推荐外部执行器"目录 + 外部 ACP launcher 适配（仅在用户明确要求接入 ACP 时）；
- 多模型分叉/评审/融合（HMDD）扩展；审批可复现率（M8 剩余子项）；跨机器平台发现；
- 不做的：内置多 CLI Harness、统一自动安装器、全盘 secret 扫描、自动 merge/push、Teams 画布/fleet。

---

## 八、风险与边界

1. **自动发现不是"全自动"**：把找不到/未鉴权状态如实展示（`needs-auth` / `manual-only`），不要让用户以为"没显示就是不能用"或"点一下就能自动连上"。
2. **凭据边界**：扫描外部配置文件时可能遇到 token/password（如 `~/.claude.json` 含登录会话、OpenCode `service.json` 含 password、`~/.pi/agent/auth.json`）；只检查结构与存在性，绝不写入 Library/board/日志/错误信息。需要凭据时只存 **引用名**（环境变量 / 用户手动粘贴到本机 `.env`）。
3. **外部配置不被覆盖**：参考 AgentsRoom 的 `preserveMcpJson` 原则，Tiny-Todo 默认只复制片段/给命令，不替用户改客户端的 MCP 配置（避免破坏用户已有 server 与项目 `.mcp.json`）。
4. **不自动执行发现到的 harness**：外部 CLI 的启动、权限、工作目录由用户或外部编排器决定；Tiny-Todo 不自动 spawn 任意命令，不自动把任务写入 T3/OpenCode 线程（handoff 必须显式确认）。
5. **schema 演进与不可信输入**：外部 Agent 提交的 `agentSpec`/memo/evidence 均按不可信输入做长度/枚举/URI 校验；envelope 只含指针与摘要有界数据；不执行 schema 里的命令。
6. **角色与内部凭据边界**：external token 可以被 `mcp.json` 分享，因此必须只读 + 提交；internal token 只在内存/子进程 env 中短生命周期存在，不写 `mcp.json`、不写日志、不进 Library、不通过 `capabilities` 返回；`submit_agent_report` 的 payload 视为不可信数据，pi 校验时只读分析、不执行其中任何命令/链接。外部角色调用写工具必须 403/结构化错误，不能只靠 `tools/list` 隐藏。
7. **旧客户端迁移**：现有外部 Agent 习惯了直接 `update_task`，P0 切换到 submit-only 时需要明确发布说明与拒绝消息（附 `submit_agent_report` 示例）；人类 UI 与内部 pi 写入路径不受影响；`submit_agent_report`/`get_agent_submission` 计入 MCP 工具注册表与治理测试。
8. **与 Stage 73 定位一致**：Tiny-Todo 是任务/契约/审计控制面，不是 Agent Harness；新增能力优先"让外部 Agent 更容易读/写/停下等人"，而不是自己接管更多模型与终端。

---

## 九、参考来源与证据

### 本仓库

- `backend/mcp.ts`、`backend/mcpService.ts`、`backend/mcp/dispatch.ts`、`backend/mcp/tools/*`、`src/shared/mcpTools.ts`：MCP HTTP server、`mcp.json` 描述文件、token 鉴权、工具治理、`capabilities`、资源模板。
- `backend/seatRuntime.ts` / `src/shared/seats.ts`：pi seat 启动参数、策略与进程级 cwd（内部 token/临时 `--agent-dir` MCP 配置注入落点）。
- `backend/audit.ts`、`Stage/Stage81.md` / `Stage/Stage82.md`：审计日志、决议记录与人工介入留痕（代理写入审计复用）。
- `src/shared/uri.ts`、`src/lib/router.ts`、`src/lib/todoLinks.ts`：`tiny-todo://` 路由契约与资源寻址。
- `backend/t3/config.ts`、`backend/t3/client.ts`、`backend/t3/service.ts`、`Stage/Stage72.md`：T3 Code runtime descriptor、环境变量 token、只读 MCP 白名单与线程解析。
- `Stage/Stage73.md`、`docs/for-agents.md`（§12/§16）：pi-only 收缩与外部 Agent MCP 协作定位。
- `src/shared/alignment.ts`、`backend/mcp/tools/alignment.ts`、`docs/for-agents.md` §8：六步 ① 对齐产物与 `get_alignment` 门禁。
- `src/shared/consultations.ts`、`backend/mcp/tools/consultations.ts`、Stage 82：结构化 `ask_human` / 咨询 / `consult-answered` 决议。
- `src/shared/proposals.ts`、`site/workflow.html`（图 4 六步）：Proposal 嵌套、阶段卡识别、双轴评审与 Retro。
- `Stage/Stage80.md`、`Stage/Stage84.md`、`backend/runWorkspace.ts`、`Stage/Stage85.md`：运行清单、per-run worktree 隔离/回滚、Stage 文档 URI。
- 本机只读探查（2026-12-19）：`~/.t3/userdata/server-runtime.json`（T3 0.1.16，origin/port）、`~/.config/opencode/opencode.json` 与 `service.json` 结构、`~/.pi/agent/mcp.json` / `pi mcp list --help`、`~/Library/Application Support/com.cora.atlas/mcp.json`、`~/Library/Application Support/com.todo.desktop/mcp.json`；`t3 --help` / `opencode --help` / `pi --help` 的 CLI 子命令（未记录任何 token 明文）。

### 外部公开资料（2026-12 查阅）

- Agent Client Protocol — Registry：`https://agentclientprotocol.com/registry`；Registry 稳定公告（2026-03-09）：`https://agentclientprotocol.com/announcements/acp-agent-registry-stabilized`；registry JSON：`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`；format：`https://github.com/agentclientprotocol/registry/blob/main/FORMAT.md`。
- MCP 客户端配置差异与路径：`https://code.claude.com/docs/en/mcp`；`https://opencode.ai/docs/mcp-servers`；`https://userig.app/learn/mcp-config-file-locations`；`http://harnessnotes.com/config-locations`；`https://www.nofly.ai/blog/find-mcp-servers-on-developer-machines`（Claude Code / Codex / OpenCode / Cursor / Copilot 等配置格式与 scope 对照）。
- Agent Communication Protocol（同名 ACP，区别于 Agent Client Protocol）的 discovery 概念：`https://agentcommunicationprotocol.dev/core-concepts/agent-discovery`。
