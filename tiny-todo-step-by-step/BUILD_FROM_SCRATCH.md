# Tiny-Todo: Build from Scratch — Step-by-Step Guide

This guide walks you through building the complete Tiny-Todo app from zero, following the 43 implementation stages. Each stage builds on the previous one.

---

## Prerequisites

- **Node.js** ≥ 20 (for Vite, TypeScript, TinyJS CLI)
- **TinyJS CLI** — `npm i -g tinyjs` (or use `npx tinyjs`)
- **Tailscale** (for Stage 27 peer sync) — optional but recommended
- **Git** — for version control
- **SKILL-ROUTE** (for Stage 5) — clone to `~/Programming/SKILL-ROUTE`

```bash
# Verify installations
node --version      # ≥ 20
tinyjs --version    # TinyJS CLI
git --version
```

---

## Stage 1: Project Setup (TinyJS + React + Redux + Tailwind)

### 1.1 Initialize TinyJS Project

```bash
# Create project directory
mkdir tiny-todo && cd tiny-todo

# Initialize with TinyJS (React + TypeScript template)
tinyjs new --template react-ts

# This creates:
# - tinyjs.json (app manifest)
# - package.json with dependencies
# - src/ (React frontend)
# - backend/ (txiki.js backend)
# - vite.config.ts, tsconfig.json, etc.
```

### 1.2 Install Dependencies

```bash
# Core dependencies (already in template, verify)
npm install

# Additional dependencies needed for full app
npm install @reduxjs/toolkit react-redux redux-logger
npm install motion lucide-react clsx tailwind-merge class-variance-authority
npm install @radix-ui/react-dialog @radix-ui/react-dropdown-menu @radix-ui/react-popover @radix-ui/react-select @radix-ui/react-slot @radix-ui/react-context-menu
npm install markdown-it @codemirror/view @codemirror/state @codemirror/lang-markdown @codemirror/theme-one-dark
npm install -D oxlint vitest @types/markdown-it @types/redux-logger
```

### 1.3 Configure TinyJS Manifest (`tinyjs.json`)

```json
{
  "$schema": "https://tinyjs.app/schema/tinyjs.schema.json",
  "name": "todo",
  "title": "Todo",
  "size": "1180x760",
  "id": "com.todo.desktop",
  "version": "0.1.0",
  "backend": "backend/main.ts",
  "rememberWindows": true,
  "contextMenu": false,
  "chrome": {
    "frame": false,
    "windowControlsPos": { "x": 18, "y": 18 }
  },
  "frontend": {
    "build": "npm run build",
    "dist": "dist",
    "dev": "npm run dev",
    "devUrl": "http://127.0.0.1:5173"
  },
  "urlScheme": "tiny-todo"
}
```

### 1.4 Set Up TypeScript Configs

```bash
# tsconfig.json (root)
# tsconfig.app.json (frontend)
# tsconfig.node.json (backend)
# vite.config.ts with @vitejs/plugin-react and @tailwindcss/vite
```

### 1.5 Verify Dev Server Works

```bash
npm run dev
# Opens http://127.0.0.1:5173 in browser
# tinyjs dev  # Opens native window
```

---

## Stage 2: Kanban Board + Dock

### 2.1 Extend Task Type (`src/shared/types.ts`)

```typescript
export type KanbanStage = 'inbox' | 'todo' | 'doing' | 'done'
export const KANBAN_STAGES: KanbanStage[] = ['inbox', 'todo', 'doing', 'done']

export interface Task {
  // ... existing fields
  stage: KanbanStage  // NEW: kanban column
  // ... rest of fields
}
```

### 2.2 Add Stage Normalization (`src/shared/library.ts`)

```typescript
export function normalizeTask(task: any): Task {
  // Derive stage from status/project/when for old libraries
  let stage: KanbanStage = 'todo'
  if (task.status !== 'open') stage = 'done'
  else if (!task.projectId && !task.when) stage = 'inbox'
  return { ...task, stage }
}
```

