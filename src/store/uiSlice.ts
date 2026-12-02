import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

export type ViewKind =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'anytime'
  | 'someday'
  | 'logbook'
  | 'project'
  | 'area'
  | 'tag'

export interface View {
  kind: ViewKind
  id?: string
}

export interface Toast {
  id: string
  message: string
  taskId?: string
}

export type ThemeMode = 'system' | 'light' | 'dark'

export interface UiState {
  view: View
  selectedTaskId: string | null
  searchQuery: string
  paletteOpen: boolean
  settingsOpen: boolean
  theme: ThemeMode
  isDark: boolean
  toast: Toast | null
  detailOpen: boolean
}

const initialState: UiState = {
  view: { kind: 'today' },
  selectedTaskId: null,
  searchQuery: '',
  paletteOpen: false,
  settingsOpen: false,
  theme: 'system',
  isDark: false,
  toast: null,
  detailOpen: true,
}

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    setView(state, action: PayloadAction<View>) {
      state.view = action.payload
      state.searchQuery = ''
      state.selectedTaskId = null
    },
    selectTask(state, action: PayloadAction<string | null>) {
      state.selectedTaskId = action.payload
    },
    setSearch(state, action: PayloadAction<string>) {
      state.searchQuery = action.payload
    },
    setPaletteOpen(state, action: PayloadAction<boolean>) {
      state.paletteOpen = action.payload
    },
    setSettingsOpen(state, action: PayloadAction<boolean>) {
      state.settingsOpen = action.payload
    },
    setTheme(state, action: PayloadAction<ThemeMode>) {
      state.theme = action.payload
    },
    setDark(state, action: PayloadAction<boolean>) {
      state.isDark = action.payload
    },
    showToast(state, action: PayloadAction<Omit<Toast, 'id'> & { id?: string }>) {
      state.toast = {
        id: action.payload.id ?? `${Date.now()}`,
        message: action.payload.message,
        taskId: action.payload.taskId,
      }
    },
    dismissToast(state) {
      state.toast = null
    },
    setDetailOpen(state, action: PayloadAction<boolean>) {
      state.detailOpen = action.payload
    },
  },
})

export const uiActions = uiSlice.actions
export const uiReducer = uiSlice.reducer
