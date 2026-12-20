# Creating a project with the Tiny-Todo MCP server

> **Project manager moved to Cora Atlas (2026-12).** New projects should be
> registered with **Cora Atlas**, the project-first distillation of this app —
> it owns the board, the git tree and the project page now, and reads
> `.cora/project.json` instead of `todo.json`.
>
> - Config: `~/Library/Application Support/com.cora.atlas/mcp.json` (URL +
>   bearer token; also Settings → MCP server → *Copy agent config* in the app).
> - Endpoint: `http://127.0.0.1:60140/mcp` (the app falls back to 60141-60144
>   when the port is taken; `mcp.json` always carries the live one).
> - Tools: `ensure_project`, `list_projects`, `get_project`, `scan_projects`,
>   `create_task`, `update_task`, `complete_task`, `list_tasks`, `get_task`.
> - A project folder is a folder carrying `.cora/project.json`
>   (`{ key, title, color, notes, stack, commands, hidden }`); Cora Atlas adopts
>   it by scanning its configured roots, so `ensure_project` is only needed when
>   no scan root covers the folder.
> - `create_task` / `update_task` take `project` (key or title) and
>   `commit` / `branch` / `worktree` / `stageUri` / `machine` / `model`, exactly as below.
>
> The Tiny-Todo instructions below remain accurate **for this repository only**
> (its own MCP server, `~/Library/Application Support/com.todo.desktop/mcp.json`,
> and its own `.ProjectTask/` project initialiser). Do not add both `.ProjectTask/`
> and `.cora/` markers to one folder unless you are deliberately migrating.

For an agent that is dropped into a folder and told “start a project”. The
Tiny-Todo app is the project manager *for Tiny-Todo itself*: it owns the board,
the git tree and the project page. Your job is to give it a project it can
read. (For any other project, use Cora Atlas — see the note above.)

## 1. What a project folder looks like

```
my-project/
├── .ProjectTask/  project.json — the project's own identity (you write this)
│                  board.json   — portable work history (the app writes this)
├── README.md      what it is + how to run it          (the agent writes this)
├── AGENTS.MD      the rules an agent must follow here (the agent writes this)
├── Stage/         one Markdown per stage, see below
└── Snapshot/      optional screenshots, shown as a gallery
```

The folder is a git repository with a remote (`git init && git remote add …`,
or `gh repo create`), because the app draws its history in the project's **Git**
tab.

`.ProjectTask/project.json` is the part that makes the folder a *project*. It
is hidden on purpose, the way `.git/` and `.vscode/` are: the metadata travels
with the code instead of living in one machine's `todo.json`. Create it first —
a folder without it is only a checkout, and the app will not adopt it by itself.

```jsonc
// my-project/.ProjectTask/project.json — only "key" is required
{
  "key": "my-project",            // identity: tiny-todo://projects/<key>/… links
  "title": "My Project",          // sidebar label (defaults to the folder name)
  "color": "#6d5efc",             // one of PROJECT_COLORS
  "icon": "list",
  "notes": "one line about it",
  "area": "TinyJS",               // area title or key, linked on adoption
  "order": 1,
  "hidden": false,                // tracked, but not listed as a card
  "suspendAfterDays": null,       // Stage 28: auto-suspend after N idle days (null = never)
  "stack": ["typescript", "tinyjs"],
  "commands": { "dev": "npm run dev", "test": "npx vitest run" },
  "skills": ["tinyjs"]            // skill names linked to the project
}
```

Rules that matter:

- **`key` is the identity.** Changing it breaks existing links; `title` is free
  to change.
- The file is written with two-space JSON and a stable field order. Keep it
  that way — a file that rewrites itself on every save shows up as a git diff.
- The app writes this file for you when a project is created through MCP
  (`ensure_project` with a local `repo`) or from Settings → **Project folders →
  Write project files**. Hand-writing it is fine too; a scan picks it up.
- Do not put machine-local paths in it. The folder *is* the location; the app
  records the absolute path in its own index.
- `+ Add` in the app (`project:initPlan` / `project:init`) creates the default
  files described below — `.ProjectTask/project.json`, `README.md`, `AGENTS.MD`,
  `Stage/init.md`, `Snapshot/.gitkeep` — in a **dedicated new project folder**.
  It only creates missing files; existing files are skipped, and a non-empty
  folder is only a warning. See “Creating a new project safely” in section 2.

`.ProjectTask/board.json` is a portable snapshot of the project's work history:
tasks (including completed ones), their memos, proposals, resolution records
and the tags those tasks reference. The app refreshes it after saves and on launch for local
folders that already carry `.ProjectTask/`. Chat threads and agent runs are
intentionally **not** included. Commit it with the code when handing a project
to someone else (or keep the repo private/public according to the content);
a new owner's app imports it once when it first adopts the project, then that
owner's own `todo.db` / `todo.json` is authoritative. Do not hand-edit
`board.json` — the app overwrites it.

`Stage/` is the project's own history of decisions: one file per stage, named
`Stage<number>.md`, holding the **requirement, the implementation and the
verification** of that stage. `project:init` writes `Stage/init.md` as stage
zero. The app lists them in numeric order (`Stage2.md` before `Stage10.md`) and
renders each one inline, so do not add a second index — the folder *is* the
index. `README.md` and `AGENTS.md` / `AGENTS.MD` are read case-insensitively
(the initialiser writes `AGENTS.MD`).

Every Stage note is also an addressable resource with URI
`tiny-todo://projects/<project-key>/stages/<file>` (e.g.
`tiny-todo://projects/tinytodo/stages/Stage84.md`); copy it from the Stages
tab's link button. Put that URI in a task's `stageUri` field so the card
aggregates its commit info and its Stage audit note in one place. MCP
`resources/read` resolves the same URI to the note's markdown text.

Every `Research/*.md` report is also addressable as
`tiny-todo://projects/<project-key>/research/<file>` (percent-encoded file
name); copy it from the Research tab's link button or read it through MCP
`resources/read` (markdown text). A `💻 Research` task card links its report
from the notes, so the card and the written report share one URI.

`Snapshot/` is optional. Drop `png` / `jpg` / `webp` / `gif` files in; the app
shows them as thumbnails. Keep them under 8 MB each.

## 2. Register the project with the app

The app runs a local MCP server. Its URL and bearer token are in
`~/Library/Application Support/com.todo.desktop/mcp.json` (or Settings → MCP →
Copy config). Nothing else needs to be configured.

`ensure_project` is the call for this: it is idempotent, so running it again
(by hand, or in CI) never creates a second project. Pass the **local folder** as
the repo so the Git tab and the project page have something to read — and the
app writes that folder's `.ProjectTask/project.json` for you. The folder must
already exist (`mkdir -p` first) for that file write to succeed. `create_project`
only adds a row to the library; it does not write the folder contract.

### Creating a new project safely (conflict rules)

Use a **fresh sibling folder** such as `~/Programming/my-project`, never an
existing project folder, a scan root (`~/Programming` / `~/Programming/TinyJS`),
or a subfolder inside another project. The scanner walks non-hidden folders up
to depth 3 and does not stop at project boundaries, so nested projects get
adopted separately and confuse git / `Stage/` / `Snapshot/` ownership.

Before initialising a folder, check all of these (the app currently blocks only
some of them — see the [init conflict assessment](../Research/项目初始化冲突评估与改进建议.md)):

