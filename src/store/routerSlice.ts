/**
 * Stage 60 / Stage 62 — session router slice.
 *
 * Only the session's navigation history lives here: not SQLite, not
 * `todo.json`, not synced. The canonical route itself stays derived from the
 * UI state (`selectCurrentRoute`), so existing `ui/setView`, `selectTask`,
 * `selectProjectTab` … call sites keep working.
 *
 * Stage 62 adds explicit history semantics for overlays / guards:
 *   push / replace / redirect / pop
 * `record` remains the fallback used when ordinary UI actions change the
 * derived route (sidebar click, tab click, etc.).
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { todoRouteKey, type TodoRoute } from '@/shared/uri'

export const ROUTER_HISTORY_LIMIT = 50

export type RouterNavKind =
  | 'none'
  | 'push'
  | 'replace'
  | 'redirect'
  | 'pop'
  | 'back'
  | 'forward'
  | 'sync'

export interface RouterState {
  /** oldest → newest; `history[index]` is the current route */
  history: TodoRoute[]
  index: number
  /** bumped by back / forward / pop / redirect / sync so App re-applies history[index] */
  applySeq: number
  /** true once App has consumed the initial hash (or decided there is none) */
  booted: boolean
  /** Stage 63 — how the cursor last moved, so App can mirror it into browser history */
  lastNav: RouterNavKind
}

const initialState: RouterState = {
  history: [],
  index: -1,
  applySeq: 0,
  booted: false,
  lastNav: 'none',
}

function pushRoute(state: RouterState, next: TodoRoute): boolean {
  const nextKey = todoRouteKey(next)
  const current = state.index >= 0 ? state.history[state.index] : undefined
  if (current && todoRouteKey(current) === nextKey) return false
  const kept = state.history.slice(0, state.index + 1)
  kept.push(next)
  if (kept.length > ROUTER_HISTORY_LIMIT) {
    kept.splice(0, kept.length - ROUTER_HISTORY_LIMIT)
  }
  state.history = kept
  state.index = kept.length - 1
  return true
}

function replaceRoute(state: RouterState, next: TodoRoute): boolean {
  if (state.index < 0) {
    state.history = [next]
    state.index = 0
    return true
  }
  if (todoRouteKey(state.history[state.index]) === todoRouteKey(next)) return false
  state.history[state.index] = next
  return true
}

const routerSlice = createSlice({
  name: 'router',
  initialState,
  reducers: {
    /** Legacy/fallback: record the route the UI is showing now. */
    record(state, action: PayloadAction<TodoRoute>) {
      if (pushRoute(state, action.payload)) state.lastNav = 'push'
    },
    /** Explicit navigation push (UI is updated by the caller in the same tick). */
    push(state, action: PayloadAction<TodoRoute>) {
      if (pushRoute(state, action.payload)) state.lastNav = 'push'
    },
    /** Explicit in-place replacement without moving the cursor. */
    replace(state, action: PayloadAction<TodoRoute>) {
      if (replaceRoute(state, action.payload)) state.lastNav = 'replace'
    },
    /**
     * Replace the current history entry with a safe route and apply it to the
     * UI. If the previous entry already is the same route (e.g. a deleted
     * detail whose parent was the entry before it), drop the stale entry so
     * Back does not land on a no-op duplicate.
     */
    redirect(state, action: PayloadAction<TodoRoute>) {
      const next = action.payload
      const nextKey = todoRouteKey(next)
      if (state.index < 0) {
        state.history = [next]
        state.index = 0
      } else {
        // A redirect discards the forward branch: those entries were reached
        // after the stale route and would lead back to invalid history.
        if (state.index + 1 < state.history.length) {
          state.history.splice(state.index + 1)
        }
        const currentKey = todoRouteKey(state.history[state.index])
        if (currentKey !== nextKey) {
          if (state.index > 0 && todoRouteKey(state.history[state.index - 1]) === nextKey) {
            state.history.splice(state.index, 1)
            state.index -= 1
          } else {
            state.history[state.index] = next
          }
        }
      }
      state.applySeq += 1
      state.lastNav = 'redirect'
    },
    /** Close an overlay: pop if there is history, else apply the fallback route. */
    pop(state, action: PayloadAction<TodoRoute | undefined>) {
      if (state.index > 0) {
        state.index -= 1
        state.applySeq += 1
        state.lastNav = 'pop'
        return
      }
      const fallback = action.payload
      if (!fallback) return
      if (state.index < 0) {
        state.history = [fallback]
        state.index = 0
      } else {
        state.history[state.index] = fallback
        // If the next forward entry is the same route, drop it so Forward
        // does not land on a no-op duplicate.
        if (
          state.index + 1 < state.history.length &&
          todoRouteKey(state.history[state.index + 1]) === todoRouteKey(fallback)
        ) {
          state.history.splice(state.index + 1, 1)
        }
      }
      state.applySeq += 1
      state.lastNav = 'pop'
    },
    back(state) {
      if (state.index <= 0) return
      state.index -= 1
      state.applySeq += 1
      state.lastNav = 'back'
    },
    forward(state) {
      if (state.index >= state.history.length - 1) return
      state.index += 1
      state.applySeq += 1
      state.lastNav = 'forward'
    },
    /** Browser Back/Forward landed on an existing entry: move the cursor to it. */
    sync(state, action: PayloadAction<number>) {
      const index = action.payload
      if (!Number.isInteger(index) || index < 0 || index >= state.history.length) return
      if (index === state.index) return
      state.index = index
      state.applySeq += 1
      state.lastNav = 'sync'
    },
    markBooted(state) {
      state.booted = true
    },
  },
})

export const routerActions = routerSlice.actions
export const routerReducer = routerSlice.reducer
