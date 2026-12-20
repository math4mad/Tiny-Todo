# Tiny-Todo Agent Cookbook

> 入口索引：[`llms.txt`](../llms.txt)。本文件按“用户目标 → 工具序列 → 写回与验收”组织外部 Agent 的常用工作流；协议细节与完整契约以 [`docs/for-agents.md`](./for-agents.md)、[`docs/routes.md`](./routes.md) 和运行时 `capabilities` 为准。
>
> 约定：Tiny-Todo 是本地桌面应用，MCP 端点仅在 App 运行时可用。URL 与 bearer token 在 App 数据目录的 `mcp.json` 里（macOS：`~/Library/Application Support/com.todo.desktop/mcp.json`；Linux：`$XDG_DATA_HOME/com.todo.desktop/mcp.json` 或 `~/.local/share/com.todo.desktop/mcp.json`），**不要写死端口 7317**。

## 0. 开始之前：连接与自检

1. 读取 `mcp.json` 的 `url`、`authorization`（`Bearer <token>`）。
2. 第一次调用永远先读只读、常驻的 `capabilities {}`：

```json
{ "name": "capabilities", "arguments": {} }
```

   - 返回 `server { version, schema, protocol }`、11 个工具 family 及每个工具的 `access`（`read` / `write` / `destructive`）、`enabled`、`disabledBy`、`descriptionOverridden`，以及 `alwaysEnabled`。
   - 某个工具被禁用了：不要绕过，告诉人类去 **Settings → MCP · AI agents → MCP tools** 打开；直接调用会返回明确的 disabled 错误。
   - 工具描述可能被本机覆盖，以 `tools/list` / `capabilities` 的当前返回为准。

3. 只读定位项目与任务：

```json
{ "name": "list_projects", "arguments": {} }
{ "name": "list_tasks", "arguments": { "project": "tinytodo", "status": "all", "limit": 50 } }
{ "name": "get_task", "arguments": { "id": "task_…" } }
```

   `project` 参数接受项目标题、key 或 `tiny-todo://projects/<key>/tasks` 链接；**没有 `projectKey` 参数**（传了会被忽略）。写操作后建议读回确认。

## 1. 调研任务：来源 → finding → 报告 → follow-up

目标：把外部来源整理成 **Tiny-Todo 里可追踪、可复查的调研**（例如 `/tiny-todo-research` 的行为）。

1. 建卡片（先 `list_tasks { project, query: "调研：…" }` 查重）：

```json
{
  "name": "create_task",
  "arguments": {
    "title": "调研：<主题>",
    "project": "tinytodo",
    "tags": ["💻 Research"],
    "stage": "doing",
    "notes": "调研问题：<这次调研要回答什么>\n来源：<链接 / 片段摘要>\n范围：<看什么、不看什么>"
  }
}
```

2. 取证：网页抓原始页面，记录标题、URL、访问日期与原文事实；未验证的内容明确写“未能验证”；对照仓库代码时区分“代码现状 / 外部证据 / 推论”。
3. 写报告文件：在项目仓库的 `Research/<主题>.md` 新建报告（不要改写无关旧报告），顶部写：

```markdown
# <报告标题>

> 来源：<链接 / 片段 / App 信息>
> 关联任务：`tiny-todo://projects/<project-key>/tasks/<taskId>`