- the target folder has **no `.ProjectTask/`** (`.ProjectTask` marker is owned by
  exactly one project);
- the target path is **not already the `repo.target` of another project** in the
  library, even if that project has no `.ProjectTask/project.json` on disk yet;
- the target is **not inside** another project's folder and does **not contain**
  other project folders;
- the target is **not a configured scan root** or a shared aggregate directory;
- the derived or explicit `key` is not used by another active **or deleted**
  project (`key` is the identity in `tiny-todo://` links);
- default names `README.md`, `AGENTS.md` / `AGENTS.MD`, `Stage/`, `Snapshot/` do
  not already belong to another purpose. `project:init` warns on a non-empty
  folder and skips existing files instead of overwriting them; if a folder is an
  existing repository to adopt, prefer `ensure_project` / `write_project_file`
  over `project:init`, or review every skipped file first.

Current `project:init` conflict matrix:

| check | level | notes |
|---|---|---|
| relative path | block | path must start with `/` or `~/` |
| target is a file | block | not a directory |
| folder already has `.ProjectTask/` | block | already a project |
| key already taken in the library | block | active projects only |
| folder does not exist | warn | created with parents |
| folder is non-empty | warn | only missing files are written; existing files skipped |
| path equals / nests with another project, or is a scan root | **not checked yet** | verify manually as above |

```sh
TODO_TOKEN=$(python3 -c "import json;print(json.load(open('$HOME/Library/Application Support/com.todo.desktop/mcp.json'))['token'])")
TODO_URL=http://127.0.0.1:60115/mcp   # check mcp.json, the port can change

curl -s -X POST "$TODO_URL" \
  -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
        "name":"ensure_project",
        "arguments":{
          "key":"my-project",
          "title":"My Project",
          "repo":{"kind":"local","target":"/Users/me/Programming/my-project"}
        }}}'
```

The answer carries the project and the link to use everywhere else:

```json
{ "created": true, "project": { "key": "my-project", "id": "proj_…",
  "uri": "tiny-todo://projects/my-project/tasks" } }
```

Then:

| call | use |
|---|---|
| `create_task` | the work itself; `project: "my-project"`, `stage: "todo"` |
| `update_task` | move it (`stage`), annotate it (`commit`, `branch`, `worktree`, `stageUri`, `machine`, `model`) |
| `complete_task` | mark it done when the work landed |
| `list_tasks` / `get_task` | what is left, what was decided |
| `scan_projects` | walk Settings → Project folders and adopt every `.ProjectTask/project.json` found |
| `write_project_file` | write the hidden file into a folder that already has a project |

Scanning is what replaces central registration: the app walks the roots you set
once in Settings → **Project folders** (and again on every launch and on
`scan_projects`), so a checkout dropped under `~/Programming` shows up on its
own as soon as it has a `.ProjectTask/project.json`.

Annotate as you finish — it is cheap and it is what makes the app useful:

```json
{"name":"update_task","arguments":{
  "id":"task_…","stage":"done",
  "commit":"<short sha>","branch":"<branch>","worktree":"<worktree folder or name>",
  "stageUri":"tiny-todo://projects/<key>/stages/Stage<N>.md",
  "machine":"<hostname>","model":"<model id>"}}
```

`commit` is what the Git tab matches on: click a commit there and the to-dos
whose work landed in it are listed (sha prefix, both directions). Commits made
before the field existed simply show an empty list — no backfill.

## 3. What the app will show

The project page's **Overview** tab reads the folder directly (nothing to
upload, refresh is one button):

- `README.md` and `AGENTS.md` / `AGENTS.MD` (case-insensitive), rendered
- every `Stage/*.md`, in numeric order, expandable inline (including
  `Stage/init.md` created by the initialiser)
- the skills linked to the project (ProjectSkills) and the MCP servers agents
  may call
- `Snapshot/*` as a thumbnail grid

**Board** and **Git** keep their own tabs. If a folder has no README yet, the
Overview tab says so — that is the same checklist as section 1, just in the UI.

## 4. Pitfalls

- **The project key is the identity.** `tiny-todo://projects/<key>/tasks` links
  depend on it; renaming the title is fine, changing the key breaks links and
  the AGENTS.md pointer. `ensure_project` will not duplicate one.
- **The folder is the registration.** `.ProjectTask/project.json` + a configured
  scan root is all it takes; there is no central list to append to. Two folders
  claiming the same key is reported as a conflict and neither is adopted.
- **Never initialise a project on top of another project or an aggregate root.**
  `.ProjectTask/` already present is blocked; a folder already linked to another
  library project *without* `.ProjectTask/` is not checked by `project:init` yet
  and can silently rename that project's key on adoption. `project:init` on a
  parent folder writes `README.md` / `AGENTS.MD` / `Stage/` / `Snapshot/` at the
  parent and makes the parent itself a project; the scanner then walks into its
  children. Pick a dedicated child folder and verify the path against the
  library first.
- **Default file names can collide in a non-empty folder.** `folder-not-empty`
  is only a warning; existing `README.md` / `AGENTS.MD` / `Stage/` / `Snapshot/`
  content is kept but skipped files are still reported, and `Stage/init.md` /
  `Snapshot/.gitkeep` are added alongside existing conventional folders. Use a
  fresh folder for new projects; adopt existing repos through
  `ensure_project` / `write_project_file` and check their existing docs first.
- **Case-insensitive file names.** The app reads `README.md` / `AGENTS.md`
  case-insensitively and initialises `AGENTS.MD`; on Linux a pre-existing
  `AGENTS.md` is a different filename from `AGENTS.MD`, so pick one spelling
  and keep it.
- **`board.json` travels with git; the local library does not.** A fresh clone
  imports `board.json` once when the project is adopted, but an existing
  project in the library is never overwritten by the folder snapshot. Change
  tasks through MCP/UI; `board.json` is regenerated from the app's own data.
- **Writes go through MCP, not through the files.** Do not edit `todo.json` or
  `todo.db` by hand while the app is running: the app owns them and will
  overwrite you on the next save. `todo.json` is the portable export, not an
  input. `.ProjectTask/project.json` is different — it is *yours*, and the app
  only reads it (and writes it when you ask it to).
- **Merge is per entity, last write wins.** Two agents editing the same to-do
  from stale snapshots can drop each other's fields; prefer `update_task` with
  only the fields you changed.
- **The folder must exist and be readable.** A remote URL gives you the git
  tree only — Overview has no working tree to read, and says so.
- **Keep documents small.** Each file is read up to 200 KB for the preview
  (2 000 × 8 MB for images); past that the page shows a “preview only” note.

## 5. Checklist

```
[ ] folder exists (dedicated sibling folder, not inside / parent of another project), git repo with a remote
[ ] path is not another project's repo.target, not a scan root, has no existing .ProjectTask/
[ ] .ProjectTask/project.json — key (+ title, color, area, commands)
[ ] .ProjectTask/board.json — history snapshot (app-written; commit for handoff)
[ ] README.md   — what it is, how to run it
[ ] AGENTS.MD   — rules for agents working here
[ ] Stage/      — Stage1.md … one per stage, requirement + implementation + verification (Stage/init.md from init)
[ ] Snapshot/   — screenshots (optional)
[ ] folder is under a Settings → Project folders root (or run scan_projects)
[ ] ensure_project {key, title, repo:{kind:"local", target:<abs path>}}
[ ] create_task for the work; update_task with commit/branch/worktree/stageUri/machine/model when done
```

