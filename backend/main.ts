// tinyjs backend — full system access via txiki.js (the 'tjs' global).
//
// This is the entry point only: startup order and the native hooks live in
// backend/bootstrap.ts, the API handlers in backend/api/*, and each subsystem
// (storage, MCP, seats, ChatRoom, tray) in its own module beside this file.
export { api } from './api'
export {
  init,
  onBeforeQuit,
  onHotkey,
  onLocale,
  onMenu,
  onOpenUrl,
  onQuit,
  onSystem,
  onTray,
} from './bootstrap'