结论先行：...
```

4. 生成规范 Research URI（只放文件名，必须 `encodeURIComponent`）：

```text
tiny-todo://projects/<project-key>/research/<encodeURIComponent(文件名)>
```

5. 把 URI 写回卡片 notes（保留问题与来源）：

```json
{
  "name": "update_task",
  "arguments": {
    "id": "<taskId>",
    "notes": "调研报告：tiny-todo://projects/tinytodo/research/<encoded>.md\n来源：<...>\n结论：<一句话摘要>"
  }
}
```

6. 验证闭环：

```json
{ "name": "resources/read", "arguments": { "uri": "tiny-todo://projects/tinytodo/research/<encoded>.md" } }
```

   应读回与 `Research/<主题>.md` 相同的 Markdown 文本。报告要写入卡片 notes，而不是只留本地绝对路径；卡片带 `💻 Research` 标签。
7. 可选：把关键结论另写为置顶 memo：

```json
{ "name": "create_memo", "arguments": { "task": "<taskId>", "title": "finding · <主题>", "body": "<Markdown>", "pinned": true } }
```

8. 完成调研卡：

```json
{ "name": "complete_task", "arguments": { "id": "<taskId>" } }
```

9. 只要报告、不生成后续卡时到此为止。若已有明确落地动作，建 follow-up 卡并保留溯源：

```json
{
  "name": "create_task",
  "arguments": {
    "title": "落地：<finding 摘要>",
    "project": "tinytodo",
    "sourceTaskId": "<调研任务 id>",
    "sourceMemoId": "<如果来自 memo>",
    "notes": "来源调研：tiny-todo://projects/tinytodo/tasks/<调研任务 id>\n来源 memo：tiny-todo://memos/<memoId>\n\n<简短摘要>"
  }
}
```

> 一张 finding memo 对应一张 follow-up（`sourceMemoId` 唯一）；创建前先查 `list_tasks { project, query: "落地：" }`，避免重复。

## 2. 六步提案：阶段 ① 对齐写回 → 后续阶段

完整契约见 [`docs/for-agents.md`](for-agents.md) §8（六步法对齐写回契约）。摘要如下：

1. 找阶段 ① 卡：`list_tasks { proposal: "<proposal id 或标题>" }` / `get_proposal { id }`。阶段 ① 标题通常以 `/grill-with-docs` 或 `①` 开头；**已有卡复用，不重复建**。
2. 把对齐产物写成阶段 ① 卡上的 **pinned memos**（不是聊天记录）：

| Artifact | Title prefix | Required body |
| --- | --- | --- |
| GLOSSARY | `GLOSSARY · <主题>` | 表格 `\| 本项目叫法 \| 含义 \| 明确不用的叫法 \|`，至少一行术语 |
| ADR | `ADR · <主题>`（可多条） | `## ADR-1 <标题>`（或 `## D1 <标题>`）后写 `- 决策：`、`- 备选：`、`- 代价：`、`- 状态：`，至少一条决策 |
| Open Questions | `Open Questions · <主题>` | 表格 `\| # \| 问题 \| 是否阻塞 ② \| 建议处理 \|`；无阻塞项也保留该 memo |

```json
{ "name": "create_memo", "arguments": { "task": "<stage ① task>", "title": "GLOSSARY · <主题>", "body": "...", "pinned": true } }
```

修订已有 memo 用 `update_memo { id, ... }`，保持标题前缀与稳定编号（ADR-1 / D1 / Q1…）。

3. 交付人验收：

```json
{ "name": "update_task", "arguments": { "id": "<stage ① task>", "review": true } }
```

   卡片进入 `reviewAt`（待验收），**不会**跳到 Done。人在 App 里通过（→ done，写 `ResolutionRecord`）或退回（写 `reviewNote`，下一次派单会读作上下文）。**不要在人工通过前调用 `complete_task`。** `review: true` 要求卡片有项目（Inbox 个人提醒不可交付）。

4. 阶段 ② `/to-spec` 开始前读取：

```json
{ "name": "get_alignment", "arguments": { "proposal": "<proposal id 或标题>" } }
```

   只有 `ready: true` 才能推进。`ready` 条件：pinned GLOSSARY 至少 1 条术语、pinned ADR 至少 1 条决策、存在 pinned Open Questions memo、且没有标记阻塞的开放问题。阶段 ② 的 Spec memo 要引用返回的 memo URI（`tiny-todo://memos/<id>`）与决策 ID（`ADR-1` / `D1`），不要重开已决问题。