## 6. TypeDoc type documentation (this repository)

`src/shared/types.ts` is the data model contract shared by the page and the
backend. Every top-level `export` declaration there must be preceded by a
`/** … */` JSDoc block; `tests/typedoc.test.ts` scans the file and fails if one
is missing.

```sh
npm run docs        # generates docs/api/index.html (gitignored, not committed)
```

- Source of truth is the JSDoc plus `typedoc.json`; rerun `npm run docs` after
  editing comments.
- The app stays on TypeScript 7 (`~7.0.2`), while TypeDoc 0.28.20 needs the
  TypeScript 6 compiler API. The root devDependencies therefore include the
  alias `"typescript-docs": "npm:typescript@6.0.3"`; at `npm run docs` time,
  `scripts/typedoc-register.mjs` + `scripts/typedoc-loader.mjs` redirect
  TypeDoc's `typescript` import to that alias. Do not downgrade the app's
  `typescript` for TypeDoc. If an incremental install leaves
  `node_modules/.bin/tsc` pointing at the alias (`npx tsc -v` shows `6.0.3`),
  run `npm rebuild typescript`; a clean `npm ci` points it at `7.0.2`.
- **Before adding a third-party devDependency or docs tool, run a minimal
  feasibility check in a temp folder first** (version range, peerDependencies,
  one real command through). The `typedoc@0.28` vs TypeScript 7 crash was a
  rework that this step would have caught. When the peer range conflicts, the
  repo's `.npmrc` sets `legacy-peer-deps=true` so plain `npm install` / `npm ci`
  still work; do not drop it without switching the alias strategy.

## 7. Project site (GitHub Pages) and TypeDoc entry

The public project site lives in `site/` (Vite + React 19 + Tailwind 4, reusing
the root dependencies) and is published to the `gh-pages` branch by
[`.github/workflows/pages.yml`](../.github/workflows/pages.yml).

```sh
npm run site:dev        # local site dev server (Vite, port 5180)
npm run site:typecheck  # tsc -p site/tsconfig.json
npm run site:build      # npm run docs + site typecheck + vite build → site/dist
npm run site:preview    # preview the built site (port 4180)
```

- Entries: `site/index.html` (landing page) and `site/tutorial.html` (the
  11-chapter Chinese tutorial). Both use `base: './'` so they work under the
  `/Tiny-Todo/` GitHub Pages sub-path.
- `site/vite.config.ts` ships a small build plugin that copies `docs/api` (the
  TypeDoc output) into `site/dist/api`, copies repo-root `llms.txt`, `README.md`
  and top-level `docs/*.md` to `site/dist/llms.txt`, `site/dist/README.md` and
  `site/dist/docs/<file>.md` (stable Markdown direct links for agents), and
  writes `.nojekyll`; there is no separate docs deploy step.
- Agent entry: root [`llms.txt`](../llms.txt) is the compact index (core
  concepts, MCP tools/resources, URI rules, workflows, guardrails) and
  [`docs/agent-cookbook.md`](./agent-cookbook.md) holds the task-oriented
  workflows. The workflow `paths` filter includes `llms.txt`, `README.md` and
  `docs/**/*.md` so changes to them redeploy the site.
- `typedoc.json` sets `navigationLinks` so the API docs link back to
  `../index.html` (项目主页) and `../tutorial.html` (使用教程).
- Workflow: on pushes to `main` touching site/docs paths and on
  `workflow_dispatch`, GitHub Actions runs `npm ci` → `npm run site:build` →
  `peaceiris/actions-gh-pages@v4` with `publish_dir: ./site/dist`,
  `publish_branch: gh-pages`, `force_orphan: true`, using
  `permissions: contents: write`.
