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
>   `commit` / `machine` / `model`, exactly as below.
>
> The Tiny-Todo instructions below remain accurate **for this repository only**
> (its own MCP server, `~/Library/Application Support/com.todo.desktop/mcp.json`).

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

`.ProjectTask/board.json` is a portable snapshot of the project's work history:
tasks (including completed ones), their memos, proposals and the tags those
tasks reference. The app refreshes it after saves and on launch for local
folders that already carry `.ProjectTask/`. Chat threads and agent runs are
intentionally **not** included. Commit it with the code when handing a project
to someone else (or keep the repo private/public according to the content);
a new owner's app imports it once when it first adopts the project, then that
owner's own `todo.db` / `todo.json` is authoritative. Do not hand-edit
`board.json` — the app overwrites it.

`Stage/` is the project's own history of decisions: one file per stage, named
`Stage<number>.md`, holding the **requirement, the implementation and the
verification** of that stage. The app lists them in numeric order (`Stage2.md`
before `Stage10.md`) and renders each one inline, so do not add a second index —
the folder *is* the index.

`Snapshot/` is optional. Drop `png` / `jpg` / `webp` / `gif` files in; the app
shows them as thumbnails. Keep them under 8 MB each.

## 2. Register the project with the app

The app runs a local MCP server. Its URL and bearer token are in
`~/Library/Application Support/com.todo.desktop/mcp.json` (or Settings → MCP →
Copy config). Nothing else needs to be configured.

`ensure_project` is the call for this: it is idempotent, so running it again
(by hand, or in CI) never creates a second project. Pass the **local folder** as
the repo so the Git tab and the project page have something to read — and the
app writes that folder's `.ProjectTask/project.json` for you.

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
| `update_task` | move it (`stage`), annotate it (`commit`, `machine`, `model`) |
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
  "commit":"<short sha>","machine":"<hostname>","model":"<model id>"}}
```

`commit` is what the Git tab matches on: click a commit there and the to-dos
whose work landed in it are listed (sha prefix, both directions). Commits made
before the field existed simply show an empty list — no backfill.

## 3. What the app will show

The project page's **Overview** tab reads the folder directly (nothing to
upload, refresh is one button):

- `README.md` and `AGENTS.md`, rendered
- every `Stage/*.md`, in numeric order, expandable inline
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
[ ] folder exists, git repo with a remote
[ ] .ProjectTask/project.json — key (+ title, color, area, commands)
[ ] .ProjectTask/board.json — history snapshot (app-written; commit for handoff)
[ ] README.md   — what it is, how to run it
[ ] AGENTS.MD   — rules for agents working here
[ ] Stage/      — Stage1.md … one per stage, requirement + implementation + verification
[ ] Snapshot/   — screenshots (optional)
[ ] folder is under a Settings → Project folders root (or run scan_projects)
[ ] ensure_project {key, title, repo:{kind:"local", target:<abs path>}}
[ ] create_task for the work; update_task with commit/machine/model when done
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
  TypeDoc output) into `site/dist/api` and writes `.nojekyll`; there is no
  separate docs deploy step.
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
