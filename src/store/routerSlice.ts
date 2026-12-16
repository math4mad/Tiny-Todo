/**
 * Stage 60 — session router slice.
 *
 * Only the session's navigation history lives here: not SQLite, not
 * `todo.json`, not synced. The canonical route itself stays derived from the
 * UI state (`selectCurrentRoute`), so existing `ui/setView`, `selectTask`,
 * `selectProjectTab` … call sites keep working; App records every change here
 * and mirrors it into the window hash.
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { todoRouteKey, type TodoRoute } from '@/shared/uri'

export const ROUTER_HISTORY_LIMIT = 50

export interface RouterState {
  /** oldest → newest; `history[index]` is the current route */
  history: TodoRoute[]
  index: number
  /** bumped only by back/forward so App re-applies history[index] to the UI */
  applySeq: number
  /** true once App has consumed the initial hash (or decided there is none) */
  booted: boolean
}

const initialState: RouterState = {
  history: [],
  index: -1,
  applySeq: 0,
  booted: false,
}

const routerSlice = createSlice({
  name: 'router',
  initialState,
  reducers: {
    /** Record the route the UI is showing now (dedupes, truncates forward). */
    record(state, action: PayloadAction<TodoRoute>) {
      const next = action.payload
      const nextKey = todoRouteKey(next)
      const current = state.index >= 0 ? state.history[state.index] : undefined
      if (current && todoRouteKey(current) === nextKey) return
      const kept = state.history.slice(0, state.index + 1)
      kept.push(next)
      if (kept.length > ROUTER_HISTORY_LIMIT) {
        kept.splice(0, kept.length - ROUTER_HISTORY_LIMIT)
      }
      state.history = kept
      state.index = kept.length - 1
    },
    back(state) {
      if (state.index <= 0) return
      state.index -= 1
      state.applySeq += 1
    },
    forward(state) {
      if (state.index >= state.history.length - 1) return
      state.index += 1
      state.applySeq += 1
    },
    markBooted(state) {
      state.booted = true
    },
  },
})

export const routerActions = routerSlice.actions
export const routerReducer = routerSlice.reducer