5. 提案与嵌套：`create_proposal` 支持 `goal` / `sourceLinks` / `parentProposalId`（同项目、只嵌套一层）。阶段 ③ `/to-tickets` 的子 Proposal 挂在父 Proposal 下；卡通过 `proposalId` 归属，一卡一提案。阶段 ②–⑥ 的卡在 ③ 创建一次并复用：**建卡前按 proposal + 标题查 `list_tasks`，绝不重复建同一阶段卡**。
6. 提案收尾：`update_proposal { id, status: "done" }` 需要所有名下卡都 done（`archived` 可从活跃列表隐藏）。`get_proposal` 返回派生进度与名下任务 id；`get_alignment` 是只读的，不写库。

## 3. 执行与验收：派单 → 进度 → 验证证据 → 人工验收 → Stage 回写

### 3.1 执行前读取

```json
{ "name": "get_task", "arguments": { "id": "<taskId>" } }
{ "name": "get_plan_ledger", "arguments": { "task": "<taskId>" } }
{ "name": "list_runs", "arguments": { "taskId": "<taskId>" } }
{ "name": "list_review_comments", "arguments": { "taskId": "<taskId>", "status": "open" } }
```

- `get_task` 返回 notes、checklist（区分 `required` 验收项）、`reviewAt` / `reviewNote`、交付字段。
- `get_plan_ledger` 是只读派生读模型：概念清单步骤 vs 已执行 runs/证据、偏差与人工介入。
- `reviewNote` 是上次退回原因（含失败测试模板时），下一次执行必须先修复它；`list_resolutions { taskId }` 可看历史决议摘要。

### 3.2 执行中自报进度

`report_run_progress` 只写短元数据，在阶段切换时调用（不需要每个工具调用都报）：

```json
{
  "name": "report_run_progress",
  "arguments": {
    "taskId": "<taskId>",
    "state": "testing",
    "doing": "running vitest",
    "intent": "fix the failing test",
    "nextRisks": ["flaky timing"]
  }
}
```

`state` 必须是 `exploring | editing | testing | blocked | finishing` 之一；`doing` ≤200 字符、`intent` ≤300、`nextRisks` 最多 5 条。也可传 `runId`；传 `taskId` 时挂到该卡最新 run（没有 run 会报错）。

### 3.3 记录验证证据（metadata only）

```json
{
  "name": "record_verification",
  "arguments": {
    "taskId": "<taskId>",
    "commands": [{ "command": "npm test", "exitCode": 0, "summary": "87 files, 843 tests passed" }],
    "tests": { "total": 843, "passed": 843, "failed": 0, "summary": "all passed" },
    "diff": { "files": 2, "insertions": 40, "deletions": 3 }
  }
}
```

- 只存元数据：命令、退出码、测试计数、diff 统计、失败测试定位 `failures`（最多 10 条：`name` + 可选 `file` / `line` / 单行 `message`）。**不要存 stdout/stderr、日志正文、stack trace 或报告全文。**
- 传 `runId`，或传 `taskId` 挂到该卡最新 run；需要已有 run。失败测试也值得上报（`failures` 单独即为有效证据，会触发退回模板）。
- 不要通过禁用、跳过、删除测试来“修绿”。

### 3.4 交付人工验收（不绕过门禁）

```json
{ "name": "update_task", "arguments": { "id": "<taskId>", "review": true } }
```

- 卡片留在 Doing 的待验收半边，`reviewAt` 记录交付时间。人在 App 的 ReviewPanel 看 readiness pack、证据、delta、清单是否满足并选择接受（→ done，写 `ResolutionRecord` 快照）或退回（必须写 `reviewNote`，下一次派单作为上下文）。
- **人工验收前不要 `complete_task` / `update_task { stage: "done" }`**；不要替人接受。无项目（`projectId: null`）的卡不能 `review: true`，先挂项目。
- 退回后用 `get_task` 读 `reviewNote` 重新执行；修复测试失败后重新 `record_verification`，再 `review: true` 交付。

### 3.5 验收通过后回写 Stage 审计与交付信息

当人类接受后（或项目没有 `reviewAt` 门禁的直接完成工作流，按项目约定）：

