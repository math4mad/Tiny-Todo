# Todo

A small, fast desktop to-do app — built with TinyJS (native webview + txiki.js
backend), React, Redux Toolkit, TypeScript, Tailwind CSS and shadcn-style
primitives. It lives in the menu bar, syncs through iCloud Drive, and animates
every state change with Motion.

## Features

- **Things-style lists** — Inbox, Today, Upcoming, Anytime, Someday, Logbook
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
src/components/          sidebar, header, task list, detail pane, palette…
src/components/ui/       shadcn-style primitives on Radix
```

## Keyboard

| | |
|---|---|
| ⌘N | New to-do |
| ⌘⇧N | New project |
| ⌘K | Command palette |
| ⌘F | Search |
| ⌘1…⌘6 | Inbox, Today, Upcoming, Anytime, Someday, Logbook |
| ⌘⇧R | Sync now |
| ⌘⇧D | Toggle details |
| ⌘, | Settings |
| Esc | Close details / palette |

## Notes

- The app is frameless; traffic lights are positioned over the sidebar.
- Closing the window hides it; use the tray icon or Dock to bring it back.
- State lives in `todo.json` — copy that file to back up everything.