### 2.3 Create Kanban Selectors (`src/store/selectors/views.ts`)

```typescript
export const selectKanbanColumns = createSelector(
  [selectTasks, selectFilter],
  (tasks, filter) => KANBAN_STAGES.map(stage => ({
    stage,
    tasks: tasks.filter(t => t.stage === stage && matchesFilter(t, filter))
  }))
)
```

### 2.4 Build KanbanBoard Component (`src/components/KanbanBoard.tsx`)

- 4 columns with native HTML5 drag & drop
- Motion animations (layout, enter/exit)
- "+" button per column for quick add
- Split "Doing" into Active + Review (Stage 38)

### 2.5 Build Dock Component (`src/components/Dock.tsx`)

```typescript
const items = [
  { id: 'board', icon: Columns3, view: 'kanban' },
  { id: 'blackboard', icon: Layers, view: 'blackboard', reserved: true },
  { id: 'rooms', icon: MessagesSquare, view: 'rooms', reserved: true },
  { id: 'skills', icon: Sparkles, view: 'skills', reserved: true },
  { id: 'links', icon: Link2, view: 'links', reserved: true },
  { id: 'folders', icon: Folder, reserved: true },  // Stage 3
  { id: 'books', icon: BookOpen, reserved: true },  // Stage 3
  { id: 'more', icon: LayoutGrid, reserved: true }, // Stage 3
]
```

### 2.6 Wire Up View System (`src/store/uiSlice.ts`)

```typescript
export type ViewKind = 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday' | 'logbook' | 'kanban' | 'skills' | 'links' | 'agents' | 'project' | 'area' | 'tag'
```

---

## Stage 3: MCP Server

### 3.1 Create MCP Server (`backend/mcp.ts`)

```typescript
// Streamable HTTP + SSE on 127.0.0.1:7317
// Bearer token auth (generated on first run, stored in app.store)
// Protocol versions: 2025-06-18, 2025-03-26, 2024-11-05
```

### 3.2 Implement 26 Tools Across 7 Categories

| Category | Tools |
|----------|-------|
| Tasks | `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task`, `move_task`, `delete_task`, `board` |
| Projects | `list_projects`, `create_project`, `delete_project`, `ensure_project` |
| Tags | `list_tags`, `delete_tag` |
| Memos | `list_memos`, `get_memo`, `create_memo`, `update_memo`, `delete_memo` |
| Skills | `list_skills`, `get_skill`, `add_skill_to_project`, `remove_skill_from_project` |
| Links | `list_links`, `add_link`, `delete_link`, `fetch_link_content` |
| Agents | `list_agents`, `get_agent`, `dispatch_agent`, `list_runs` |

### 3.3 Create McpStore (`backend/storage.ts`)

```typescript
// read = merge(page's lastKnown, disk export)
// write = enqueue → mergeLibraries → atomic write → push 'sync:remote'
```

### 3.4 Add Resources & Prompts

- `todo://library`, `todo://board`
- `tiny-todo://projects/{key}/tasks[/{id}]`
- `tiny-todo://memos/{id}`

---

## Stage 4: Memos (Markdown Editor)

### 4.1 Add Memo Entity (`src/shared/types.ts`)

```typescript
export interface Memo {
  id: Id
  taskId: Id | null
  title: string
  body: string        // markdown source
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
```

### 4.2 Build MemoEditor Component (`src/components/MemoEditor.tsx`)

- 3 modes: Edit / Split / Preview (⌘E cycles)
- Toolbar: bold, italic, strikethrough, headings, lists, code, quote, link, hr
- Auto-save (400ms debounce)
- `markdown-it` with task list plugin, `target=_blank` links
- Word/character count, copy link, delete with undo toast

### 4.3 Add MCP Memo Tools

Same pattern as Stage 3 tools.

---

## Stage 5: Skill Browser

