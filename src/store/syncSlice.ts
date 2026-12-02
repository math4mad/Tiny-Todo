import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

export type SyncStatus = 'booting' | 'idle' | 'saving' | 'saved' | 'error'

export interface SyncState {
  status: SyncStatus
  mode: 'icloud' | 'local' | 'browser'
  path: string | null
  lastSavedAt: string | null
  error: string | null
  remoteUpdates: number
}

const initialState: SyncState = {
  status: 'booting',
  mode: 'browser',
  path: null,
  lastSavedAt: null,
  error: null,
  remoteUpdates: 0,
}

const syncSlice = createSlice({
  name: 'sync',
  initialState,
  reducers: {
    syncStarted(state) {
      if (state.status !== 'saving') state.status = 'saving'
      state.error = null
    },
    syncSucceeded(
      state,
      action: PayloadAction<{ mode: 'icloud' | 'local' | 'browser'; path: string | null; savedAt: string }>,
    ) {
      state.status = 'saved'
      state.mode = action.payload.mode
      state.path = action.payload.path
      state.lastSavedAt = action.payload.savedAt
      state.error = null
    },
    syncFailed(state, action: PayloadAction<string>) {
      state.status = 'error'
      state.error = action.payload
    },
    remoteApplied(
      state,
      action: PayloadAction<{ mode: 'icloud' | 'local' | 'browser'; path: string | null; initial?: boolean }>,
    ) {
      state.mode = action.payload.mode
      state.path = action.payload.path
      if (!action.payload.initial) state.remoteUpdates += 1
      if (state.status === 'booting') state.status = 'idle'
    },
    syncIdle(state) {
      if (state.status === 'booting') state.status = 'idle'
    },
  },
})

export const syncActions = syncSlice.actions
export const syncReducer = syncSlice.reducer
