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
  | 'skills'
  | 'links'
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
  memoId?: string
}

export type ThemeMode = 'system' | 'light' | 'dark'

/**
 * Colour palettes (Stage 8). Each palette carries a light and a dark set of
 * tokens, so “system / light / dark” and the palette stay independent choices:
 * two palettes × two tones = two light themes and two dark themes.
 */
export type PaletteId = 'violet' | 'sand'

export const PALETTES: PaletteId[] = ['violet', 'sand']
export type LanguageMode = 'system' | Lang

/** Panels on a project's page, remembered *per project* (Stage 9). */
export type ProjectPanel = 'git'

export interface UiState {
  view: View
  selectedTaskId: string | null
  /** skill open in the Skill browser's detail column */
  selectedSkillId: string | null
  /** memo open in the markdown editor; null shows the list/detail layout */
  memoId: string | null
  searchQuery: string
  paletteOpen: boolean
  settingsOpen: boolean
  theme: ThemeMode
  palette: PaletteId
  isDark: boolean
  language: LanguageMode
  systemLanguage: Lang
  toast: Toast | null
  detailOpen: boolean
  /**
   * Per-project page state, keyed by project id. A project is a workspace, so
   * “the git tree was open” belongs to that project, not to the page: leaving
   * and coming back should show the same thing, and another project opens with
   * its own layout.
   */
  projectPanels: Record<string, Partial<Record<ProjectPanel, boolean>>>
}

const initialState: UiState = {
  view: { kind: 'today' },
  selectedTaskId: null,
  selectedSkillId: null,
  memoId: null,
  searchQuery: '',
  paletteOpen: false,
  settingsOpen: false,
  theme: 'system',
  palette: 'violet',
  isDark: false,
  language: 'system',
  systemLanguage: typeof navigator === 'undefined' ? 'en' : detectLang(navigator.language),
  toast: null,
  detailOpen: true,
  projectPanels: {},
}

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    setView(state, action: PayloadAction<View>) {
      state.view = action.payload
      state.searchQuery = ''
      state.selectedTaskId = null
      state.selectedSkillId = null
      state.memoId = null
    },
    selectSkill(state, action: PayloadAction<string | null>) {
      state.selectedSkillId = action.payload
      state.selectedTaskId = null
      state.memoId = null
    },
    openMemo(state, action: PayloadAction<string>) {
      state.memoId = action.payload
    },
    closeMemo(state) {
      state.memoId = null
    },
    selectTask(state, action: PayloadAction<string | null>) {
      state.selectedTaskId = action.payload
      // Picking a to-do always leaves the memo editor; `openMemo` is dispatched
      // after `selectTask` when a link wants both.
      state.memoId = null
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
    setProjectPanel(
      state,
      action: PayloadAction<{ projectId: string; panel: ProjectPanel; open: boolean }>,
    ) {
      const { projectId, panel, open } = action.payload
      const row = state.projectPanels[projectId] ?? {}
      row[panel] = open
      state.projectPanels[projectId] = row
    },
    setPalette(state, action: PayloadAction<PaletteId>) {
      state.palette = action.payload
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
        memoId: action.payload.memoId,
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
