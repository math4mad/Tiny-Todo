import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { detectLang, type Lang } from '@/i18n/translations'
import { ALL_TASKS, type FilterScope, type TaskFilter } from '@/shared/filters'
import {
  DEFAULT_NOTIFICATION_PREFS,
  normalizeNotificationPrefs,
  type NotificationKind,
  type NotificationPrefs,
} from '@/shared/notifications'
import { normalizeChatModelOverride } from '@/shared/chatModel'
import { normalizeModelPrefs } from '@/shared/modelPrefs'
import { TODO_PROJECT_TABS, type TodoProjectTab, type TodoRouteParams } from '@/shared/uri'
import type { ChatContextRef, ChatModelOverride } from '@/shared/types'
import type { AssistantAction, AssistantHistoryTurn } from '@/shared/assistant'
import type { AssistantSuggestion } from '@/shared/proactive'
import { normalizeChatContextRefs } from '@/shared/chatContext'

export type ViewKind =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'anytime'
  | 'someday'
  | 'logbook'
  | 'kanban'
  | 'blackboard'
  | 'rooms'
  | 'skills'
  | 'links'
  | 'agents'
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

/** P0 — a one-shot draft + context references handed to a chat thread. */
export interface ChatPrelude {
  key: string
  text: string
  contextRefs?: ChatContextRef[]
}

export type ThemeMode = 'system' | 'light' | 'dark'

/**
 * Colour palettes (Stage 8). Each palette carries a light and a dark set of
 * tokens, so “system / light / dark” and the palette stay independent choices:
 * two palettes × two tones = two light themes and two dark themes.
 */
export type PaletteId = 'violet' | 'sand' | 'ocean' | 'ember'

export const PALETTES: PaletteId[] = ['violet', 'sand', 'ocean', 'ember']

/** Stage 61 — interface motion preference and accent-tint strength. */
export type MotionMode = 'full' | 'reduced'
export const MOTION_MODES: MotionMode[] = ['full', 'reduced']
export type AccentIntensity = 'soft' | 'standard' | 'strong'
export const ACCENT_INTENSITIES: AccentIntensity[] = ['soft', 'standard', 'strong']
export type LanguageMode = 'system' | Lang

/** Panels on a project's page, remembered *per project* (Stage 9). */
export type ProjectPanel = 'git'

/**
 * Feature pages of a project (Stage 12): the task list, its board, and the git
 * history that used to sit inline above the list. The bar is data-driven, so a
 * new page is one row here plus one branch in `ProjectView` — the layout does
 * not need to change.
 */
/** Shared with `src/shared/uri.ts` so route parsing and the UI agree on tabs. */
export type ProjectTab = TodoProjectTab
export const PROJECT_TABS: ProjectTab[] = [...TODO_PROJECT_TABS]

/** Agent Academy sections: configuration first, then what agents may call. */
export type AgentTab = 'providers' | 'models' | 'agents' | 'mcp' | 'runs'
export const AGENT_TABS: AgentTab[] = ['providers', 'models', 'agents', 'mcp', 'runs']

export interface AssistantRuntimeState {
  status: 'idle' | 'thinking' | 'ok' | 'error'
  reply: string
  actions: AssistantAction[]
  needsConfirm: boolean
  rejected: string[]
  error: string
  applied: boolean
  canUndo: boolean
  /** short status while tools run / streaming */
  activity: string
}

export const EMPTY_ASSISTANT_STATE: AssistantRuntimeState = {
  status: 'idle',
  reply: '',
  actions: [],
  needsConfirm: false,
  rejected: [],
  error: '',
  applied: false,
  canUndo: false,
  activity: '',
}