1. 写 `Stage/StageN.md`（下一个空闲编号；先读 `list_tasks` / 现有 `Stage/` 文件避免重复），包含：
   - **需求**：本次要解决什么、边界/不做什么；
   - **实现**：改了哪些文件/接口/数据；
   - **验证**：实际跑过的命令与结果（与 `record_verification` 元数据一致）。
2. 把 Stage URI 与交付字段写回卡片：

```json
{
  "name": "update_task",
  "arguments": {
    "id": "<taskId>",
    "stageUri": "tiny-todo://projects/tinytodo/stages/StageN.md",
    "commit": "<short sha>",
    "branch": "<branch>",
    "worktree": "<linked worktree or empty>",
    "machine": "<hostname>",
    "model": "<model id or label>"
  }
}
```

- `commit` 用短 sha 即可，Git 标签页按前缀匹配；`branch` / `worktree` 指向实际工作位置；`worktree` 空字符串表示主工作树。
- Stage 文件必须在项目仓库 `Stage/` 下真实存在；读取验证：

```json
{ "name": "resources/read", "arguments": { "uri": "tiny-todo://projects/tinytodo/stages/StageN.md" } }
```

- 卡片的 Stage URI 让卡片聚合提交信息与审计记录；Stage 文件顶部写 `关联任务：tiny-todo://projects/<key>/tasks/<taskId>`，两边互链。

## 4. 人在环路：结构化提问与评审评论

### 4.1 需要人决策时：`ask_human`（异步 Inbox，不阻塞）

```json
{
  "name": "ask_human",
  "arguments": {
    "taskId": "<taskId>",
    "question": "是否保留自动重试？",
    "options": [
      { "label": "保留（推荐）", "tradeoff": "失败更稳，但多一次延迟", "recommended": true },
      { "label": "移除", "tradeoff": "逻辑更简单，失败即提示" }
    ],
    "recommendation": "保留，仅对网络错误重试一次",
    "riskNote": "重试期间卡片保持 blocked",
    "blocking": true,
    "evidenceLinks": ["tiny-todo://projects/tinytodo/tasks/<taskId>"]
  }
}
```

- `options` 1–4 项，每项 `label` 必填，`tradeoff` / `recommended` 可选；可传 `taskId` / `proposalId` / `project` 之一定位上下文。
- 问题进入 **Decisions**；人回答后（UI 或 `answer_consultation { id, optionId, note? }`）写入 `consult-answered` 的 `ResolutionRecord`。用 `get_consultation { id }` 读回答案；`blocking: true` 表示在得到答案前不要继续该分支。
- 不要用 `ask_human` 问自己可从库/文档回答的问题；也不要把多选长问卷塞进一个问题。

### 4.2 锚定评审评论（计划偏差/证据/文件）

- 添加：`add_review_comment { taskId | proposalId | project, body, anchor: { kind, id?, label? } }`。`anchor.kind` ∈ `checklist-item | task-notes | run-evidence | evidence-command | diff-file | proposal-goal | plan-step`。
- 解决：`resolve_review_comment { id, status: "resolved" | "wontfix", resolutionNote, delta: { runId?, commit?, evidenceAdded?, checklistChanged?, planStep? } }`。**必须至少提供一个具体 delta**，否则不是“已解决”而是空话。
- 进行中的实现读 `get_plan_ledger` 对齐概念清单与执行证据；人工直接介入（改字段/计划）会留 hash 与意图记录。

## 5. 技能路由：`route_skills` / `read_skill`

```json
{ "name": "route_skills", "arguments": { "query": "test driven development", "project": "tinytodo", "k": 3 } }
{ "name": "read_skill", "arguments": { "skill": "<技能 id>", "section": "<标题>" } }
```