- First-time setup: repository Settings → Pages → Build and deployment → Source
  = *Deploy from a branch* → branch `gh-pages`, folder `/ (root)`. The site is
  then served at
  [https://math4mad.github.io/Tiny-Todo/](https://math4mad.github.io/Tiny-Todo/),
  with the tutorial at `tutorial.html` and the API docs at `api/index.html`.
- `tests/site.test.ts` guards this contract (site files, `site:*` scripts,
  workflow contents, `typedoc.json` navigation links, and the tutorial
  chapters). `site/dist/` is gitignored; never commit the build output.
- Keep the workflow `paths` filter limited to **tracked** files that actually
  feed the build: generated directories (`docs/api/`, `site/dist/`) are
  gitignored, never appear in a push event, and listing them is a dead filter.
- Do not add external CDNs or web fonts to `site/`: the landing page uses the
  system font stack and self-contained assets only.

## 8. Six-step alignment write-back contract (stage ① `/grill-with-docs`)

When an external Agent CLI runs `/grill-with-docs` for a six-step proposal, the
alignment result is a **decision asset, not a chat log**. Write it back from the
CLI through MCP into **pinned memos on the stage ① card** (title starts with
`/grill-with-docs` or `①`):

| Artifact | Title prefix | Required structure | Scope |
| --- | --- | --- | --- |
| GLOSSARY | `GLOSSARY · <topic>` | Markdown table `\| 本项目叫法 \| 含义 \| 明确不用的叫法 \|` | Project-level shared; stage ① creates / updates it |
| ADR | `ADR · <topic>` (one or more memos allowed) | `## ADR-1 <title>` (or `## D1 <title>`), then `- 决策：` / `- 备选：` (or `- 被否方案：`) / `- 代价：` / `- 状态：` | Proposal-level; attached to stage ① |
| Open Questions | `Open Questions · <topic>` | Table `\| # \| 问题 \| 是否阻塞 ② \| 建议处理 \|`; keep the memo even when the answer is “无阻塞项” | Attached to stage ①; mark blocking vs deferred |

Write-back sequence (MCP, no manual copy-paste):

1. Locate the stage ① card with `list_tasks { proposal: "<proposal id or title>" }`
   or `get_proposal`.
2. Write each artifact with `create_memo { task, title, body, pinned: true }`
   (use `update_memo` when revising; keep the same title prefix and stable IDs).
3. Hand in for human confirmation with `update_task { id: "<stage ① task>", review: true }`.
   The card enters `reviewAt` (To review) and does **not** jump to Done. A human
   accepts in the app → `done`, writes a `ResolutionRecord`; or sends it back with
   `reviewNote`, which the next agent pass reads as context. No new approval flow
   or confirmation field is needed.
4. Stage ② `/to-spec` calls `get_alignment { proposal }` (or `{ task }`) and must
   see `ready: true`. The Spec memo cites the returned memo URIs (`tiny-todo://memos/<id>`)
   and decision IDs (`ADR-1`, `D1`…). It does not re-ask or re-open decisions.

`get_alignment` is read-only and returns:

```json
{
  "task": { "id": "task_…", "title": "① 澄清与决策（/grill-with-docs）", "uri": "tiny-todo://…" },
  "ready": true,
  "missing": [],
  "blockingQuestions": 0,
  "artifacts": {
    "glossary": [{ "memoId": "memo_…", "title": "GLOSSARY · …", "pinned": true, "uri": "tiny-todo://memos/memo_…" }],
    "adr": [{ "memoId": "memo_…", "title": "ADR · …", "pinned": true, "uri": "tiny-todo://memos/memo_…" }],
    "openQuestions": [{ "memoId": "memo_…", "title": "Open Questions · …", "pinned": true, "uri": "tiny-todo://memos/memo_…" }]
  },
  "glossary": [{ "term": "…", "meaning": "…", "avoid": "…" }],
  "decisions": [{ "id": "ADR-1", "title": "…", "decision": "…", "alternatives": "…", "cost": "…", "status": "accepted", "memoId": "memo_…" }],
  "openQuestions": [{ "id": "Q1", "question": "…", "blocking": false, "note": "…", "memoId": "memo_…" }]
}
```

`ready` is true only when a pinned GLOSSARY memo has at least one term, a pinned
ADR memo has at least one decision, a pinned Open Questions memo exists, and no
open question is marked blocking. Missing labels are returned in `missing`
(`GLOSSARY` / `ADR` / `Open Questions`). The Proposal card shows the same
presence check on the stage ① row from memo titles/pins only (the page receives
memo summaries, not bodies).

### Gate

- Stage ① `ready` + human accept → stage ② may start; ② Spec only consumes the
  stage ① memos and `get_alignment` output.
- This is a **contract + soft hint**, not a hard MCP gate: there is no `checklist`
  field on `create_task` / `update_task`, and no `glossary[]` / `decisions[]`
  schema fields exist. Do not add schema fields unless a concrete consumer needs
  querying beyond memo parsing (revisit then).
- A hard hand-in check (`review: true`) is still recommended: do not call
  `complete_task` on the stage ① card before the human accepts.

### curl fallback (when the CLI has no MCP client configured)

The token and live URL live in
`~/Library/Application Support/com.todo.desktop/mcp.json` (the port can change,
especially under `npm run dev`).

```sh
MCP_JSON="$HOME/Library/Application Support/com.todo.desktop/mcp.json"
TODO_TOKEN=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['token'])" "$MCP_JSON")
TODO_URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$MCP_JSON")

# Write one pinned memo (repeat for GLOSSARY / ADR / Open Questions, or update_memo)
curl -s -X POST "$TODO_URL" \
  -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
        "name":"create_memo",
        "arguments":{"task":"<stage ① task id or tiny-todo:// link>","title":"GLOSSARY · <topic>","body":"...","pinned":true}}}'

# Hand in for review / read readiness
curl -s -X POST "$TODO_URL" -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
        "name":"update_task","arguments":{"id":"<stage ① task id>","review":true}}}'

curl -s -X POST "$TODO_URL" -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
        "name":"get_alignment","arguments":{"proposal":"<proposal id or title>"}}}'
```

## 9. Skill Map routing (MCP `route_skills` / `read_skill`)

SKILL-ROUTE `scan` writes a derived `data/skill-map.json` (`version: 1`,
`hashAlgorithm: "sha1-12"`) next to `data/skills.json`: each skill's metadata,
category, source `hash` (SHA-1 hex of the UTF-8 SKILL.md, first 12 chars — the
same convention as the scanner's existing `hash` field), and `sections`
(`title`, `level`, 1-based `line` / `endLine` anchors in the original
`SKILL.md`). Both sides must keep that hash convention in sync; an unknown
`hashAlgorithm` makes `normalizeSkillMap` reject the map instead of silently
reporting `stale: false`. `data/skills.json` keeps its old shape. The map is
local to each machine and is **not** copied into the library or the bundled
snapshot.

Two read-only MCP tools consume the live map (both are in
`ASSISTANT_READ_ONLY_TOOLS` and never write the library):

- `route_skills { query?, task?, project?, scope?, k? }` — on-demand top-K,
  default `k=3`, clamped to 1–5. Query scoring is deterministic keyword +
  category scoring (no model call); `task` accepts a to-do id or
  `tiny-todo://` link and uses its title + first 500 chars of notes. Every
  result has `id / name / category / categoryLabel / path / attached / score /
  reason / sections` (up to 3 matched sections) and never includes the full
  `description` or body. With `project`, live `SkillLink` attachments get an
  `attached: true` boost while global candidates stay visible; `scope:
  "project"` restricts results to attached skills (empty list when none).
- `read_skill { skill, section? }` — resolve a skill from the map (`id`, exact
  `name` or `relDir`) and read only that skill's `.md` inside the scan roots.
  No `path` input is accepted. Without `section` it returns the body with YAML
  frontmatter stripped; with `section` it matches the heading case-insensitively
  (exact, then unique substring) and returns that current-file slice with line
  anchors, `stale` (current file hash != map `hash`, content still returned),
  `truncated` and `body`.

If `data/skill-map.json` is missing, corrupt or not version 1, both tools throw
`RpcToolError` telling you to run `node src/cli.mjs scan` in SKILL-ROUTE;
`list_skills` / `get_skill` are unaffected. The `path` in a `route_skills`
result can also be read directly by a local agent with filesystem access.

```sh
MCP_JSON="$HOME/Library/Application Support/com.todo.desktop/mcp.json"
TODO_TOKEN=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['token'])" "$MCP_JSON")
TODO_URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$MCP_JSON")

curl -s -X POST "$TODO_URL" -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
        "name":"route_skills",
        "arguments":{"query":"test-driven development","project":"tinytodo"}}}'

curl -s -X POST "$TODO_URL" -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
        "name":"read_skill",
        "arguments":{"skill":"<skill id from route_skills>","section":"<section title>"}}}'
```

## 10. MCP write scripts & scoring tests

- **Check before write, read back after write.** Stage cards, child proposals and tickets are not idempotent on the MCP side: before creating, list with `status: "all"` and skip what already exists. After a timeout or server restart, run a read-only state check before continuing — never replay a whole write script. Write responses (`create_memo`, `create_task`, …) may not carry the new id; read `list_memos { task }` / `list_tasks` back before writing the id into notes or cross-links.
- **Reuse pre-created stage cards; never duplicate a stage.** In six-step proposals cards ②–⑥ are created once under the parent proposal (at ③): before creating any stage/ticket card, list tasks by proposal + title and reuse the existing id — never create a second `⑤ 代码评审` card. Pass only schema fields (`projectId` / `project`; `projectKey` is not a parameter and is ignored), then read the card back and verify `projectId` + `proposalId`; a projectless card also blocks `review: true` (§14).
- **Pin weights with a non-tie baseline.** When testing a soft score/boost and the sort has secondary keys, assert the score delta on a non-tie pair (or mutate the weight and watch the test go red); a tie flattened by `attached` / name order does not prove the weight exists.
- **Acceptance criteria use live invariants.** Specs must not hard-code snapshot counts (e.g. “265 skills”); assert the map is non-empty and consistent with the current scan output.


## 11. MCP tool policy & capabilities

Tiny-Todo's MCP server exposes a machine-local tool governance layer for
external MCP clients. It is stored in `app.store` under `mcp.toolPolicy` and is
**not synced** with the library; there is no MCP write tool for the policy — a
human changes it in **Settings → MCP · AI agents → MCP tools**.

Policy shape (all fields optional; normalized server-side):

```json
{
  "families": { "links": false, "tasks": true },
  "tools": { "delete_task": false, "list_links": true },
  "descriptions": { "list_tasks": "Custom description (max 2000 chars)" }
}
```

- **Families (11):** `tasks` (includes `board`, `list_tags`, `delete_tag`),
  `projects`, `proposals` (includes `get_alignment`), `memos`, `skills`,
  `links`, `seats`, `runs`, `comments`, `consultations`, `blackboard`.
  `capabilities` is always enabled and cannot be disabled.
- **Precedence:** a single-tool switch (`tools[name]`) beats the family switch
  (`families[family]`), which beats the default (on). A tool switch can
  re-enable one tool inside a disabled family.
- **Disabled tools:** removed from `tools/list` and from the dynamic
  `initialize.instructions`; a direct `tools/call` returns an error:
  `Tool "<name>" is disabled in Settings → MCP → MCP tools. Enable it there to use it.`
  Unknown tools still answer `Unknown tool: <name>`. Changes apply on the next
  request without restarting the server.
- **Description overrides:** `descriptions[name]` replaces only the tool's
  `description` (not `title`, schema or family label). Trimmed empty values are
  ignored/reset; values are clamped to 2000 characters. Effective in
  `tools/list`; `capabilities` reports `descriptionOverridden: true/false`.
- **Access & annotations:** an explicit registry maps every tool to `access:
  read | write | destructive` and standard MCP annotations:
  `readOnlyHint = access === "read"`, `destructiveHint = access ===
  "destructive"`, `idempotentHint = explicit ?? (access === "read")`,
  `openWorldHint = explicit ?? false` (`fetch_link_content`, `seat_send` are
  open-world). `tools/list` returns the effective tool objects with
  `annotations`.
- **`capabilities` (always-on, read-only):** call with `{}` to get compact JSON:
  `server { version, schema, protocol }`,
  `policy { scope: "global", storage: "machine-local", totalTools, enabledTools,
  disabledTools, overriddenDescriptions }`,
  `longTask { convention: "finished:false + waitSec", supported: false }`,
  11 `families` with every tool's `access`, `enabled`, `disabledBy` (`"tool"` /
  `"family"` / `null`) and `descriptionOverridden`, plus
  `alwaysEnabled: [{ name: "capabilities", access: "read" }]`. No tokens, URLs,
  paths or bodies are returned.
- **Health summary:** `/health` (`mcp.tools`) and `mcpStatus().tools` carry only
  `{ total, enabled, families }`; the full catalog is in `capabilities`.
  `/health` also carries read-only `decisions: { total, review, runFailed,
  proposalReady }` counts from the decisions read model — metadata only, never
  task text, memo bodies, command output, paths or tokens. It reuses the
  existing loopback endpoint and follows the existing MCP service switch; there
  is no separate `/status` endpoint, default-off switch or write API.
- **Feature switches principle:** closing an optional capability removes it
  from agent-visible surfaces (MCP tools, instructions/prompts and background
  behavior), keeps its data, and lets the human re-enable it later. The existing
  machine-local `mcp.toolPolicy` (Settings → MCP tools) is the working example;
  this round does not add a global feature-flag framework or extend its schema.
- **Deferred:** project-level overrides (a shared endpoint has no session →
  project binding), per-client config snippets (generic `Copy config` remains),
  offline/stale caching, shared host / per-session tokens, and the actual
  `finished:false + waitSec` long-running implementation. Long-task convention
  is registered in `capabilities` with `supported: false`.

```sh
MCP_JSON="$HOME/Library/Application Support/com.todo.desktop/mcp.json"
TODO_TOKEN=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['token'])" "$MCP_JSON")
TODO_URL=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['url'])" "$MCP_JSON")

curl -s -X POST "$TODO_URL" -H "Authorization: Bearer $TODO_TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"capabilities","arguments":{}}}'
```

### Implementation note (testability)

`app.store`-backed policy/settings state lives in `backend/mcpPolicy.ts`, which
imports nothing from `tjs:*` / SQLite, so `tests/mcpGovernance.test.ts` can
exercise storage + normalization in plain Node. Keep `backend/mcpService.ts`
as the thin wrapper (server lifecycle, `mcp:status` events, injection); importing
it into vitest drags `tjs:sqlite` (`backend/db.ts`) and fails. New backend
modules that read `app.store` should follow the same split: state in a tjs-free
module, wiring in the service.

## 12. Agent status semantics (ACP boundary)

This repository does not implement the Agent Client Protocol (ACP) or an ACP
bridge. Stage 73 keeps the agent layer pi-only: no ACP server, no custom CLI
provider, no multi-provider adapter, and no tool-delivery bridge for external
protocols. We borrow two status conventions from the ACP-agents analysis in
[`Research/AgentsRoom-功能调研报告.md`](../Research/AgentsRoom-功能调研报告.md)
(chapter 5) — nothing else.

### Status comes from explicit reports, never terminal guessing

- An external agent's run status must come from an explicit status/evidence
  report: `running | ok | error | canceled` plus optional verification
  metadata (the same shape as `AgentRun` + `record_verification`).
- Never parse terminal output, scrollback, silence or logs to infer status.
- No explicit report means no status and no decision item: do not invent Done
  or needs-input from terminal behavior.

### `RunStatus` stays four values

- `AgentRun.status` (`RunStatus`) remains `running | ok | error | canceled`; do
  not add a `needs-input` / `waiting` status value or an
  `AgentRun.pendingInput` field in this iteration.
- Waiting for human input or tool permission is not a `RunStatus` value; it is
  a human decision item.

### Waiting input / permission is a human decision item

- When a future external MCP agent blocks on a human answer or tool approval,
  it belongs in the existing **Decisions** queue (the same human inbox, not a
  second inbox) using the human-inbox P1.5 consultation request
  (`request_decision` / Consultation Request) as its entity. Proposal ③ defines
  this semantic contract only; the P1.5 backlog proposal
  `tiny-todo://projects/tinytodo/proposals/proposal_ec4a79974d68` owns the
  structured entity and UI, and the two proposals cross-link via `sourceLinks`.
- Resolving a waiting-input/permission item must write a new kind of
  `ResolutionRecord` so every human decision leaves a record. The new kind's
  name and fields are deferred to implementation (Open Questions Q1).
- The existing pi permission gate (`SeatRunEvent.permission`) stays transient in
  this iteration: not persisted, not in Decisions. It is registered as a
  candidate future source for `needs-input` items.

### Trigger and scope

- Trigger for implementation: a real external MCP agent tracks a run through
  Tiny-Todo and waits for a human approval/answer; implement it together with
  P1.5 when triggered. Until then this is a registered convention only.
- This proposal changes code/schema/MCP tools/UI **not at all**; the only
  deliverable is this documentation section plus the alignment memos.

## 13. Verification failures & rework template

`RunVerification` keeps its metadata-only boundary and gains an optional,
normalized `failures` array (Library version 17):

```json
{
  "commands": [{ "command": "npm test", "exitCode": 1, "summary": "2 failed" }],
  "tests": { "total": 12, "passed": 10, "failed": 2, "summary": "2 failed" },
  "diff": { "files": 2, "insertions": 8, "deletions": 1 },
  "failures": [
    {
      "name": "renders review evidence",
      "file": "tests/review.test.ts",
      "line": 42,
      "message": "expected text to be visible"
    }
  ],
  "source": "agent",
  "recordedAt": "2026-12-19T01:00:00.000Z"
}
```

- **Shape / limits:** `failures[]` has at most 10 entries (first 10 kept in
  order); each `name` is required (trimmed, single line, ≤200 chars); `file` is
  optional string (trimmed, ≤300); `line` is an optional positive integer or
  `null`; `message` is an optional single-line summary (≤200). Empty names and
  non-objects are dropped. **No stack traces, command output, logs or report
  files** are stored.
- **Backward compatibility:** missing or non-array `failures` normalizes to
  `[]` for old runs and old `ResolutionRecord.evidence` snapshots;
  `LIBRARY_VERSION` is `17`. Only the JSON payload changes — no SQLite table or
  column migration. `ResolutionRecord.evidence` keeps the full normalized
  `RunVerification`, so accept/return decisions retain the bounded failures.
- **Evidence rule:** `hasRunEvidence` is true when commands, tests, diff **or**
  `failures` are non-empty (a failures-only report still needs review instead
  of showing "no evidence").
- **MCP `record_verification`:** accepts an optional `failures` array in
  addition to `commands`/`tests`/`diff`; failures alone are a valid report.
  `list_runs` / `get_run` return the normalized `verification.failures`.
  Example:

```json
{
  "name": "record_verification",
  "arguments": {
    "taskId": "task_...",
    "failures": [
      {
        "name": "renders review evidence",
        "file": "tests/review.test.ts",
        "line": 42,
        "message": "expected text to be visible"
      }
    ]
  }
}
```

- **P0 display:** `ReviewPanel` lists `failures` (name, optional
  `file:line`, message; first 10). `DecisionEvidence` shows the failed count
  plus the first failure summary; `ResolutionTimeline` keeps count summaries
  only.
- **P1 rework draft:** when failed-test evidence exists
  (`failures.length > 0` or `tests.failed > 0`), opening **Send back** in
  `ReviewPanel` prefills an empty reason draft with a localized (en/zh)
  template: failed-test lines (`name (file:line): message`), the omitted count
  when more than 10/failed count is larger, and a closing instruction **not to
  fix by disabling, skipping or deleting the tests** (and to report results
  with `record_verification`). The template is ≤1200 characters; the
  instruction is always preserved if truncation is needed. It is editable and
  never auto-sent or auto-dispatched — clicking **Send back with reason** is
  still the only action that writes `reviewNote` and returns the card. Existing
  non-empty reasons are never overwritten; without failed-test evidence no
  template or test instruction is added.
- **Dispatch prompt:** `DISPATCH_NOTE_LIMIT` is 1200 (was 300), so a prefill
  up to 1200 chars reaches the next dispatch under `## 上次退回原因`;
  `DISPATCH_PROMPT_LIMIT` stays 4000. The delivery requirements remind agents
  to report failed tests via `record_verification` `failures`.
- **Not included:** Tiny-Todo does not run tests, discover suites, watch files,
  execute inside containers, or add `tests_run` / `tests_results` MCP tools.
  The MCP long-task convention stays the proposal ② `capabilities.longTask`
  registration (`finished:false + waitSec`, `supported: false`); no async
  helper or polling tool is added. The P2 read-only test trend/summary view is
  deferred until a real multi-language/multi-project need appears.

## 14. Todo list capture, personal reminders & Send to pi

- **Personal reminders vs executable tasks:** a task with `projectId: null`
  (Inbox) is a personal reminder and cannot be handed in for review. MCP
  `create_task` / `update_task` reject `review: true` on a final projectless
  task with `RpcToolError` (attach a project first, even in the same update).
  Legacy projectless tasks with `reviewAt` stay readable and processable.
- **Capture split scope:** long/multi-line input is split into a short title
  plus full `notes` only in QuickAdd / `useCreateTask` and the global
  assistant's local capture (`splitCaptureInput` via `parseCaptureInput` in
  `src/lib/captureParse.ts`). When a multi-line first line contains only
  quick-add metadata (`明天`, `#Acme`, `!!`), `parseCaptureInput` merges leading
  metadata-only lines into the first line that yields a non-empty title,
  preserving project / when / priority / tags and bounding the title to 80
  characters; `notes` still stores the full normalized original. MCP
  `create_task` and LLM assistant actions keep their explicit `title` / `notes`
  and do not auto-split.
