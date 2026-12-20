# Todo

A small, fast desktop to-do app — built with TinyJS (native webview + txiki.js
backend), React, Redux Toolkit, TypeScript, Tailwind CSS and shadcn-style
primitives. It lives in the menu bar, syncs device-to-device over Tailscale, and
animates every state change with Motion.

**Project site:** [https://math4mad.github.io/Tiny-Todo/](https://math4mad.github.io/Tiny-Todo/)
· [工作流图解（workflow.html）](https://math4mad.github.io/Tiny-Todo/workflow.html)
· [使用教程（tutorial.html）](https://math4mad.github.io/Tiny-Todo/tutorial.html)
· [TypeDoc API 文档](https://math4mad.github.io/Tiny-Todo/api/index.html)
· [llms.txt（Agent 索引）](https://math4mad.github.io/Tiny-Todo/llms.txt)
— built from `site/` and published to the `gh-pages` branch by GitHub Actions.

## Features

- **Things-style lists** — Inbox, Today, Upcoming, Anytime, Someday, Logbook
- **Decision readiness pack & delta-first review (Stage 78)** — every waiting item in **Decisions** and every project card opens a decision-ready pack (what is being decided, evidence outcomes, gaps, provenance and links); after a decision, the card shows what changed since then (new runs, evidence, tests, diff, verdict, checklist, commit)
- **Auto run manifest & live progress (Stage 80)** — autopilot/pi runs automatically capture git start/end shas, branch, dirty flags, diff stats, environment versions, lockfile digest and tool-call counts into `RunVerification.manifest` (metadata only); agents report state / intent / next risks through MCP `report_run_progress`; Decisions shows a read-only **In flight** section and task detail shows the self-report
- **Plan ledger, anchored review comments & interventions (Stage 81)** — every card gets a **Plan vs execution** ledger (conceptual checklist vs runs/evidence, divergence map with Accept / Request explanation), addressable review comments anchored to checklist items / evidence / diff files / plan steps with resolve-delta records, and traceable human interventions (before/after hash + optional why) that reach the next dispatch prompt
- **Structured consultations / ask-human inbox (Stage 82)** — agents call MCP `ask_human` with a question, 1–4 options (tradeoffs + recommended flags), recommendation / risk note / blocking flag / evidence links; **Decisions** shows a consultation card where a human picks an option and adds an optional note; the answer writes a `consult-answered` ResolutionRecord and is read back via `get_consultation` / `list_consultations`
- **Kanban board** — Inbox / To do / Doing / Done columns, drag and drop cards,  per-column quick add, springs and layout animation; the list and the board are
  two views of the same tasks (`stage` is stored with the task and synced). Every
  project has its own board too, on the project page's **Board** tab
- **Commit → to-do** — a to-do records the commit its work landed in (plus the
  model and the machine that did it, `本机` fills the hostname). Clicking a commit
  in a project's **Git** tab lists the to-dos linked to it, matched by sha prefix;
  commits from before this field existed simply show an empty state
- **Dock** — a floating dock for the integrated mini-OS: the board, the Skill
  browser and the link shelf are live; the folder / book shortcuts are reserved
  for later
- **Skill browser** — reads the [SKILL-ROUTE](../SKILL-ROUTE) catalog (every
  skill on this machine, classified), with category rail, search, SKILL.md
  preview and per-project attachments (see below)
- **Link shelf** — dev pages grouped by category (TS/JS, React, Prompt
  Engineering, Agent, LLM, plus your own), opened in an app window or the
  browser, editable and synced (see below)
- **MCP server** — a localhost Model Context Protocol endpoint so an agent can
  read and write your to-dos and projects (see below)
- **Project links** — every project has a stable key, so a code project and its
  todo project share `tiny-todo://projects/<key>/tasks` links in both directions
- **Markdown memos** — every to-do can own any number of markdown memos, edited
  in a split editor with live preview, autosaved and synced; to-dos and memos
  link both ways
- **Areas, projects and tags** with colours, counts and per-project views. A
  project page is a small workspace with feature tabs — **List**, **Board** and
  **Git** (the repository tree moved out of the list into its own page) — and the
  tab bar is data-driven, so another page is one row plus one branch
- **Project overview (Stage 15/16)** — a project page reads its folder: `README.md`
  and `AGENTS.md` on the Overview tab, with the folder's `Stage/*.md`, the skills it
  uses, the MCP servers agents may call and a `Snapshot/` gallery (responsive grid,
  click to enlarge) each as their own tab. New here? See
  [docs/for-agents.md](docs/for-agents.md) for the folder convention and the MCP call
  that registers a project.
- **Rich to-dos** — notes, deadlines, scheduled days, priorities, repeat rules,
  checklists and tag chips
- **Quick add with a tiny grammar** — `Book flights tomorrow #Travel @errand !!`
  (`#project`, `@tag`, `today` / `tomorrow` / `someday`, `!`–`!!!`)
- **Command palette** — ⌘K to jump to any list, project, tag or to-do
- **Menu bar + tray** — today count in the menu bar, tray menu for quick actions,
  Dock badge, native menu bar with keyboard shortcuts
- **SQLite storage (Stage 13)** — every entity lives in one `todo.db`
  (`tjs:sqlite`, one table per entity + indexed columns + a JSON payload), so two
  agents writing at once can't drop each other's rows; changes export to the
  `todo.json` beside it in the app's data folder
- **Tailnet sync (Stage 27)** — no iCloud: two copies of the app exchange their
  library directly over Tailscale (`/sync/library`, bearer token), merged per
  item with last-write-wins. Storage itself stays local to each machine.
- **Light and dark** — follows the system by default, or pin a theme
- **English / 中文** — follows the system language by default; switch it in
  Settings → Language. The native menu bar and tray menus follow too.

## Screenshots

<div align="center">

<table>
  <tr>
    <td align="center"><img src="dev-snapshot/047d4c3c-0d74-4cc6-a8f7-9c0ca01c8cde.jpeg" width="600" alt="Main window - Inbox view"/><br/><sub>Inbox view</sub></td>
    <td align="center"><img src="dev-snapshot/0a55e020-1676-4668-9352-3c08c6845d77.jpeg" width="600" alt="Task detail pane"/><br/><sub>Task details</sub></td>
    <td align="center"><img src="dev-snapshot/1b220c8a-308f-4742-9496-67fd1a09e1d0.jpeg" width="600" alt="Command palette"/><br/><sub>Command palette (⌘K)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="dev-snapshot/3f42551b-2858-477e-a14c-50defebf2a54.jpeg" width="600" alt="Projects sidebar"/><br/><sub>Projects & areas</sub></td>
    <td align="center"><img src="dev-snapshot/7df60efd-2522-4945-9335-d99dddab79b2.jpeg" width="600" alt="Settings panel"/><br/><sub>Settings</sub></td>
    <td align="center"><img src="dev-snapshot/850ac73a-1608-464b-86af-31033a08ddfe.jpeg" width="600" alt="Menu bar & tray"/><br/><sub>Menu bar & tray</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="dev-snapshot/93fe9cd9-e2ad-46d5-8a65-2c01c0d27428.jpeg" width="600" alt="Dark mode"/><br/><sub>Dark mode</sub></td>
    <td align="center"><img src="dev-snapshot/d219d4b7-e9c2-46a3-87be-f34af329c6a9.jpeg" width="600" alt="Today view"/><br/><sub>Today view</sub></td>
    <td align="center"><img src="dev-snapshot/e47bd1d6-6123-467f-917d-615f399ef51a.jpeg" width="600" alt="Upcoming view"/><br/><sub>Upcoming</sub></td>
  </tr>
</table>

</div>

## MCP (AI agents)

The backend runs a [Model Context Protocol](https://modelcontextprotocol.io) server
on `http://127.0.0.1:7317/mcp`, bound to localhost only. It starts with the app
and stops when the app quits.

**External agents:** start with [`llms.txt`](https://math4mad.github.io/Tiny-Todo/llms.txt) (also in this repo's root) for the compact index, then read [`docs/agent-cookbook.md`](./docs/agent-cookbook.md) for task workflows and [`docs/for-agents.md`](./docs/for-agents.md) for contracts. The site publishes Markdown copies of `README.md` and top-level `docs/*.md` at `https://math4mad.github.io/Tiny-Todo/{README.md,docs/<file>.md}`; fetch only the pages you need.

Open **Settings → MCP · AI agents** to turn it off, copy the endpoint or the token,
rotate the token, or copy a ready-made client config:

```json
{
  "mcpServers": {
    "todo": {
      "type": "http",
      "url": "http://127.0.0.1:7317/mcp",
      "headers": { "Authorization": "Bearer <token from Settings>" }
    }
  }
}
```

Transports: streamable HTTP (`POST /mcp`) and the legacy HTTP+SSE pair
(`GET /sse` + `POST /messages`). Every request except `GET /health` needs the
bearer token; without it the endpoint answers 401.

Every tool also accepts a project by **key** or by `tiny-todo://` link, and
task/project payloads carry their `uri`, so an agent can hand a link straight
back to the human.

### Tools

| tool | what it does |
| --- | --- |
| `list_tasks` | filter by view, kanban stage, project, tag, text or status |
| `get_task` | one to-do in full (notes, checklist, repeat) |
| `create_task` | title + optional notes, when, deadline, priority, project, tags, stage |
| `update_task` | patch fields; `project: null` files it back to Inbox, `stage: done` completes it |
| `complete_task` | complete or reopen |
| `move_task` | move a card between Inbox / To do / Doing / Done |
| `delete_task` | soft-delete (tombstone, so it syncs) |
| `list_projects`, `create_project`, `delete_project` | projects (delete moves their to-dos back to Inbox) |
| `ensure_project` | idempotent: reserve/link a project **key** at project-init time |
| `list_tags`, `delete_tag` | tags; `create_task` creates missing ones |
| `board` | the four kanban columns as JSON |
| `list_memos` | memos by to-do, project or text query |
| `get_memo`, `create_memo`, `update_memo`, `delete_memo` | read and write markdown memos (`task: null` detaches one) |
| `get_alignment` | read stage ① GLOSSARY / ADR / Open Questions memos and report readiness (`task` or `proposal`) |
| `list_skills` | search the skill catalog; `project: <ref>` lists only that project's skills |
| `get_skill` | one skill: description, category, headings, path, hash, attached projects |
| `route_skills` | route a query or `task` to a compact top-K of skills + matched SKILL.md sections (default `k=3`, max 5; deterministic keyword + category scoring, no model call). `project` boosts attached skills; `scope: "project"` searches only attached skills |
| `read_skill` | read a SKILL.md from the scan roots: whole body without frontmatter, or one `section` matched by heading; returns `stale: true` when the file hash differs from the skill map |
| `add_skill_to_project`, `remove_skill_from_project` | attach/detach a catalog skill (idempotent, tombstoned) |
| `capabilities` | always-on read-only self-check: version / schema / protocol, 11 tool families with read/write/destructive `access`, enabled/disabled state + reasons, description-override flags, and the `finished:false + waitSec` convention (registered only, not implemented) |
| `report_run_progress` | Stage 80 run self-report: state / doing / intent / next risks on a run (by runId or taskId) |
| `get_plan_ledger` | Stage 81 read-only plan ledger: conceptual checklist vs executed runs/evidence, divergence map, interventions |
| `list_review_comments`, `add_review_comment`, `resolve_review_comment` | Stage 81 anchored review comments; resolve requires a concrete delta link |
| `ask_human`, `list_consultations`, `get_consultation`, `answer_consultation` | Stage 82 structured consultation requests: ask with options/tradeoffs/evidence links, poll the answer, or answer via MCP |

### MCP tool governance

**Settings → MCP · AI agents → MCP tools** controls what external MCP clients see on this machine (stored locally in `app.store` key `mcp.toolPolicy`, not synced):

- 11 tool families (`tasks`, `projects`, `proposals`, `consultations`, `memos`, `skills`, `links`, `seats`, `runs`, `comments`, `blackboard`), with a family switch and a per-tool switch (single-tool override wins over the family toggle). `capabilities` is always enabled.
- Disabled tools disappear from `tools/list` and the dynamic `initialize.instructions`; calling one directly via `tools/call` returns a clear "disabled in Settings → MCP → MCP tools" error. Changes apply on the next request without restarting the MCP server.
- Per-tool description overrides (max 2000 chars; empty/reset restores the default) apply to `tools/list` and show `descriptionOverridden` in `capabilities`.
- Every tool carries standard MCP `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) derived from an explicit registry; `capabilities` is the compact catalog for agents (no tokens, paths or bodies).
- `/health` (`mcp.tools`) and `mcpStatus` expose only a summary `{ total, enabled, families }`. Long-running tools (`finished:false + waitSec`) are a registered convention only, not implemented yet. Project-level overrides and per-client config snippets are deferred; the generic **Copy config** stays.

Resources: `todo://library` (everything), `todo://board`, per project
`tiny-todo://projects/<key>/tasks` / `.../<task-id>`, and memos as
`tiny-todo://memos/<memo-id>` or
`tiny-todo://projects/<key>/tasks/<task-id>/memos/<memo-id>` (also served under
`todo://...`).

## Project links (`tiny-todo://`)

Each project has a stable `key` (slugged from its title, editable in the project
dialog). That key is the contract between a repository and its todo project:

```
tiny-todo://projects/tiny-todo/tasks
tiny-todo://projects/tiny-todo/tasks/<task-id>
```

- **Right-click a project** (or a to-do) → *Copy link* / *Copy project link*.
- **Opening a link** raises the window on that project (and selects the to-do
  when the link names one). Works from a terminal (`open tiny-todo://…`), a
  browser, a script, or an agent. Requires a built app — macOS registers the
  scheme from the bundle's `Info.plist`, so `tinyjs dev` cannot claim it.
- **New projects** get a link-key field; leave it empty to use the slug of the title.

In a code project, keep the two sides in sync with a small file — this repo is
the example:

```json
// tiny-todo.json
{ "projectKey": "tiny-todo", "title": "TinyTodo" }
```

```sh
npm run todo:init        # node scripts/todo-init.mjs
```

`todo-init` calls MCP `ensure_project`, which matches an existing project by key,
id or title, assigns the key if it was missing, and only creates one when nothing
matches — so it is safe to re-run at project init or in CI. It prints the
canonical `tiny-todo://` link to paste into `AGENTS.md` / the README.

Writes go through the same queue as the UI: merged item-by-item with the file on
disk (so a peer's edits are kept), written atomically, then pushed into the
window, which updates live. Dates are local `YYYY-MM-DD` keys; `when` also
accepts `today`, `tomorrow`, `someday`.

## Memos

Every to-do can carry any number of markdown **memos**. The detail pane lists
them under *Memos*; opening one replaces the list/detail layout with a split
editor (source on the left, live preview on the right) and a back button that
returns to the to-do. The top-right *Open to-do* button does the same, so the
jump works in both directions.

- **Markdown** — headings, lists, task lists (`- [ ]`), tables, code fences,
  quotes and links; raw HTML is disabled and links open in the system browser.
- **Toolbar + shortcuts** — bold, italic, strikethrough, headings, lists, task
  lists, code, quotes, links and dividers; ⌘B / ⌘I / ⌘K wrap the selection and
  ⌘E cycles Write / Split / Preview.
- **Autosave** — edits are debounced (400 ms) into the same library document as
  tasks, so memos sync through iCloud and merge per memo by `updatedAt`.
- **Links** — `tiny-todo://memos/<memo-id>` opens a memo directly (the editor's
  *Copy link* button copies it). Memos attached to a task also resolve through
  `tiny-todo://projects/<key>/tasks/<task-id>/memos/<memo-id>`.

Storage is additive: the library gains a `memos` array (`id`, `taskId`, `title`,
`body`, `pinned`, `order`, timestamps, `deletedAt`), so older files still load and
deleted memos leave tombstones for 60 days like tasks.

## Run it

```sh
npm install
tinyjs dev       # native window + Vite HMR
tinyjs build     # dist/Todo.app (ad-hoc signed)
```

`npm run dev` alone renders the same UI in a browser tab; storage falls back to
`localStorage` and native features are disabled.

## Debugging

- **Every dispatch, logged.** `redux-logger` sits in the middleware chain in dev:
  one collapsed group per action with prev state, the action, next state and a
  diff (`dispatching ui/setSearch → CHANGED: ui.searchQuery  → hello`), so you
  can follow a single edit without diffing the whole tree by hand. A build is
  quiet — opt in once with
  `localStorage.setItem('todo.reduxLogger', '1')` and reload.
- **The console.** `tinyjs dev` force-enables the WebKit/Chromium devtools;
  ⌥⌘I opens them in their own window (the tinyjs webview has no Redux DevTools
  extension, which is why the logger is in the app).
- **The store, from the console.** `__store.getState()` / `__store.dispatch(…)`
  in dev.
- **From the terminal.** In dev every action is also mirrored to the terminal
  running `tinyjs dev` as one `action ui/setView` line (`tiny.log`), so you can
  watch a loop without keeping the devtools window open. When the same action
  fires 20× inside a second, a `[store] … probable loop` warning is printed with
  the dispatch stack — that is the fastest way to find which effect is
  re-dispatching.

## iCloud sync (Stage 13: SQLite behind it)

SQLite is the app's source of truth, and the JSON export is the file that moves
between machines:

```
~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.db    ← reads/writes
~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.json  ← export + merge
```

- **Why** — one JSON file has no transaction and no row-level write, so two
devices (or two agents on one device) clobber each other. `tjs:sqlite` is
  embedded: no server, no port.
- **Schema** — one table per entity (`tasks`, `projects`, `memos`, `links`,
  `agents`, `agentRuns`, …), with the columns the UI and MCP filter on
  (`project_id`, `stage`, `status`, `completed_at`, `when_key`, `ord`) beside a
  `payload` column holding the whole entity as JSON. Adding a field is a type
  change, not a migration.
- **Save path** — page → `save` → one transaction of upserts (+ deletes for rows
  the normalized library no longer carries) → debounced atomic export of
  `todo.json`, still merged with what is on disk first. Local changes win per
  entity by `updatedAt`; deletions are tombstones kept for 60 days.
- **Remote path** — the watcher reads another device's export, merges it into
  SQLite, and pushes `sync:remote` to the page. Neither path ever trusts the
  other machine's `.db`: a failed `PRAGMA integrity_check` quarantines the file
  (`todo.db.unusable-<ts>`) and the next start re-imports from `todo.json`.
- **Journal** — `journal_mode=DELETE`, not WAL: iCloud syncs the one `.db` file
  and would leave `-wal`/`-shm` behind.
- **Where to look** — Settings → iCloud Sync shows `SQLite · <rows> rows ·
  <size>`; the backend exposes `db:info` for the same numbers.

If iCloud Drive is unavailable it falls back to the app's data directory and the
sidebar says **On this Mac**.

## Skills (Stage 5)

The dock's ✨ item (⌘8, or View → Skills) opens a browser over the
[SKILL-ROUTE](../SKILL-ROUTE) catalog:

- **Catalog** — `~/.pi/agent/skills`, `~/.agents/skills`, `~/.claude/skills`,
  the SKILL-ROUTE repo itself and more, classified by that repo's scanner
  (10 categories + 其他). The browser re-reads `data/skills.json` live, so a
  `node src/cli.mjs scan` there shows up on **Refresh**; without SKILL-ROUTE it
  falls back to the snapshot baked into the bundle.
- **Per skill** — stable id (`sk_<root>-<path>`, survives rescans), description,
  category, headings, file path, size, mtime, content hash, copy count and the
  rendered SKILL.md (YAML frontmatter stripped, links open in the browser).
- **Per project** — “Add to project” attaches the skill to any project; the rail
  filters by “In a project”, cards show the projects they belong to, and the
  attachment syncs through iCloud as a `SkillLink` (tombstoned on removal).
  Agents can do the same over MCP with `add_skill_to_project`. The project page
  lists the same attachments above its tasks — chips open the skill, × detaches,
  and “Add skill” searches the catalog in place.
- **Links** — `tiny-todo://skills/<skill-id>` opens the browser on that skill.

Refreshing the bundled snapshot after a scan:

```sh
npm run skills:sync     # node scripts/sync-skills.mjs [--from <SKILL-ROUTE dir>]
```

The skill catalog is *not* copied into the library — only the attachment is — so
`todo.json` stays small even with hundreds of skills on disk.

### Skill Map routing (agents)

`node src/cli.mjs scan` in SKILL-ROUTE also writes `data/skill-map.json`
(`version: 1`, `hashAlgorithm: "sha1-12"`): skill metadata, section
heading/line anchors and source hash (SHA-1 hex, first 12 chars).
Tiny-Todo reads it live for the MCP `route_skills` / `read_skill` tools — a
`js.map`-like layer that routes a task to a few candidate skills and
`SKILL.md` sections instead of putting the whole catalog in context. If the map
is missing, run `node src/cli.mjs scan` in SKILL-ROUTE first; existing
`list_skills` / `get_skill` keep working off `data/skills.json`.

## Links (Stage 6)

The dock's third item (⌘9, or View → Links) is a shelf of the dev pages you keep
coming back to:

- **Categories** — the starter set is TS/JS, React, Prompt Engineering, Agent and
  LLM (30 seeded links). Categories are ordinary library rows: add, rename or
  delete them from the rail; deleting one keeps its links and files them under
  “Uncategorized”.
- **Cards** — favicon (the host's letter when the fetch fails), name, host,
  category chip and an optional note. Pin one to float it to the top of its
  category. Search uses the header field, like everywhere else.
- **Open** — a click opens the page in **its own app window** (`tiny.win.open`,
  1120×820, re-clicking focuses that window); the ↗ button or a middle click
  hands it to the default browser instead.
- **Add / edit** — title, URL, category and note in one dialog; a bare
  `example.com/docs` is normalized to `https://…`, and an empty title is derived
  from the path. Everything lives in the library, so the shelf syncs through
  iCloud like tasks do (`LIBRARY_VERSION = 4`).
- **Agents** — `list_links`, `add_link`, `delete_link` and `fetch_link_content`
  over MCP. Every link carries an `accessMode`: `human-only` (agents are refused),
  `mcp-proxy` (default — the backend fetches the page and hands over clean
  markdown: headings, lists, code, links, capped at ~40k chars) or
  `api-endpoint` (the URL already returns JSON/text, passed through verbatim).
  `fetch_link_content` is what makes the shelf an agent's external memory: no
  raw HTML reaches the model, and the request/parsing happen in local code.
  `add_link` creates the category when the name is new.

## Layout

```
backend/main.ts          iCloud storage, menu bar, tray, badge
src/shared/              types, date helpers, normalization + merge (both sides)
src/store/               Redux Toolkit slices and memoized selectors
src/lib/sync.ts          load / debounce save / remote merge orchestration
src/lib/markdown.ts      markdown-it setup (task lists, safe links) for memos
src/shared/skills.ts     skill catalog types + normalization (page and backend)
src/lib/skillCatalog.ts  live catalog, bundled snapshot fallback, SKILL.md loading
src/data/skill-catalog.json  baked SKILL-ROUTE snapshot (npm run skills:sync)
scripts/sync-skills.mjs  regenerate that snapshot
backend/mcp.ts           MCP server: JSON-RPC, tools, streamable HTTP + SSE
src/components/          sidebar, header, task list, kanban board, dock, detail pane, memo editor, palette…
src/components/ui/       shadcn-style primitives on Radix
```

## Keyboard

| | |
| --- | --- |
| ⌘N | New to-do |
| ⌘⇧N | New project |
| ⌘K | Command palette |
| ⌘F | Search |
| ⌘1…⌘7 | Inbox, Today, Upcoming, Anytime, Someday, Logbook, Board |
| ⌘8 | Skill browser |
| ⌘9 | Link shelf |
| ⌘⇧R | Sync now |
| ⌘⇧D | Toggle details |
| ⌘, | Settings |
| ⌘B / ⌘I / ⌘K | Memo: bold / italic / link |
| ⌘E | Memo: cycle Write / Split / Preview |
| Esc | Close details / memo / palette |

## Notes

- The app is frameless; traffic lights are positioned over the sidebar.
- Closing the window hides it; use the tray icon or Dock to bring it back.
- State lives in `todo.json` — copy that file to back up everything.
