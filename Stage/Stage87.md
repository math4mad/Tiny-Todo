# Stage 87 — LLMS.txt Agent 入口索引与站点 Markdown 直链

关联任务：`task_9e2cea35dd62`「Llms.txt 先行实施」
（依据：`Research/ONES全站文档调研-对Tiny-Todo的借鉴与扩展.md` §4.11「面向 Agent 的文档与用例库」/ §6 P0 条目）

## 需求

把 ONES 文档站「`llms.txt` 索引 + Markdown 直出页 + 用例库」的思路先行落到 Tiny-Todo：

1. 仓库根提供项目级 `llms.txt` 索引：核心概念、`docs/for-agents.md`、`docs/routes.md`、MCP 工具/资源列表、Stage/Research URI 规则、常见 Agent 工作流（调研 → 落地 → 验收 → Stage 回写）、护栏与验证命令。
2. 新增面向 Agent 的任务型工作流手册（`docs/agent-cookbook.md`），把“用户目标 → 工具序列 → 写回/验收”写清楚，索引只做入口、不把整份 README/Stage 塞进上下文。
3. 站点与仓库同时提供稳定 Markdown 直链：GitHub Pages 构建把根 `llms.txt`、`README.md`、`docs/*.md` 复制到 `site/dist/`（`/llms.txt`、`/README.md`、`/docs/<file>.md`），并让 `pages.yml` 的 `paths` 覆盖这些文件，改动会重新发布。
4. 增加自动化契约测试，防止索引与 MCP 工具注册表/文档文件漂移。

## 实现

### 1. 索引与手册

- **`llms.txt`（根目录，约 14 KB）**：仿 ONES `llms.txt` 结构，开头说明定位与“先读索引、按需取页”；包含
  - `## Start here`：cookbook、for-agents、README、routes 四入口；
  - `## Core concepts`：Task 卡、Review gate（`review: true` 仅限有项目的卡；人工验收前不得 `complete_task`）、Proposal、Project、Research、Stage、Memo、Skills、Storage truth；
  - `## Documentation` 与 `## Reference`：站点绝对 URL 的 Markdown 直链（`README.md`、`docs/*.md`、`api/index.html`）；
  - `## Agent workflows`：5 条压缩流程（调研/follow-up、六步对齐写回、run→证据→人审→Stage 审计、ask_human/评审评论、技能路由）；
  - `## MCP server`：`mcp.json` 定位（不写死 7317）、传输方式、先调 `capabilities {}` 自检、**63 工具 / 11 families** 完整工具名清单、写入/资源规则；
  - `## URIs and deep links`：任务/提案/Stage/Research/Memo/Skill URI 与 query 参数；
  - `## Guardrails`、`## Verification commands`、`## Source and canonical URLs`。
- **`docs/agent-cookbook.md`（约 21 KB）**：10 节工作流手册——连接自检；调研任务（建卡、报告格式、Research URI 百分号编码、`resources/read` 验证、memo/follow-up 溯源）；六步提案阶段 ① pinned memo 写回与 `get_alignment`；执行/验收（`get_plan_ledger`、`report_run_progress`、`record_verification` 元数据边界、人工验收门禁、`Stage/StageN.md` 与 `stageUri`/commit 字段）；`ask_human` 与锚定评审评论；`route_skills`/`read_skill`；项目接入与文件夹契约；写入安全/超时重放/删除同步；仓库内贡献验证命令；常见错误速查表。

### 2. 站点发布与入口

- **`site/vite.config.ts`**：`publishDocs()` 在复制 `docs/api` 之外，检查根 `llms.txt` 存在（缺失直接构建失败），复制 `llms.txt` → `site/dist/llms.txt`、`README.md` → `site/dist/README.md`、`docs/` 顶层所有 `*.md` → `site/dist/docs/*.md`，最后写 `.nojekyll`。
- **`.github/workflows/pages.yml`**：`on.push.paths` 增加 `'llms.txt'`、`'README.md'`、`'docs/**/*.md'`，这些文件变化会触发站点重新构建发布。
- **`site/src/landing/Resources.tsx`**：资源卡新增「llms.txt · Agent 索引」（`href: './llms.txt'`），说明站点同时发布 README 与 docs Markdown 直链。
- **`README.md`**：顶部站点行增加 llms.txt 链接；MCP 章节增加 External agents 入口说明（llms.txt、cookbook、for-agents 及站点 Markdown 路径规则）。
- **`docs/for-agents.md`**：§7 站点契约补充 `llms.txt` / `README.md` / `docs/*.md` 复制与 `pages.yml` paths 说明；§11 MCP 工具策略的 family 列表顺带从过期的 9 个更正为当前 11 个（加入 `comments`、`consultations`，与 `src/shared/mcpTools.ts` 一致）。

### 3. 契约测试

- 新增 **`tests/llms.test.ts`（6 项）**：
  1. 根 `llms.txt` 存在且覆盖各必需标题与核心概念/URI/工具；
  2. `llms.txt` 中所有 `https://math4mad.github.io/Tiny-Todo/...` 站点 Markdown 链接都能解码并映射到仓库真实文件（`api/index.html` 为构建产物除外）；
  3. `llms.txt` 的工具清单与 `MCP_TOOL_METADATA`（63 工具 / 11 families）逐项一致；
  4. `site/vite.config.ts` 复制 llms/README/docs、`pages.yml` paths 触发、资源卡链接存在；
  5. `docs/agent-cookbook.md` 覆盖主要工作流与护栏，且所有相对链接目标存在；
  6. `README.md`、`docs/for-agents.md` 记录 llms/cookbook/站点直链与 `Families (11)`；顶层 `docs/*.md` ≥10。

## 验证

- `npx vitest run tests/llms.test.ts tests/site.test.ts`：2 个测试文件、14 项通过（llms 6 + site 8）。
- `npm test`：**88 个测试文件、849 项全部通过**（含 `npm run check:size`：130 个组件文件均 ≤400 行）。
- `npm run site:typecheck`：通过。
- `npm run site:build`：通过（TypeDoc + site typecheck + Vite build）；确认生成 `site/dist/llms.txt`（与根文件字节一致）、`site/dist/README.md`、`site/dist/docs/` 下 10 个 Markdown 文件（含 `agent-cookbook.md` / `for-agents.md`）。
- `npx tsc -b --pretty false`：通过。
- `npm run lint`：无新增错误/警告（仅既有 `MentionMenu.tsx`、`MemoEditor.tsx` 两条与本改动无关的 warning）。
- 未提交 git、未执行部署：本仓库工作区有多项未提交的既有改动；推送到 `main` 后 GitHub Actions 将按新增 `paths` 自动发布站点，线上可访问 `https://math4mad.github.io/Tiny-Todo/llms.txt` 与 `/docs/*.md`（本地已用 `site/dist` 验证复制结果）。