- **Send to pi draft format:** `buildTaskAssistantDraft` outputs
  `Task:/Title:/Notes:` in English and `任务：/标题：/备注：` in Chinese (labels
  stay `Task/Title/Notes` and `任务/标题/备注`; separator is ASCII `:` for en
  and full-width `：` for zh, with no space). It only includes the task URI,
  title (≤120), and notes excerpt (≤300), omits the notes line when empty, and
  caps the whole draft at 800 characters.
- **Send to pi is prefill only:** the row menu action prefills a bounded task
  context draft (URI, title, notes excerpt) into the Dock assistant input and
  focuses it. It never sends, dispatches a run, or writes the task; a human
  still sends explicitly through the existing paths.

## 15. Implementation & review guardrails (retro)

- **Guard order in MCP updates:** keep validation (including `review: true`'s
  project gate) before side effects such as `ensureTags`, but when moving a
  side effect after a gate, write its result onto the object that is actually
  persisted — in `backend/mcp/tools/tasks.ts` `update_task` that is
  `merged.tagIds = ensureTags(...)`, not `patch.tagIds` behind an earlier
  `{ ...task, ...patch }`. Keep a success-path `update_task { tags }` test
  alongside rejection tests; moving that block once silently dropped tags
  while the full suite stayed green because only the rejection path was
  covered.
