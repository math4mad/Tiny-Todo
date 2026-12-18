# clone a  todo list 


参考 > https://chat.deepseek.com/share/1emyf65vootyebpbhu 的类型和伪代码

##  Instruction 
1. [TinyJS](https://tinyjs.app)  init   will be with  skill
2. typescript+React+Redux+tailwind/shadcn
3. tray menu plus desktop
4. sync with icloud
5. add transition

Agent 入场说明（目录约定 + MCP 建项目）在 [`docs/for-agents.md`](docs/for-agents.md)。
Stage 文档都在 [`Stage/`](Stage/)（`StageN.md` 是第 N 阶段的讨论 + 实现 + 验证记录）；
根目录只放代码与配置。

## 组件体量预算

`src/components` 下每个文件不超过 **400 行**，`npm run check:size` 校验（`npm test` 会先跑它）。

- 超了就把外壳留在原路径，面板 / 对话框移进同名目录（已有 `settings/`、`rooms/`、`chat/`、`academy/`），
  状态与副作用收进 `use*.ts` hook，子组件只接 props。
- [`scripts/check-size.mjs`](scripts/check-size.mjs) 里的 `LEGACY` 是预算之前就超标的文件：
  只允许维持现状或变小，不允许再长。某个文件回到 400 行以内后，删掉它的条目。

## Todo link (human ↔ agent)

This project is tracked by the Todo app under a reserved project key.

- Project key: `tinytodo`
- Board: `tiny-todo://projects/tinytodo/tasks`
- Config: [`tiny-todo.json`](tiny-todo.json)

Keep the two sides in sync:

```sh
node scripts/todo-init.mjs   # ensure_project: idempotent, safe to re-run
```

Agents read and write tasks through the app's MCP server
(`http://127.0.0.1:7317/mcp`, token in Todo → Settings → MCP). Address the
project by key (`tinytodo`), by its `tiny-todo://` link, or by title in
`todo` tool calls. When work is planned or finished, add/complete the matching
task in that project instead of keeping a parallel list.

## Proposal 嵌套渲染约定

- 仅 `nests: true` 的阶段（当前为 ③ /to-tickets）可向右发横箭头，指向
  `parentProposalId` 对应的子 Proposal；锚点在行节点，标签为 artifact key。
- 子 Proposal 标题下固定显示 `↳ Part of <父层>`，可跳回；窄屏折行不丢。
- 父层 ④ /implement 行右侧显示 `↳ child n/m` 聚合徽标，点击定位右列；
  完成态走 needs_review 门禁。
- 非嵌套 Proposal 单列渲染，不画扇形线、不显示空右列。
- 术语统一：`Part of` / `child n/m`。

## 六步法对齐写回契约（阶段 ① /grill-with-docs）

外部 Agent CLI 跑完 `/grill-with-docs` 后，对齐产物必须经 MCP 写回阶段卡 ① 的**置顶 memo**，不要把聊天记录当成果：

- `GLOSSARY · <主题>`：Markdown 表格 `| 本项目叫法 | 含义 | 明确不用的叫法 |`；项目级共享，由 ① 创建 / 更新。
- `ADR · <主题>`：每条决策用 `## ADR-1 <标题>`（或 `## D1 <标题>`），下面写 `- 决策：`、`- 备选：`（或被否方案）、`- 代价：`、`- 状态：`；可拆成多条 ADR memo。
- `Open Questions · <主题>`：表格 `| # | 问题 | 是否阻塞 ② | 建议处理 |`；无阻塞项时也保留该 memo（正文写明“无阻塞项”）。

写回顺序：`create_memo` / `update_memo`（`pinned: true`）→ `update_task { review: true }` 交为待验收 → 人在 App 通过（或退回写 `reviewNote`，复用 `ResolutionRecord`）。
读取：`get_alignment { task | proposal }` 返回 `{ ready, missing, blockingQuestions, artifacts, glossary, decisions, openQuestions }`；② `/to-spec` 只读 ① 的置顶 memo / `get_alignment`，并在 Spec 里引用 memo URI 与 D 编号。
门禁：① `ready` 且人确认后才推进 ②；这只是契约与 Proposal 软提示，不是 MCP 硬校验（当前 MCP 没有 `checklist` 字段，也不新增 schema 字段）。