- `route_skills` 是确定性关键词 + 分类评分（不调用模型），默认 `k=3`，范围 1–5；可传 `task`（任务 id 或链接，使用标题 + notes 前 500 字符）或 `query`；`project` 让已挂载项目技能获得加分但仍可见全局候选；`scope: "project"` 只返回项目已挂技能。
- 结果只给元数据与命中的 3 个章节，不含完整正文/描述；需要正文用 `read_skill`（`section` 按标题大小写不敏感匹配；`stale: true` 表示磁盘文件 hash 与索引不一致，内容仍返回）。
- `list_skills` / `get_skill` 可查目录；项目挂载/卸载：`add_skill_to_project { skill, project }` / `remove_skill_from_project { skill, project }`。**没有通过 MCP 创建/编辑/删除技能的工具**——技能来自本机 SKILL-ROUTE 目录扫描；技能映射缺失时 `route_skills` 会提示先跑 SKILL-ROUTE 的 scan。

## 6. 项目接入与文件夹契约

```json
{ "name": "ensure_project", "arguments": { "key": "my-project", "title": "My Project", "repo": { "kind": "local", "target": "/abs/path/my-project" } } }
```

- `ensure_project` 幂等：按 key / id / title 复用已有项目，缺失才创建，并返回 `tiny-todo://projects/<key>/tasks`；只对已经存在的本地文件夹写 `.ProjectTask/project.json`。
- 新项目必须用**独立的新文件夹**，不能是已有项目文件夹、scan root、其他项目的子目录；不要同时放 `.ProjectTask/` 和 `.cora/` 标记（详见 `docs/for-agents.md` §2）。
- `.ProjectTask/project.json` 是身份与元数据（`key` 唯一且不要改；改 key 会断所有链接）。`.ProjectTask/board.json` 是 App 写的可携带历史快照：可以提交进 git 交接，但**不要手改**；不要手改 `todo.db` / `todo.json`。
- `scan_projects { roots?, dryRun? }` 可扫描有 `.ProjectTask/project.json` 的文件夹并采纳（支持 `dryRun` 先看结果）；`write_project_file` 写 `.ProjectTask/project.json`。
- 项目页面读取 `README.md` / `AGENTS.md`（大小写不敏感）、`Stage/*.md`、`Research/*.md`、`Snapshot/*`；`Research`/`Stage` 的 MCP `resources/read` 需要项目配置本地 repo 文件夹且文件真实存在。

## 7. 写入安全与失败处理

- **先读后写，写完读回**：MCP 创建接口不是全部幂等的。建阶段卡、子提案、票之前先 `list_tasks { status: "all" }` / `list_proposals` 查重；写响应可能不直接带新 id（或需要确认），读回 `list_memos { task }` / `list_tasks` 再写交叉链接。
- **超时不要整套重放**：服务重启或超时后先做只读状态检查，只补缺失部分；批量写脚本要能断点续跑。
- **只传要改的字段**：`update_task` / `update_proposal` 是局部更新；`project: null` 移回 Inbox，`when: null` 清计划，`proposalId: null` 解绑，`stageUri: ""` 清 Stage 链接。两人/两 Agent 基于旧快照互写同字段会按 `updatedAt` 最近写入覆盖。
- **门禁优先级**：工具 handler 会拒绝非法参数组合（例如无项目却 `review: true`、未知字段等）；返回 `RpcToolError` 时按错误消息修正参数，不要换成别的工具绕过。工具被禁用的错误提示会告诉人类去哪里启用。
- **资源引用**：卡片/Memo/Stage/Research 之间一律用 `tiny-todo://` URI；memo 同时接受 `tiny-todo://memos/<id>` 与带项目/任务上下文的长 URI。Markdown 中裸 URI 会被渲染为可点击引用 chip。
- **证据与隐私**：notes/memo 会进 `board.json` 并随 git 分享；不要写入 token、API key、私有日志或用户隐私。验证证据只写元数据。
- **同步与删除**：删除是软删除（tombstone 同步），不要用删除重建来“改字段”。项目删除会把任务移回 Inbox。
- **`blackboard_*` 工具**：共享协调状态与任务队列（publish/claim/progress/complete/fail/aggregate/snapshot/lifecycle）；属于高级协作面，按需使用，不要把普通任务卡搬到 blackboard。`blackboard_lifecycle` 是 `destructive`，不要主动 reset。