### 5.1 Define Skill Types (`src/shared/skills.ts`)

```typescript
export interface SkillEntry {
  id: string          // sk_<root>-<relDir>
  name: string
  description: string
  category: string
  path: string
  size: number
  hash: string
  title: string       // from SKILL.md frontmatter
}
```

### 5.2 Backend Skills API (`backend/api/skills.ts`)

```typescript
// skills:load → reads SKILL-ROUTE/data/skills.json
// skills:doc → reads SKILL.md (400KB limit)
// skills:reveal → opens in Finder/Explorer
// skills:setRoot → changes SKILL-ROOTE path
```

### 5.3 Build SkillBrowser + SkillDetail (`src/components/SkillBrowser.tsx`, `SkillDetail.tsx`)

- Left: Categories with counts
- Middle: Card grid (stagger + layout animations)
- Right: Detail with SKILL.md preview/outline toggle
- "Add to Project" dropdown with chips

### 5.4 Add SkillLink Entity + MCP Tools

```typescript
export interface SkillLink {
  id: Id
  skillId: string
  projectId: Id
  note: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
```

### 5.5 Build ProjectSkills Component

Shows skill chips on project page, click to open skill, × to remove.

---

## Stage 6: Links Board

### 6.1 Add Link Entities (`src/shared/types.ts`)

```typescript
export type LinkAccessMode = 'human-only' | 'mcp-proxy' | 'api-endpoint'

export interface WebLink {
  id: Id
  categoryId: Id | null
  title: string
  url: string
  notes: string
  accessMode: LinkAccessMode
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface LinkCategory {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
```

### 6.2 Seed Default Links (`src/lib/linkDefaults.ts`)

5 categories + 30 dev links (TS/JS, React, Prompt Engineering, Agent, LLM)

### 6.3 Build LinkBoard + LinkDialog + LinkCard

- Sidebar: categories with counts
- Cards: favicon (DuckDuckGo), title, host, category badge, pinned star
- Click → in-app browser (`tiny.win.open`), ↗ → system browser
- Add/edit dialog with auto-HTTPS, title from path

### 6.4 Backend Link Content Fetch (`backend/linkContent.ts`)

```typescript
// fetch + htmlToText (removes script/style/nav/footer/aside)
// Converts to clean markdown
// 10s timeout, 512KB limit, 40k char output
```

### 6.5 MCP Link Tools + `fetch_link_content`

Respects `accessMode`: human-only rejects, mcp-proxy cleans, api-endpoint passes through.

---

## Stage 7: Git Tree Visualization

### 7.1 Add RepoRef to Project (`src/shared/types.ts`)

```typescript
export type RepoKind = 'local' | 'remote'
export interface RepoRef { kind: RepoKind; target: string }
export interface Project { ..., repo: RepoRef | null }
```

### 7.2 Backend Git API (`backend/git.ts`)

```typescript
// tjs.spawn('git', ['log', '--date-order', '--format=%H %P %D %s %ci'])
// Local: runs in project dir
// Remote: clone --bare --filter=blob:none to cache, then fetch
```

### 7.3 Layout Algorithm (`src/lib/gitGraph.ts`)

- Single-pass lane assignment (parent order from `git log`)
- Bézier curves for parent→child connections
- SVG rendering, zero dependencies

### 7.4 Build GitTree Component (`src/components/GitTree.tsx`)

- Connect/Change/Disconnect repo
- Refresh, collapse, refs badges, relative time
- Click commit → CommitDetail pane

---

## Stage 8: Themes (4 Palettes)

### 8.1 CSS Tokens (`src/index.css`)

```css
:root[data-palette='violet'] { --accent: oklch(...); --accent-fg: ...; }
:root[data-palette='sand']   { --accent: oklch(...); --accent-fg: ...; }
:root.dark[data-palette='violet'] { ... }
:root.dark[data-palette='sand']   { ... }
```

