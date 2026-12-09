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
├── README.md      what it is + how to run it          (the agent writes this)
├── AGENTS.MD      the rules an agent must follow here (the agent writes this)
├── Stage/         one Markdown per stage, see below
└── Snapshot/      optional screenshots, shown as a gallery
```

The folder is a git repository with a remote (`git init && git remote add …`,
or `gh repo create`), because the app draws its history in the project's **Git**
tab.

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
the repo so the Git tab and the project page have something to read.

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
- **Writes go through MCP, not through the files.** Do not edit `todo.json` or
  `todo.db` by hand while the app is running: the app owns them and will
  overwrite you on the next save. `todo.json` is the portable export, not an
  input.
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
[ ] README.md   — what it is, how to run it
[ ] AGENTS.MD   — rules for agents working here
[ ] Stage/      — Stage1.md … one per stage, requirement + implementation + verification
[ ] Snapshot/   — screenshots (optional)
[ ] ensure_project {key, title, repo:{kind:"local", target:<abs path>}}
[ ] create_task for the work; update_task with commit/machine/model when done
```