- **Acceptance examples beat generic templates:** when a spec's generic format
  template conflicts with a language-specific acceptance example (e.g. en
  `Task:` vs zh `任务：`), follow the acceptance example, assert the exact
  output in both locales (`tests/taskCapture.test.ts`), and record the concrete
  contract in §14. For local deterministic capture, keep an integration test
  through `askAssistant` (`tests/assistant.test.ts`) proving a short title and
  full multi-line `notes` are created without a model call.
- **Evidence only from executed commands.** Record mutation experiments, test
  counts and PASS rows only after actually running the command and observing its
  output; copy real outputs and fill every placeholder (`memo_XXXXX`,
  `（待进行）`, `TODO`) before completing a card or pinning a memo. If a retro
  finds a false or placeholder claim in an earlier memo, move it to the correct
  card and correct it with an explicit note. Do not start `npm run dev` /
  `tinyjs dev` for a read-only static review — `npm test` / `tsc` / `build` are
  enough; when real UI interaction is needed, reuse the existing app/MCP
  endpoint from `mcp.json` instead of spawning duplicate instances.

## 16. Project mission template (notes / brief)

Optionally put a short mission block in `Project.notes`
(`.ProjectTask/project.json` `notes`) or a proposal brief:

- **Goal:** …
- **Non-goals:** …
- **Boundaries:** …

This is a text convention with zero schema change — do not add a `Project.mission`
field or Workspace entity.

### Git worktrees (Stage 83)

- The Git page lists linked worktrees and lets you explicitly create, remove and
  prune them (desktop only, confirmation required). Removal never uses
  `--force`, keeps the branch, and refuses dirty / locked / main trees; there is
  **no automatic merge, push, commit or cleanup**.
- Project scanning treats a linked worktree (`.git` file →
  `gitdir: …/.git/worktrees/<name>`) as the main tree's working tree, not a
  duplicate key conflict.