### 8.2 Redux State (`src/store/uiSlice.ts`)

```typescript
type PaletteId = 'violet' | 'sand'
type ThemeMode = 'system' | 'light' | 'dark'
```

### 8.3 Runtime Application (`src/App.tsx`)

```typescript
// document.documentElement.dataset.palette = palette
// media query + tiny.theme.on for system theme
// Persist with ready gates (avoid first-frame overwrite)
```

### 8.4 Settings Dialog Palette Selector

Two color cards with checkmarks, live preview.

---

## Stage 9: State Refactor (Project-Centric Selectors)

### 9.1 Rename Slice: `library` → `entities`

```typescript
// store/index.ts: slice name change
// librarySlice.ts → entitiesSlice.ts
// Actions: library/* → entities/*
```

### 9.2 Create Selector Modules (`src/store/selectors/`)

```
selectors/
├── index.ts          # unified exports
├── entities.ts       # flat entity lookups
├── workspace.ts      # project/area indexes + selectProjectWorkspace
├── views.ts          # view groups, kanban columns, counts
├── filters.ts        # FilterScope, selectFilteredTasks, selectFilterOptions
└── predicates.ts     # isOpen, isToday, isOverdue, isSomeday
```

### 9.3 Derived Indexes (Not in Store!)

```typescript
// selectWorkspaceIndex builds:
// tasksByProject, openByProject, projectsByArea, tasksByTag, memosByTask, skillsByProject
// Only rebuilds when source entities change
```

### 9.4 Project Workspace Selector

```typescript
selectProjectWorkspace(state, projectId) → {
  project, area, openTasks, doneTasks, memos, skills,
  counts: { open, done, today, overdue, someday }
}
```

### 9.5 Filter System (`src/shared/filters.ts`)

```typescript
type FilterScope = { kind: 'all' } | { kind: 'unassigned' } | { kind: 'project'; id: Id }
```

---

## Stage 10: Agent Academy

### 10.1 Agent Configuration Types (`src/shared/types.ts`)

```typescript
// Provider, Model, AgentProfile, McpServer, AgentRun
// Billing: 'free' | 'paid', Policy: 'any' | 'strict'
// Roles: worker, coding-reviewer, brainstorm-reviewer, fusion, orchestrator, discussant, summarizer
```

### 10.2 Build AgentAcademy Component (`src/components/AgentAcademy.tsx`)

Tabs: Providers / Models / Agents / MCP / Runs

### 10.3 Seed Default Config (`src/lib/agents.ts`)

```typescript
export function starterAgentConfig() → {
  providers: [...], models: [...], agents: [...], mcpServers: [...]
}
```

---

## Stage 11: Agent Dispatch

### 11.1 MCP `dispatch_agent` Tool

```typescript
// Validates: role+taskType allowed, billing policy, model bound, API key present
// Calls modelGateway → OpenAI-compatible endpoint
// Writes AgentRun (running → ok/error/canceled)
// Posts ChatMessage with action cards (complete_task, update_status, etc.)
```

### 11.2 Model Gateway (`backend/modelGateway.ts`)

```typescript
// Streams response, handles tool calls, tracks duration/tokens
```

---

## Stage 12: Project Tabs

### 12.1 ProjectTab Type + ProjectView Component

```typescript
type ProjectTab = 'home' | 'list' | 'board' | 'research' | 'chat' | 'git' | 'stages' | 'skills' | 'mcp' | 'snapshots' | 'code'
```

### 12.2 Per-Project Tab State (`ui.projectTabs`)

Remembers last tab per project.

---

## Stage 13: SQLite Cache

### 13.1 Database Schema (`backend/db.ts`)

```sql
-- One table per entity type (tasks, projects, memos, etc.)
-- Indices on projectId, updatedAt, deletedAt
-- writeLibrary = single transaction upsert all tables
-- readLibrary = select all → reconstruct Library
```

