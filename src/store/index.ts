import { configureStore, type Middleware } from '@reduxjs/toolkit'
import { createLogger } from 'redux-logger'
import { entitiesReducer } from './librarySlice'
import { routerReducer } from './routerSlice'
import { syncReducer } from './syncSlice'
import { uiReducer } from './uiSlice'
import { projectView } from './projectView'

/**
 * State logging.
 *
 * The tinyjs webview has no Redux DevTools extension, so in development every
 * dispatched action is printed with its prev state, action, next state and a
 * diff (`redux-logger`) — one line group per dispatch, in the app's own
 * devtools (⌥⌘I in `tinyjs dev`). Vite dev turns it on by default; a build
 * keeps it off unless you opt in once from the devtools console:
 *
 *   localStorage.setItem('todo.reduxLogger', '1')   // then reload
 */
function loggingEnabled(): boolean {
  if (import.meta.env.DEV) return true
  try {
    return localStorage.getItem('todo.reduxLogger') === '1'
  } catch {
    return false
  }
}

/**
 * Mirror the action type into the terminal running `tinyjs dev` (`tiny.log`),
 * and shout when one action type starts repeating — the library, sync and UI
 * slices all react to each other, so "which action is looping, and from where?"
 * is the question this answers. Dev only.
 */
const HOT_LOOP_COUNT = 20
const HOT_LOOP_SPAN = 1000
const actionWindows = new Map<string, { count: number; since: number; warned: boolean }>()

function noteHotLoop(type: string): void {
  const now = Date.now()
  const entry = actionWindows.get(type)
  if (!entry || now - entry.since > HOT_LOOP_SPAN) {
    actionWindows.set(type, { count: 1, since: now, warned: false })
    return
  }
  entry.count += 1
  if (entry.count !== HOT_LOOP_COUNT || entry.warned) return
  entry.warned = true
  const frames = (new Error('dispatch loop').stack ?? '').split('\n').slice(2, 6).join('\n')
  const message = `[store] ${type} dispatched ${HOT_LOOP_COUNT}× in ${HOT_LOOP_SPAN}ms — probable loop\n${frames}`
  console.warn(message)
  try {
    ;(window as unknown as { tiny?: { log?: (m: string) => void } }).tiny?.log?.(message)
  } catch {
    // ignore
  }
}

const terminalLog: Middleware = () => (next) => (action) => {
  const result = next(action)
  const type = (action as { type?: string }).type ?? '?'
  noteHotLoop(type)
  try {
    const tiny = (window as unknown as { tiny?: { log?: (message: string) => void } }).tiny
    tiny?.log?.(`action ${type}`)
  } catch {
    // logging must never break the app
  }
  return result
}

export const store = configureStore({
  reducer: {
    entities: entitiesReducer,
    ui: uiReducer,
    sync: syncReducer,
    router: routerReducer,
  },
  middleware: (getDefaultMiddleware) => {
    // The project-view snapshot rides alongside the logger: it is what makes the
    // flat entity tree readable in the console (`__projectView`).
    const chain = getDefaultMiddleware().concat(import.meta.env.DEV ? [projectView] : [])
    if (!loggingEnabled()) return chain
    return chain.concat([
      terminalLog,
      createLogger({
        collapsed: true,
        duration: true,
        timestamp: true,
        // `entities` carries the whole task tree; a diff is what makes an
        // action readable — one changed field instead of 60 tasks.
        diff: true,
        colors: {
          title: () => 'inherit',
          prevState: () => '#9e9e9e',
          action: () => '#6d5efc',
          nextState: () => '#30b0c7',
          error: () => '#ff453a',
        },
      }),
    ])
  },
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

// Poking at state from the devtools console: `__store.getState()`, or
// `__store.dispatch({ type: 'ui/setView', payload: { kind: 'kanban' } })`.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __store?: typeof store }).__store = store
}