- Tasks can record `branch` and `worktree` (empty = main tree / unknown) through
  `create_task` / `update_task` or the task detail panel. Stage 84 autopilot
  runs use a per-run linked worktree/branch and record it in `RunManifest.cwd`
  / `branch` / `workspace` (main tree is never edited by an isolated run).
- `.ProjectTask/board.json` is written only from the main working tree. Agents
  working in a linked worktree should not commit their stale copy of
  `board.json`; leave board snapshots to the main tree.

## 17. Auto run manifest & run progress self-report (Stage 80)

### `RunVerification.manifest` (auto-captured, metadata only)

A pi/autopilot run now leaves an automatic manifest alongside agent-reported
verification. Stage 80 added no schema bump (JSON payload only — no table/column
migration):

```json
{
  "startSha": "aaaaaaa",
  "endSha": "bbbbbbb",
  "branch": "main",
  "dirtyBefore": false,
  "dirtyAfter": true,
  "cwd": "/path/to/repo",
  "env": { "node": "22.1.0", "pi": "1.10.0", "app": "0.1.0" },
  "dependencyDigest": "sha256:abcdef0123456789",
  "toolCalls": [{ "name": "bash", "total": 2, "ok": 2, "error": 0 }],
  "diff": { "files": 2, "insertions": 5, "deletions": 1 },
  "capturedAt": "2026-12-19T08:00:00.000Z"
}
```

- **Capture path:** `seat:send` remembers a start git snapshot for the run;
  when autopilot sees `done` / `error` it calls `seat:manifest`, which compares
  start → end (`git diff --numstat <startSha>`), reads short env versions,
  lockfile digest (sha256 prefix or fallback FNV), and summarizes tool events.
  The page stores the result via `mergeManifestIntoVerification`, keeping any
  agent-reported commands/tests/failures and setting `source: "run"` when there
  was no agent evidence.
- **Agent evidence still merges:** `record_verification` merges into the run
  with `mergeAgentIntoVerification` and preserves `manifest` plus auto `diff`
  when the agent passes only tests/commands/failures. Conflict rule: incoming
  agent fields win, missing fields fall back to existing auto metadata.
- **Evidence rule:** `hasRunEvidence` is true when commands, tests, failures,
  diff **or** `manifest` is non-empty (a manifest-only run is reviewable).
- **Metadata boundary:** no stdout/stderr, no tool arguments, no dependency
  list bodies; tool calls store only name + total/ok/error counts.
- **UI:** `ReviewPanel`, `DecisionEvidence`, `TaskPackView` label auto-captured
  evidence (`source: "run"` / `auto manifest` badge) and show a compact
  `RunManifestSummary`; old runs without manifest render unchanged.

### `report_run_progress` MCP tool

Agents may self-report what they are doing so humans do not need a terminal:

```json
{
  "name": "report_run_progress",
  "arguments": {
    "taskId": "task_...",
    "state": "testing",
    "doing": "running vitest",
    "intent": "fix the failing test",
    "nextRisks": ["flaky timing"]
  }
}
```

- `state` is required and one of `exploring | editing | testing | blocked | finishing`;
  `doing` ≤200 chars, `intent` ≤300 chars, `nextRisks` up to 5 × 200 chars
  (trimmed, de-duplicated). Pass `runId`, or `taskId` to target that card's
  latest run. Registered in `mcpPolicy` under family `runs`, access `write`.
- Stored as `AgentRun.progress = { state, doing, intent, nextRisks, updatedAt }`;
  `get_run` / `list_runs` return it. Dispatch prompts ask agents to report on
  phase changes, not on every tool call.
- **Read-only UI:** Decisions shows an **In flight (n)** section from
  `collectInFlightRuns` (running runs joined to card/project, stale highlighted),
  explicitly **not counted** in the pending-decision total / `HealthDecisions`.
  `SeatArea` also renders the progress block after a run ends. No new scheduler
  or status value is introduced (`AgentRun.status` remains four values).

### Stage 84 — per-run worktree workspace & rollback (M8c)

- `seat:send { isolate: true, label? }` creates a fresh linked worktree at
  `<main>-run-<runId>` on branch `agent/run-<runId>` (HEAD of the main tree),
  remembers the main tree's dirty state, and starts pi with `cwd` set to that
  worktree. Non-git folders fall back to a `mode: "shared"` workspace (no
  isolation) so autopilot still runs.
- `RunManifest.workspace` (optional JSON metadata, no schema bump) records
  `{ mode, path, branch, mainCwd, baseSha, baseBranch, mainDirtyBefore, cleanup,
  autoCommitted, rolledBackAt }`; manifest `cwd` / `startSha` / `endSha` /
  `branch` describe the actual run workspace. `cleanup` is
  `active | kept | cleaned | rolled_back | shared`.
- `seat:manifest { ok }` finalizes the workspace: on success leftover dirty
  changes are auto-committed only on the run branch (`autoCommitted: true`);
  a clean worktree with no commits is removed (`cleaned`); a worktree with
  uncommitted/committed work is kept for review (`kept`). Failure/cancel never
  touches the main tree and keeps partial work for review; no auto-merge/push.
- Failed runs with a kept worktree can be rolled back from task detail with a
  confirmation (`seat:workspace:rollback`): reset/clean the worktree to
  `baseSha`, remove it, and safely delete its run branch (`-d`).
- `SeatBar`, task detail `SeatArea` and `RunManifestSummary` (including the
  delivery pack) show the active/finished run worktree, branch and cleanup
  status.

## 18. Plan ledger, anchored review comments & interventions (Stage 81)

### Schema & sync changes

- `LIBRARY_VERSION` 17 → 18: new `reviewComments: ReviewComment[]` collection.
  SQLite `DB_SCHEMA_VERSION` 5 → 6 adds the `review_comments` table + indexes
  (`task_id`, `project_id`, `proposal_id`, `status`); payload JSON carries the
  full comment. `board.json` exports/imports `reviewComments` with `projectId`
  remapped on adoption; peer sync uses id + `updatedAt` last-write-wins + tombstones.
- `ResolutionRecord` gains optional `intervention?: InterventionRecord` and two
  new kinds: `divergence-accepted` and `human-intervention` (both `decision:
  "accepted"`). Old libraries normalize safely; unexpected kinds fall back to
  `review-accept`.
- No new routes/deep links.

### Plan ledger (M5, derived read model)

- `src/shared/planLedger.ts` `buildTaskPlanLedger(library, taskId)`:
  - `conceptual`: task checklist steps (`id / title / required / done`);
  - `executed`: run count, command/failed-command counts, tests summary, diff
    summary, commits, resolution/intervention counts;
  - `divergences`: `unmet-required`, `missing-evidence`, `checklist-changed`,
    `failed-run-retry`, `commit-without-evidence`, each with trigger, resolved
    state and linked `ResolutionRecord` (accepting writes
    `ResolutionRecord(kind: "divergence-accepted", note: <divergence id>)`);
  - `interventions`: `human-intervention` resolution records.
- MCP read-only `get_plan_ledger { task }` (family `runs`); Assistant read-only
  whitelist includes it.
- UI: `PlanLedgerView` inside the readiness pack — concept vs execution,
  divergence list with **Accept divergence** / **Request explanation** (creates a
  human `plan-step` comment) and intervention history.

### Anchored review comments (M6)