## 8. 在 Tiny-Todo 仓库内工作（贡献者/编码 Agent）

- 先读仓库根 `AGENTS.md` 与 `docs/for-agents.md` §15（实现与评审护栏）；组件体量预算：`src/components` 单文件 ≤400 行，`npm run check:size` 在 `npm test` 前先跑；超了拆外壳/面板/hook，不要加 `@ts-ignore` / `eslint-disable` 跳过检查。
- Stage 文档：每项工作落一份 `Stage/StageN.md`（需求、实现、验证），并可能需要在任务卡填 `stageUri` / `commit` / `branch` 等。
- 验证命令（按改动范围选择，报告实际结果）：

```sh
npm test
npm run lint
npx tsc -b --pretty false
npx tsc -p backend/tsconfig.json --noEmit --pretty false
npm run smoke:backend        # 后端处理器数量与接线冒烟
npm run site:build           # 改 site/ 或 docs/llms 索引时跑；site/dist 不入库
```

- 改文档/站点相关路径时注意 GitHub Pages 工作流（`.github/workflows/pages.yml`）的 `paths` 过滤；`llms.txt`、`README.md`、`docs/**/*.md` 都会随 `npm run site:build` 复制到 `site/dist/` 成为稳定 Markdown 直链。
- 外部 Agent 在仓库里工作时，最终把摘要与证据回写到卡片/Stage（见 §3.5），不要只留终端输出或聊天记录。

## 9. 常见错误速查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Tool "<name>" is disabled in Settings → MCP → MCP tools...` | 人类在本机 MCP 工具策略里禁用了该工具/家族 | 告知人类去 Settings → MCP → MCP tools；或改用 `capabilities` 查看可用工具 |
| `Unknown tool: <name>` | 工具名写错或不是当前版本 | 读 `capabilities` 的 family 工具列表 |
| `mcp.json` 里端口连不上 | App 未启动，或 dev 模式端口变化 | 确认 App 运行并重新读 `mcp.json`；不要写死 7317 |
| `review: true requires a project` | Inbox 个人卡不能交付验收 | 先 `update_task { project: "<项目>" }` 再交付 |
| `No run for task …` | `report_run_progress` / `record_verification` 传了 `taskId` 但该卡还没有 run | 用 `runId`，或先通过派单/seat 创建 run，或把说明写进 Stage/notes |
| `No project matching "…"` | `project` 参数用了不存在/已删的标题/key/链接 | 先 `list_projects`；传 title、key 或任务链接，不要传 `projectKey` |
| `No project with key …`（resources/read） | Stage/Research URI 的 project key 写错或项目无本地 repo | 检查项目 key 与 `repo.kind === "local"`；先 `list_projects` |
| 研究/Stage 报告读回失败 | 文件名没有 `encodeURIComponent`，或文件不在对应目录 | 用 `encodeURIComponent(文件名)` 重建 URI；确认 `Research/` / `Stage/` 文件存在 |
| 技能路由报 skill-map 缺失 | 本机 SKILL-ROUTE 还没扫描 | 在 SKILL-ROUTE 运行 `node src/cli.mjs scan`；或改用 `list_skills` |
| 提案 `done` 被拒绝 | 名下还有未完成卡 | 等/推进所有子卡完成；`archived` 只能隐藏 |

## 10. 相关文档

- [`llms.txt`](../llms.txt) — Agent 入口索引
- [`docs/for-agents.md`](./for-agents.md) — 项目文件夹契约、六步对齐写回、MCP 工具策略、Stage URI、run manifest/plan ledger/consultations
- [`docs/routes.md`](./routes.md) — `tiny-todo://` / hash 路由与 history
- [`docs/project-board-dataflow.md`](./project-board-dataflow.md) — 本地库与 `board.json` 的数据流
- [`docs/markdown.md`](./markdown.md) — Markdown 渲染与可编辑预览
- [`README.md`](../README.md) — 功能总览、MCP 工具表、链接、memo、同步