export interface UiState {
  view: View
  selectedTaskId: string | null
  /**
   * Commit open in the right-hand pane (Stage 14). It is a pair, not a hash:
   * the same sha can exist in two projects, and the pane needs to know which
   * history — and which project's to-dos — it is showing.
   */
  selectedCommit: { projectId: string; hash: string } | null
  /** skill open in the Skill browser's detail column */
  selectedSkillId: string | null
  /** memo open in the markdown editor; null shows the list/detail layout */
  memoId: string | null
  /** Stage 60 — proposal deep link: scroll to this card in the Proposals tab */
  focusedProposalId: string | null
  /** which Agent Academy section is open (Stage 10) */
  agentsTab: AgentTab
  searchQuery: string
  paletteOpen: boolean
  settingsOpen: boolean
  /** P1-7 — 命令面板可直接跳到某个设置分区；null = 用默认分区 */
  settingsSection: string | null
  /** P1-7 — 命令面板选中的房间，聊天室据此打开对应会话 */
  roomId: string | null
  theme: ThemeMode
  palette: PaletteId
  motion: MotionMode
  accentIntensity: AccentIntensity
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
  /** which project page (list / board / git …) each project was left on */
  projectTabs: Record<string, ProjectTab>
  /**
   * Stage 32 — a one-shot draft for a chat thread. A to-do card can hand its URI
   * to the project chat this way; the composer takes it, the field is cleared.
   * P0 — it can also carry structured context chips to attach.
   */
  chatPrelude: ChatPrelude | null
  /**
   * P1-3 — 每个聊天线程自己的模型 / effort 覆盖（键见 `chatThreadKey`）。
   * 键不存在 = 跟随默认；删除键就是「恢复默认」。
   */
  chatModelOverrides: Record<string, ChatModelOverride>
  /**
   * T3Code P0-2 — starred and hidden model ids for the model picker. Machine
   * taste, stored in the app store next to the theme (never synced).
   */
  favoriteModelIds: string[]
  hiddenModelIds: string[]
  /**
   * Stage 32 — creating a to-do either drops it in place or opens its detail
   * pane straight away, so the title/notes/checklist can be filled in. Persisted
   * in the app store (`task.createOpenDetail`), default on.
   */
  createOpenDetail: boolean
  /** Stage 32 — the to-do whose title should be selected once (freshly created) */
  selectTitleFor: string | null
  /**
   * Cross-project pages narrow to one project with this. Scoped views (project,
   * area, tag) already carry their scope in `view`, so opening one clears it —
   * a filter that silently does nothing is worse than no filter.
   */
  filter: TaskFilter
  /**
   * P1-6 — 桌面通知偏好：三类通知各自开关、免打扰时段、隐藏详情。
   * 机器级偏好（锁屏属于这台机器），所以不进共享 Library。
   */
  notifications: NotificationPrefs
  /**
   * Stage 39 — autopilot scheduling (runtime only, never persisted). A card
   * dropped into Doing while its project is already running is queued;
   * `autopilotRunning` (project → running task) feeds the stop button and
   * `autopilotQueue` (project → queued task ids, FIFO) feeds the queued badge.
   */
  autopilotRunning: Record<string, string>
  autopilotQueue: Record<string, string[]>
  /**
   * Stage 44 — what the running card is doing, mirrored per project so a board
   * card can show `pi · 2:41 · edit src/math.mjs` instead of a bare spinner.
   */
  autopilotLive: Record<string, AutopilotLive>
  /** Stage 44 — the last error per task, so a failed card keeps saying why. */
  autopilotFailures: Record<string, string>
  /**
   * Stage 44 — the autopilot binding per project, copied from the lib's map so
   * React re-renders when it changes. Before this the header and the card menu
   * read the module map once and stayed stale until the page reloaded.
   */
  autopilotConfigs: Record<string, AutopilotBinding>
  /**
   * Stage 46 — the card currently being dragged. The dock reads it to light up
   * and accept a drop, so "give this to the agent" is one gesture.
   */
  draggingTaskId: string | null
  /**
   * Stage 46 — what just finished, for the dock's speech bubble: the toast is
   * gone in a few seconds and does not say which card it was about.
   */
  autopilotBubble: { taskId: string; title: string; ok: boolean; at: number } | null
  /** Stage 46 — the dock's one-line "hand this to the agent" input (⌘J). */
  autopilotInputOpen: boolean
  /**
   * Stage 47 — the last one-shot answer the dock asked for (summary / plan).
   * Runtime only: the answer is for reading, not for keeping.
   */
  quickCommand: { id: 'overdue' | 'tomorrow'; status: 'running' | 'ok' | 'error'; text: string; error: string } | null
  /** P0 — the global assistant's last answer, pending action cards and undo flag. */
  assistant: AssistantRuntimeState
  /** P1 — bounded local conversation turns (device-local, not in the library). */
  assistantHistory: AssistantHistoryTurn[]
  /** P2-3 — opt-in proactive suggestion shown above the dock (runtime only). */
  assistantSuggestion: AssistantSuggestion | null
}