- `ReviewComment` shape: `id / projectId / taskId / proposalId / parentId /
  anchor { kind, id, label } / body / status (open|resolved|wontfix) / author
  (human|agent) / resolution { resolvedBy, note, delta { runId, commit,
  evidenceAdded, checklistChanged, planStep }, resolvedAt } / timestamps /
  deletedAt`.
- Anchor kinds: `checklist-item`, `task-notes`, `run-evidence`,
  `evidence-command`, `diff-file`, `proposal-goal`, `plan-step` (UI exposes
  task notes, latest run evidence, commit diff file, proposal goal, checklist
  items, plan-step comments from ledger).
- MCP tools (family `comments`, tools 55 → 59):
  - `list_review_comments { taskId?, proposalId?, project?, status?, limit? }`
    (read; Assistant read-only whitelist);
  - `add_review_comment { taskId?|proposalId?|project?, anchor, body, parentId? }`
    (author `agent`; validates anchor kind/body/target);
  - `resolve_review_comment { id, resolutionNote, delta, status? }` (requires
    at least one delta field and an open comment; already-resolved rejects).
- UI: `ReviewComments` in task detail lists comments/anchors, lets humans add
  comments and resolve with note + delta links; ReviewPanel / readiness pack
  show open comment counts. Task detail / pack show delta summary
  (“Changed: commit x · evidence added …”).
- `tests/reviewComments.test.ts`, `tests/projectBoard.test.ts` cover
  normalization, LWW merge, board export/import remap, MCP add/list/resolve,
  invalid input rejection and assistant read-only whitelist.

### Traceable direct intervention (M7)

- `src/shared/intervention.ts`: target mapping (`title | notes | checklist |
  commit`), short FNV-1a hash of before/after values (no content stored).
- `useIntervention(task)` captures human edits while the card is in Doing
  (open) or waiting for review; `InterventionPrompt` asks an optional one-line
  “why?”. Saving dispatches `humanInterventionRecorded` →
  `ResolutionRecord(kind: "human-intervention", intervention { target,
  beforeHash, afterHash, intent, linkedCommentId, updatesExecutedPlan }, note =
  intent)`.
- `ResolutionTimeline` shows the new kinds + interval detail; plan ledger lists
  interventions; `buildDispatchPrompt` appends `## 人工介入记录` (max 5 lines /
  600 chars, clipped by the 4000-char prompt cap) from the card's
  `human-intervention` records.
- `tests/intervention.test.ts` covers hashing, reducers, normalization,
  dispatch prompt injection/cap and i18n keys.

## 19. Structured consultations / ask-human inbox (Stage 82)

### Schema & sync

- `LIBRARY_VERSION` 18 → 19: new `consultations: Consultation[]` collection.
  SQLite `DB_SCHEMA_VERSION` 6 → 7 adds `consultations` table + indexes
  (`task_id`, `project_id`, `proposal_id`, `status`); payload JSON carries the
  full entity. `board.json` exports/imports `consultations` with `projectId`
  remapped on adoption; sync merges by id + `updatedAt` LWW + tombstones.
- `ResolutionKind` gains `consult-answered` and `ResolutionDecision` gains
  `answered`; answering a consultation writes a ResolutionRecord with
  `note = "<option label> — <note>"` and links `Consultation.resolutionId`.
- `HealthDecisions` gains `consult` (open consultations) alongside `review`,
  `runFailed`, `proposalReady`; `total` includes consultations.

### Entity & shared model

- `Consultation` fields: `id / projectId / taskId / proposalId / question /
  options[{ id, label, tradeoff, recommended }] (1–4) / recommendation /
  riskNote / blocking / evidenceLinks[] (≤5) / status (open|answered|canceled) /
  answer { optionId, note, decidedAt } / resolutionId / timestamps / deletedAt`.
- `src/shared/consultations.ts`: normalization limits (question 500, option
  label 120, tradeoff 300, recommendation/risk 500, note 2000, ≤4 options, ≤5
  evidence links), `createConsultation`, `answerConsultation` (open only + valid
  option).
- `src/shared/decisions.ts`: `DecisionKind` adds `consult`; open consultations
  become `consult:<id>` decision items (question, options, recommendation,
  riskNote, blocking priority 3, linked task evidence if present, task/proposal
  URI) sorted between failed runs and normal reviews. `decisionChoices` returns
  `answer`; `countDecisionItems` counts `consult`.

### MCP tools (family `consultations`, tools 59 → 63, families 11)

- `ask_human { taskId?|proposalId?|project?, question, options[1–4]{ label,
  tradeoff?, recommended? }, recommendation?, riskNote?, blocking?,
  evidenceLinks? }` (write): validates question/options/targets, derives
  projectId/taskId/proposalId, creates an open consultation, returns it.
- `list_consultations { taskId?, proposalId?, project?, status?, limit? }`
  (read; Assistant read-only whitelist) and `get_consultation { id }` (read;
  Assistant whitelist) — read back status/answer/resolutionId.
- `answer_consultation { id, optionId, note? }` (write): answers an open
  consultation (UI uses the same shared `answerConsultation`), writes a
  `consult-answered` ResolutionRecord; rejects unknown option / already
  answered.
- Permission confirm gates stay synchronous and are NOT moved into this inbox.

### Human UI

- Decisions queue renders `ConsultationCard`: kind / blocking badges, project,
  waiting time, question, recommendation, risk note, linked evidence summary +
  evidence links, task/proposal jump, radio-style option list with tradeoffs and
  recommended badges, optional note textarea, submit writes
  `consultationAnswered`.
- Store: `consultationsAdapter`, `consultationCreated`, `consultationAnswered`
  (sets status/answer/resolutionId + adds consult-answered ResolutionRecord),
  selectors and `selectLibrary` integration; `ResolutionTimeline` shows
  `Consultation answered` and the answer note.
- i18n en/zh covers consultation card, resolution kind, MCP family label;
  `tests/consultations.test.ts` covers normalization, LWW merge, board.json
  remap, decision read model/counts, reducer answer + resolution, MCP
  ask/list/get/answer + validations, Assistant whitelist and i18n keys.

## 20. Stage document URIs & task audit link (Stage 85)

- `src/shared/uri.ts`: `stageUri(project, file)` builds
  `tiny-todo://projects/<key>/stages/<file>` (accepts `Stage84.md` or
  `Stage/Stage84.md`; canonical form uses the bare file name). `TodoRoute` gains
  `{ kind: 'stage', project, stage }`; `/projects/<key>/stages` remains the
  project Stages tab. Hash form: `#/projects/<key>/stages/Stage84.md`.
- Applying a stage URI switches to the project's `stages` tab and opens that
  note's dialog (`ui.focusedStage`). Stage rows carry a copy-URI button; the
  route/hash restores the open note after refresh; a missing file toasts and
  returns to the tab.
- `Task.stageUri: string` (additive, default empty, no `LIBRARY_VERSION` bump)
  stores the audit note URI; editable in task detail Work section (with an
  open button), accepted by MCP `create_task` / `update_task`, returned by
  `presentTask`, and exported/imported through `board.json`.
- Markdown/notes/memo links to a stage URI resolve to a `stage` mention chip
  labelled with the file name.
- MCP resource template `tiny-todo://projects/{projectKey}/stages/{stageFile}`
  returns the note's markdown text via `resources/read` (local project repos).
