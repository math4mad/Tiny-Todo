import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { detectLang, type Lang } from '@/i18n/translations'

export type ViewKind =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'anytime'
  | 'someday'
  | 'logbook'
  | 'kanban'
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
export type LanguageMode = 'system' | Lang

export interface UiState {
  view: View
  selectedTaskId: string | null
  searchQuery: string
  paletteOpen: boolean
  settingsOpen: boolean
  theme: ThemeMode
  isDark: boolean
  language: LanguageMode
  systemLanguage: Lang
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
  language: 'system',
  systemLanguage: typeof navigator === 'undefined' ? 'en' : detectLang(navigator.language),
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
    setLanguage(state, action: PayloadAction<LanguageMode>) {
      state.language = action.payload
    },
    setSystemLanguage(state, action: PayloadAction<Lang>) {
      state.systemLanguage = action.payload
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