/** Which executor starts when a card lands in Doing (`seat:pi` / `agent:<id>`). */
export interface AutopilotBinding {
  executor: string
  prompt: string
}

/**
 * Stage 44 — what a running autopilot card reports. Deliberately *not* the
 * model's text or the tool it called: a card is a "someone is on it" signal, the
 * transcript belongs in the task chat. Who + how long is enough.
 */
export interface AutopilotLive {
  taskId: string
  /** display label of the executor (`pi`, an agent's name) */
  executor: string
  /** epoch ms the run started; the card and the dock tick their own clock */
  startedAt: number
}

/** Views that list tasks across projects, i.e. where the filter applies. */
export const FILTERABLE_VIEWS: ViewKind[] = [
  'inbox',
  'today',
  'upcoming',
  'anytime',
  'someday',
  'logbook',
  'kanban',
]

export function viewIsFilterable(kind: ViewKind): boolean {
  return FILTERABLE_VIEWS.includes(kind)
}

const initialState: UiState = {
  view: { kind: 'today' },
  selectedTaskId: null,
  selectedCommit: null,
  selectedSkillId: null,
  memoId: null,
  focusedProposalId: null,
  agentsTab: 'providers',
  searchQuery: '',
  paletteOpen: false,
  settingsOpen: false,
  settingsSection: null,
  roomId: null,
  theme: 'system',
  palette: 'violet',
  motion: 'full',
  accentIntensity: 'standard',
  isDark: false,
  language: 'system',
  systemLanguage: typeof navigator === 'undefined' ? 'en' : detectLang(navigator.language),
  toast: null,
  detailOpen: true,
  projectPanels: {},
  projectTabs: {},
  chatPrelude: null,
  chatModelOverrides: {},
  favoriteModelIds: [],
  hiddenModelIds: [],
  createOpenDetail: true,
  selectTitleFor: null,
  filter: ALL_TASKS,
  notifications: DEFAULT_NOTIFICATION_PREFS,
  autopilotRunning: {},
  autopilotQueue: {},
  autopilotLive: {},
  autopilotFailures: {},
  autopilotConfigs: {},
  draggingTaskId: null,
  autopilotBubble: null,
  autopilotInputOpen: false,
  quickCommand: null,
  assistant: EMPTY_ASSISTANT_STATE,
  assistantHistory: [],
  assistantSuggestion: null,
}

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    /** The MCP dock item opens the same view, on its own tab. */
    setAgentsTab(state, action: PayloadAction<AgentTab>) {
      state.agentsTab = action.payload
    },
    setView(state, action: PayloadAction<View>) {
      state.view = action.payload
      state.searchQuery = ''
      state.selectedTaskId = null
      state.selectedSkillId = null
      state.selectedCommit = null
      state.memoId = null
      state.focusedProposalId = null
      // Leaving the page must also dismiss the to-do detail: it used to stay
      // open (detailOpen) after switching sidebar sections.
      state.detailOpen = false
      // A scoped view is its own filter.
      if (!viewIsFilterable(action.payload.kind)) state.filter = ALL_TASKS
    },
    /** The cross-project pages all narrow through this one action. */
    setFilterScope(state, action: PayloadAction<FilterScope>) {
      // Changing the project keeps the day/tag/status choice: they are three
      // independent narrowings, not one form that resets on every edit.
      state.filter = { ...state.filter, scope: action.payload }
    },
    /** Date / tag / status edits from the bar's other selects. */
    setFilter(state, action: PayloadAction<Partial<Omit<TaskFilter, 'scope'>>>) {
      state.filter = { ...state.filter, ...action.payload }
    },
    clearFilter(state) {
      state.filter = ALL_TASKS
    },
    selectSkill(state, action: PayloadAction<string | null>) {
      state.selectedSkillId = action.payload
      state.selectedTaskId = null
      state.selectedCommit = null
      state.memoId = null
    },
    openMemo(state, action: PayloadAction<string>) {
      state.memoId = action.payload
      state.detailOpen = false
    },
    closeMemo(state) {
      state.memoId = null
    },
    selectTask(state, action: PayloadAction<string | null>) {
      state.selectedTaskId = action.payload
      // Picking a to-do leaves whatever commit was open: the pane shows one
      // thing, and the to-do is the more specific answer.
      state.selectedCommit = null
      // Picking a to-do always leaves the memo editor; `openMemo` is dispatched
      // after `selectTask` when a link wants both.
      state.memoId = null
    },
    /**
     * Stage 14 — clicking a commit in the tree opens its detail pane. The
     * selected to-do is kept on purpose: with a to-do open, the pane can offer
     * to link it to this commit in one click.
     */
    selectCommit(state, action: PayloadAction<{ projectId: string; hash: string } | null>) {
      state.selectedCommit = action.payload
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
    /** P1-7 — 命令面板「设置 · 通知」这类条目：打开面板并落在指定分区。 */
    openSettings(state, action: PayloadAction<string | null>) {
      state.settingsSection = action.payload
      state.settingsOpen = true
      state.paletteOpen = false
    },
    setSettingsSection(state, action: PayloadAction<string>) {
      state.settingsSection = action.payload
    },
    /**
     * Stage 63 (P1-2) — apply URL query state (search / filter / agents tab /
     * settings section) in one action. Missing params reset to defaults so a
     * link without a query behaves like a fresh page.
     */
    applyRouteQuery(state, action: PayloadAction<TodoRouteParams | undefined>) {
      const params = action.payload ?? {}
      state.searchQuery = params.q ?? ''
      const scope: FilterScope =
        !params.scope || params.scope === 'all'
          ? { kind: 'all' }
          : params.scope === 'unassigned'
            ? { kind: 'unassigned' }
            : { kind: 'project', id: params.scope }
      const date: TaskFilter['date'] =
        params.date === 'today' || params.date === 'week' || params.date === 'overdue'
          ? params.date
          : 'any'
      const status: TaskFilter['status'] =
        params.status === 'open' || params.status === 'done' ? params.status : 'any'
      state.filter = { scope, date, status, tagId: params.tag ?? null }
      state.agentsTab =
        params.agents && AGENT_TABS.includes(params.agents) ? params.agents : 'providers'
      state.settingsOpen = Boolean(params.settings)
      state.settingsSection = params.settings ?? null
    },
    /** P1-7 — 聊天室当前房间放在 store，命令面板才能直接跳进某个房间。 */
    selectRoom(state, action: PayloadAction<string | null>) {
      state.roomId = action.payload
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
    /** Jump to a project's Chat page with a draft / context chips already in the box. */
    openProjectChat(
      state,
      action: PayloadAction<{ projectId: string; text: string; contextRefs?: ChatContextRef[] }>,
    ) {
      state.view = { kind: 'project', id: action.payload.projectId }
      state.projectTabs[action.payload.projectId] = 'chat'
      state.chatPrelude = {
        key: `project:${action.payload.projectId}`,
        text: action.payload.text,
        ...(action.payload.contextRefs?.length
          ? { contextRefs: normalizeChatContextRefs(action.payload.contextRefs) }
          : {}),
      }
      state.selectedTaskId = null
      state.selectedCommit = null
      state.detailOpen = false
    },
    /** P0 — hand a draft / context chips to the chat thread currently open. */
    queueChatPrelude(state, action: PayloadAction<ChatPrelude>) {
      const refs = normalizeChatContextRefs(action.payload.contextRefs)
      state.chatPrelude = {
        key: action.payload.key,
        text: action.payload.text,
        ...(refs ? { contextRefs: refs } : {}),
      }
    },
    setCreateOpenDetail(state, action: PayloadAction<boolean>) {
      state.createOpenDetail = action.payload
    },
    selectTitle(state, action: PayloadAction<string | null>) {
      state.selectTitleFor = action.payload
    },

    chatPreludeTaken(state) {
      state.chatPrelude = null
    },

    /** 写或清除一个线程的覆盖；`override` 生效后全为 null 即删除键。 */
    setChatModelOverride(
      state,
      action: PayloadAction<{ key: string; override: ChatModelOverride }>,
    ) {
      const { key, override } = action.payload
      if (override.modelId || override.effort) state.chatModelOverrides[key] = override
      else delete state.chatModelOverrides[key]
    },

    /** 从机器级存储恢复；脏值在这里被清洗掉，不会带进选择器。 */
    hydrateChatModelOverrides(state, action: PayloadAction<Record<string, unknown>>) {
      const next: Record<string, ChatModelOverride> = {}
      for (const [key, value] of Object.entries(action.payload ?? {})) {
        const override = normalizeChatModelOverride(value)
        if (override.modelId || override.effort) next[key] = override
      }
      state.chatModelOverrides = next
    },

    /** T3Code P0-2 — star / unstar a model in the picker (device-level). */
    toggleFavoriteModel(state, action: PayloadAction<string>) {
      const id = action.payload
      state.favoriteModelIds = state.favoriteModelIds.includes(id)
        ? state.favoriteModelIds.filter((entry) => entry !== id)
        : [...state.favoriteModelIds, id]
    },
    /** T3Code P0-2 — hide / show a model in the picker only. */
    toggleHiddenModel(state, action: PayloadAction<string>) {
      const id = action.payload
      state.hiddenModelIds = state.hiddenModelIds.includes(id)
        ? state.hiddenModelIds.filter((entry) => entry !== id)
        : [...state.hiddenModelIds, id]
    },
    /** Restore both lists from the device store; dirty values are cleaned here. */
    hydrateModelPrefs(state, action: PayloadAction<unknown>) {
      const prefs = normalizeModelPrefs(action.payload)
      state.favoriteModelIds = prefs.favoriteModelIds
      state.hiddenModelIds = prefs.hiddenModelIds
    },

    setProjectTab(state, action: PayloadAction<{ projectId: string; tab: ProjectTab }>) {
      state.projectTabs[action.payload.projectId] = action.payload.tab
      if (action.payload.tab !== 'proposals') state.focusedProposalId = null
      // A project page's tabs are pages too: leaving one dismisses the to-do
      // detail and the commit pane, exactly like `setView` does for the
      // sidebar. Otherwise a to-do opened on Board leaked onto the Git tab.
      state.selectedTaskId = null
      state.selectedCommit = null
      state.detailOpen = false
    },
    /** Stage 60 — one proposal card to scroll to / highlight from a deep link. */
    focusProposal(state, action: PayloadAction<string | null>) {
      state.focusedProposalId = action.payload
    },
    /** P1-6 — 三类通知的独立开关；关掉的类别不再弹桌面通知。 */
    setNotificationKind(state, action: PayloadAction<{ kind: NotificationKind; on: boolean }>) {
      state.notifications = {
        ...state.notifications,
        kinds: { ...state.notifications.kinds, [action.payload.kind]: action.payload.on },
      }
    },
    setQuietHours(state, action: PayloadAction<Partial<NotificationPrefs['quiet']>>) {
      state.notifications = {
        ...state.notifications,
        quiet: { ...state.notifications.quiet, ...action.payload },
      }
    },
    setHideNotificationDetails(state, action: PayloadAction<boolean>) {
      state.notifications = { ...state.notifications, hideDetails: action.payload }
    },
    /** 从机器级存储恢复；脏值在这里被清洗掉。 */
    hydrateNotifications(state, action: PayloadAction<unknown>) {
      state.notifications = normalizeNotificationPrefs(action.payload)
    },
    setPalette(state, action: PayloadAction<PaletteId>) {
      state.palette = action.payload
    },
    setMotion(state, action: PayloadAction<MotionMode>) {
      state.motion = action.payload
    },
    setAccentIntensity(state, action: PayloadAction<AccentIntensity>) {
      state.accentIntensity = action.payload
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
    setAutopilotRunning(state, action: PayloadAction<Record<string, string>>) {
      state.autopilotRunning = action.payload
    },
    setAutopilotQueue(state, action: PayloadAction<Record<string, string[]>>) {
      state.autopilotQueue = action.payload
    },
    setAutopilotLive(state, action: PayloadAction<Record<string, AutopilotLive>>) {
      state.autopilotLive = action.payload
    },
    /** One project's card moved on: patch in place so other cards keep ticking. */
    patchAutopilotLive(state, action: PayloadAction<{ projectId: string; live: AutopilotLive | null }>) {
      const { projectId, live } = action.payload
      if (live) state.autopilotLive[projectId] = live
      else delete state.autopilotLive[projectId]
    },
    setAutopilotFailure(state, action: PayloadAction<{ taskId: string; error: string | null }>) {
      const { taskId, error } = action.payload
      if (error) state.autopilotFailures[taskId] = error
      else delete state.autopilotFailures[taskId]
    },
    setQuickCommand(
      state,
      action: PayloadAction<{
        id: 'overdue' | 'tomorrow'
        status: 'running' | 'ok' | 'error'
        text: string
        error: string
      } | null>,
    ) {
      state.quickCommand = action.payload
    },
    setAutopilotInputOpen(state, action: PayloadAction<boolean>) {
      state.autopilotInputOpen = action.payload
    },
    patchAssistant(state, action: PayloadAction<Partial<AssistantRuntimeState>>) {
      state.assistant = { ...state.assistant, ...action.payload }
    },
    resetAssistant(state) {
      state.assistant = { ...EMPTY_ASSISTANT_STATE }
    },
    setAssistantHistory(state, action: PayloadAction<AssistantHistoryTurn[]>) {
      state.assistantHistory = action.payload
    },
    clearAssistantHistory(state) {
      state.assistantHistory = []
    },
    setAssistantSuggestion(state, action: PayloadAction<AssistantSuggestion | null>) {
      state.assistantSuggestion = action.payload
    },
    setAutopilotBubble(
      state,
      action: PayloadAction<{ taskId: string; title: string; ok: boolean } | null>,
    ) {
      const payload = action.payload
      state.autopilotBubble = payload ? { ...payload, at: Date.now() } : null
    },
    setDraggingTaskId(state, action: PayloadAction<string | null>) {
      state.draggingTaskId = action.payload
    },
    setAutopilotConfigs(state, action: PayloadAction<Record<string, AutopilotBinding>>) {
      state.autopilotConfigs = action.payload
    },
    patchAutopilotConfig(
      state,
      action: PayloadAction<{ projectId: string; config: AutopilotBinding | null }>,
    ) {
      const { projectId, config } = action.payload
      if (config) state.autopilotConfigs[projectId] = config
      else delete state.autopilotConfigs[projectId]
    },
  },
})

export const uiActions = uiSlice.actions
export const uiReducer = uiSlice.reducer
