# Todo

A small, fast desktop to-do app — built with TinyJS (native webview + txiki.js
backend), React, Redux Toolkit, TypeScript, Tailwind CSS and shadcn-style
primitives. It lives in the menu bar, syncs through iCloud Drive, and animates
every state change with Motion.

## Features

- **Things-style lists** — Inbox, Today, Upcoming, Anytime, Someday, Logbook
- **Kanban board** — Inbox / To do / Doing / Done columns, drag and drop cards,
  per-column quick add, springs and layout animation; the list and the board are
  two views of the same tasks (`stage` is stored with the task and synced)
- **Dock** — a floating dock for the integrated mini-OS: the board is live, the
  link / folder / book shortcuts are reserved for stage 3
- **Areas, projects and tags** with colours, counts and per-project views
- **Rich to-dos** — notes, deadlines, scheduled days, priorities, repeat rules,
  checklists and tag chips
- **Quick add with a tiny grammar** — `Book flights tomorrow #Travel @errand !!`
  (`#project`, `@tag`, `today` / `tomorrow` / `someday`, `!`–`!!!`)
- **Command palette** — ⌘K to jump to any list, project, tag or to-do
- **Menu bar + tray** — today count in the menu bar, tray menu for quick actions,
  Dock badge, native menu bar with keyboard shortcuts
- **iCloud sync** — one JSON document in iCloud Drive, merged per item with
  last-write-wins, live file watching for changes made on other Macs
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

## Run it

```sh
npm install
tinyjs dev       # native window + Vite HMR
tinyjs build     # dist/Todo.app (ad-hoc signed)
```

`npm run dev` alone renders the same UI in a browser tab; storage falls back to
`localStorage` and native features are disabled.

## iCloud sync

The backend writes to:

```
~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.json
```

If iCloud Drive is unavailable it falls back to the app's data directory and the
sidebar says **On this Mac**. Saves are debounced, written atomically
(temp file + rename), and always merged with what is on disk first, so a save
from one Mac cannot drop tasks added by another. Local changes win per entity by
`updatedAt`; deletions are tombstones kept for 60 days.

A directory watcher pushes `sync:remote` into the page whenever iCloud (or
another device) changes the file; the page merges the incoming library and
writes back anything newer it had locally.

## Layout

```
backend/main.ts          iCloud storage, menu bar, tray, badge
src/shared/              types, date helpers, normalization + merge (both sides)
src/store/               Redux Toolkit slices and memoized selectors
src/lib/sync.ts          load / debounce save / remote merge orchestration
src/components/          sidebar, header, task list, kanban board, dock, detail pane, palette…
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
| ⌘⇧R | Sync now |
| ⌘⇧D | Toggle details |
| ⌘, | Settings |
| Esc | Close details / palette |

## Notes

- The app is frameless; traffic lights are positioned over the sidebar.
- Closing the window hides it; use the tray icon or Dock to bring it back.
- State lives in `todo.json` — copy that file to back up everything.