### 13.2 Storage Integration (`backend/storage.ts`)

```typescript
// writeToStore: try SQLite, on failure fall back to JSON only
// openDatabase: on corrupt DB, rename .unusable-<ts>, rebuild from JSON
```

---

## Stage 14: Commit Detail

### 14.1 CommitDetail Component

- Shows diff, file list, linked tasks
- Right-hand pane (shared with TaskDetail)

### 14.2 Task-Commit Linking

```typescript
// Task.commit = short sha (prefix match)
// Click commit in GitTree → selectCommit → shows CommitDetail
// Can link selected task to commit
```

---

## Stage 15: Research Panel

### 15.1 ResearchPanel Component

- Per-project research notes
- "Spin out follow-up task" button
- Creates task with `sourceTaskId` + `sourceMemoId`

---

## Stage 16: Chat Rooms (ChatRoom-4-Agent)

### 16.1 Blackboard Mirror Types

```typescript
// RoomBoard, RoomTopic, RoomPost, RoomAgentCard
// Read-only sync from ChatRoom service
```

### 16.2 ChatRoom Service (`backend/chatroomService.ts`)

```typescript
// Auto-start on launch, health check, lifecycle management
// A2A agent registration per room
```

---

## Stage 17-43: Remaining Stages

| Stage | Feature | Key Files |
|-------|---------|-----------|
| 17 | Snapshots | `SnapshotPanel`, diff view |
| 18 | Code View | `CodeView` component, file tree |
| 19 | Library Item Dialog | Unified create/edit for projects/skills/links |
| 20 | Blackboard Mirror | RoomBoard/Topic/Post read-only |
| 21 | Seat Runtime | pi, opencode, trae CLI detection |
| 22 | Project Scan | `.ProjectTask/project.json` auto-discovery |
| 23 | ChatRoom Service | Auto-start, health, lifecycle |
| 24 | Surrogate | External A2A agent wrapper |
| 25 | Dock Rooms Panel | Live roster in dock |
| 26 | Project Adoption | `scanAndAdopt`, `evaluateSuspend` |
| 27 | Peer Sync | Tailnet sync, `mutateLibrary` shared |
| 28 | Auto-Suspend | `suspendAfterDays`, 6hr interval |
| 29 | Starter Tags | Preset tags with i18n relabeling |
| 30 | Follow-up Tasks | `sourceTaskId`, `sourceMemoId` |
| 31 | Seat Probe | `probeSeats`, logging |
| 32 | Create Open Detail | `createOpenDetail` setting |
| 33 | Project Chat | `openProjectChat`, per-project chat |
| 34 | Agent Runs Panel | Runs tab in Academy |
| 35 | MCP Settings | Token reset, client config, activity |
| 36 | Project Links | `tiny-todo://projects/<key>` deep links |
| 37 | Todo Init Script | `npm run todo:init`, `ensure_project` |
| 38 | Review Flow | `reviewAt`, `splitDoing` |
| 39 | Autopilot | Doing drop → dispatch, queue |
| 40 | Command Palette | ⌘K fuzzy search |
| 41 | Executor Tracking | `seat:pi` / `agent:agent_x` in meta |
| 42 | Settings Polish | Appearance, MCP, Sync, Advanced tabs |
| 43 | Polish & Bug Fixes | Edge cases, performance, UX |

---

## Build & Run Commands

```bash
# Development
npm run dev          # Vite dev server (http://127.0.0.1:5173)
tinyjs dev           # Native window with hot reload

# Build
npm run build        # tsc -b && vite build --base=./
tinyjs build         # Creates dist/Todo.app (macOS) / .exe (Windows) / .AppImage (Linux)

# Lint & Test
npm run lint         # oxlint
npm run test         # vitest run

# Skills
npm run skills:sync  # Sync SKILL-ROUTE catalog to src/data/skill-catalog.json

# Todo Init
npm run todo:init    # Ensure project linked (idempotent)

# Smoke Tests
npm run smoke:backend
npm run smoke:blackboard
```

