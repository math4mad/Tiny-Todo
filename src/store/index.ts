import { configureStore } from '@reduxjs/toolkit'
import { createLogger } from 'redux-logger'
import { libraryReducer } from './librarySlice'
import { syncReducer } from './syncSlice'
import { uiReducer } from './uiSlice'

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

export const store = configureStore({
  reducer: {
    library: libraryReducer,
    ui: uiReducer,
    sync: syncReducer,
  },
  middleware: (getDefaultMiddleware) => {
    const chain = getDefaultMiddleware()
    if (!loggingEnabled()) return chain
    return chain.concat(
      createLogger({
        collapsed: true,
        duration: true,
        timestamp: true,
        // The library carries the whole task tree; a diff is what makes an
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
    )
  },
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

// Poking at state from the devtools console: `__store.getState()`, or
// `__store.dispatch({ type: 'ui/setView', payload: { kind: 'kanban' } })`.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __store?: typeof store }).__store = store
}