---

## Project Structure Overview

```
tiny-todo/
├── tinyjs.json              # TinyJS manifest
├── package.json
├── tsconfig.json / .app.json / .node.json
├── vite.config.ts
├── vitest.config.ts
├── tiny-todo.json           # Project key for MCP
├── ARCHITECTURE.md          # Architecture diagrams
├── BUILD_FROM_SCRATCH.md    # This file
├── Stage/                   # Stage implementation docs
├── src/
│   ├── main.tsx             # React entry
│   ├── App.tsx              # Root component
│   ├── index.css            # CSS tokens (OKLCH themes)
│   ├── components/          # 30+ components
│   ├── store/               # Redux store + slices + selectors
│   ├── shared/              # Types, library, utils, filters
│   ├── hooks/               # Custom React hooks
│   ├── lib/                 # Utilities, bridge, markdown
│   ├── i18n/                # Translations (en/zh)
│   └── data/                # skill-catalog.json
├── backend/
│   ├── main.ts              # Backend entry
│   ├── bootstrap.ts         # Startup orchestration
│   ├── tray.ts              # Menu bar / tray / dock badge
│   ├── storage.ts           # Library + SQLite + sync
│   ├── db.ts                # SQLite schema + ops
│   ├── mcp.ts               # MCP server
│   ├── git.ts               # Git log + graph
│   ├── peerSync.ts          # Tailnet sync
│   ├── chatroomService.ts   # ChatRoom-4-Agent
│   ├── agentDispatch.ts     # Agent dispatch logic
│   ├── modelGateway.ts      # OpenAI-compatible gateway
│   ├── skills.ts            # Skill catalog loading
│   ├── linkContent.ts       # Link fetching + cleaning
│   └── api/                 # Tiny API handlers
├── scripts/
│   ├── todo-init.mjs
│   ├── sync-skills.mjs
│   └── *.mjs (smoke tests)
└── dist/                    # Build output
```

---

## Key Architectural Decisions

1. **Flat Normalized Storage** — Entities + IDs, not nested. Project-centric *read model* via selectors.
2. **Single Source of Truth** — `todo.json` (portable), `todo.db` (cache only).
3. **Last-Write-Wins Merge** — Per-entity by `updatedAt`, 60-day tombstone TTL.
4. **Peer-to-Peer Sync** — Tailnet, no central server. MCP shares write queue.
5. **Atomic Writes** — Temp file + rename, write queue (sequential), debounced saves (450ms).
6. **Motion Animations** — Layout, enter/exit, stagger throughout.
7. **OKLCH Color System** — 4 palettes (violet/sand × light/dark), CSS variables.
8. **Extensibility** — MCP tools (26+), Skill links, Web links, Agent profiles.

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Vite cache stale after file rename | `pkill -f vite && npm run dev` |
| SQLite corrupt on launch | Auto-rebuilds from JSON (check console) |
| MCP 401 Unauthorized | Check token in Settings → MCP, or reset token |
| Peer sync not working | Verify Tailscale running, same tailnet, port accessible |
| Theme not persisting | Check `localStorage.todo.theme` / `tiny.store` |
| Skills not loading | Run `npm run skills:sync`, verify SKILL-ROUTE path |

---

## Next Steps After Build

1. **Run `npm run todo:init`** to link your project
2. **Open Settings → MCP** to get token for AI agents
3. **Add skills** from Dock ✨ to your project
4. **Try Kanban** — drag tasks between columns
5. **Create a memo** from task detail → Markdown editor
6. **Add links** in Dock 🔗 → categorize dev resources
7. **Connect a git repo** in project settings → view GitTree
8. **Configure an agent** in Agent Academy → dispatch from Doing column

---

*This guide covers all 43 stages. Each stage document in `Stage/` has detailed implementation notes, verification records, and known boundaries.*