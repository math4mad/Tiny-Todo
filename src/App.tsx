import { useEffect, useRef, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { useStore } from 'react-redux'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import type { RootState } from '@/store'
import {
  ACCENT_INTENSITIES,
  MOTION_MODES,
  PALETTES,
  uiActions,
  type AccentIntensity,
  type MotionMode,
  type PaletteId,
} from '@/store/uiSlice'
import { Sidebar } from '@/components/Sidebar'
import { Header } from '@/components/Header'
import { Dock } from '@/components/Dock'
import { TaskDetail } from '@/components/TaskDetail'
import { CommitDetail } from '@/components/CommitDetail'
import { MemoEditor } from '@/components/MemoEditor'
import { CommandPalette } from '@/components/CommandPalette'
import { SettingsDialog } from '@/components/SettingsDialog'
import { Toast } from '@/components/Toast'
import { LibraryItemDialog } from '@/components/LibraryItemDialog'
import { MainView } from '@/router/viewRegistry'
import { focusQuickAdd } from '@/lib/quickAdd'
import { shortcutFor } from '@/shared/shortcuts'
import {
  parseRouteHash,
  routeHash,
  todoRouteKey,
  type TodoRoute,
} from '@/shared/uri'
import { guardFallbackRoute, routeChangeMode, routeStillValid } from '@/lib/router'
import {
  browserBack,
  browserForward,
  browserHistoryState,
  captureRouteScroll,
  restoreRouteScroll,
  saveBrowserScroll,
  type RouteScrollPosition,
  type TodoHistoryState,
} from '@/lib/browserHistory'
import { useCloseMemo, useCloseTaskDetail } from '@/hooks/useOverlayRoutes'
import {
  selectAgentsSeededAt,
  selectCurrentRoute,
  selectLibraryLoaded,
  selectRouterApplySeq,
  selectRouterBooted,
  selectRouterLastNav,
  selectRouterRoute,
  selectTags,
  selectTagsSeededAt,
  selectMemos,
  selectProjects,
  selectProposals,
  selectTasks,
} from '@/store/selectors'
import { routerActions } from '@/store/routerSlice'
import { entitiesActions } from '@/store/librarySlice'
import { starterAgentConfig } from '@/lib/agents'
import { makeStarterTags, presetTagAdoptions, presetTagRelabels } from '@/lib/tagPresets'
import { loadAutopilot, markInterruptedRuns, markStaleRuns } from '@/lib/autopilot'
import { useT } from '@/i18n'
import { applyTodoRoute, navigateTodoLink } from '@/lib/todoLinks'
import { manifestModels } from '@/lib/modelManifest'
import { startSync, syncNow } from '@/lib/sync'
import { scanAndAdopt } from '@/lib/projectScan'
import { evaluateSuspend } from '@/lib/projectSuspend'
import { call, isDesktop, on } from '@/lib/bridge'
import { detectLang } from '@/i18n/translations'
import { normalizeAssistantHistory } from '@/shared/assistant'
import { loadAssistantSettings } from '@/lib/assistantSettings'
import { maybeOfferDueSuggestion } from '@/lib/proactive'

const VIEW_KEYS = [
  'inbox',
  'today',
  'upcoming',
  'anytime',
  'someday',
  'logbook',
  'kanban',
  'skills',
  'links',
  'agents',
] as const

export default function App() {
  const dispatch = useAppDispatch()
  const store = useStore<RootState>()
  const theme = useAppSelector((state) => state.ui.theme)
  const palette = useAppSelector((state) => state.ui.palette)
  const motion = useAppSelector((state) => state.ui.motion)
  const accentIntensity = useAppSelector((state) => state.ui.accentIntensity)
  const [themeReady, setThemeReady] = useState(false)
  const [paletteReady, setPaletteReady] = useState(false)
  const [motionReady, setMotionReady] = useState(false)
  const [intensityReady, setIntensityReady] = useState(false)
  const language = useAppSelector((state) => state.ui.language)
  const systemLanguage = useAppSelector((state) => state.ui.systemLanguage)
  const [languageReady, setLanguageReady] = useState(false)
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const selectedCommit = useAppSelector((state) => state.ui.selectedCommit)
  const selectedSkillId = useAppSelector((state) => state.ui.selectedSkillId)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const memoId = useAppSelector((state) => state.ui.memoId)
  const viewKind = useAppSelector((state) => state.ui.view.kind)
  const view = useAppSelector((state) => state.ui.view)
  const projectTabs = useAppSelector((state) => state.ui.projectTabs)
  const memos = useAppSelector(selectMemos)
  const proposals = useAppSelector(selectProposals)
  const agentsSeeded = useAppSelector(selectAgentsSeededAt)
  const tagsSeeded = useAppSelector(selectTagsSeededAt)
  const { t: translate, lang: uiLanguage } = useT()
  const tags = useAppSelector(selectTags)
  const libraryLoaded = useAppSelector(selectLibraryLoaded)
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const currentRoute = useAppSelector(selectCurrentRoute)
  const routerBooted = useAppSelector(selectRouterBooted)
  const routerApplySeq = useAppSelector(selectRouterApplySeq)
  const routerTarget = useAppSelector(selectRouterRoute)
  const routerLastNav = useAppSelector(selectRouterLastNav)
  const routerIndex = useAppSelector((state) => state.router.index)
  const hashSeededRef = useRef(false)
  const appliedSeqRef = useRef(0)
  const currentRouteRef = useRef(currentRoute)
  useEffect(() => {
    currentRouteRef.current = currentRoute
  }, [currentRoute])
  const lastRecordedRouteRef = useRef<TodoRoute | null>(null)
  const browserSyncedRef = useRef(false)
  const suppressPopRef = useRef<{ index: number } | null>(null)
  const handledLocationRef = useRef<string | null>(null)
  // External `open:uri` links that arrive before the library / router is ready.
  const pendingUriRef = useRef<string[]>([])
  const closeDetail = useCloseTaskDetail()
  const closeMemoRoute = useCloseMemo()

  useEffect(() => {
    void startSync()
  }, [])

  // Stage 26: a project folder describes itself (`.ProjectTask/project.json`),
  // so the app looks for new ones once per launch instead of asking the user to
  // register each checkout. Runs after the first library load, otherwise the
  // dispatches would be overwritten by the load that is still in flight.
  const scannedRef = useRef(false)
  useEffect(() => {
    if (!isDesktop || !libraryLoaded || scannedRef.current) return
    scannedRef.current = true
    void scanAndAdopt().then(() => evaluateSuspend())
  }, [libraryLoaded])

  // Stage 28: idle projects fall asleep on launch and every six hours — a
  // project that just saw a commit wakes up on the same pass.
  useEffect(() => {
    if (!isDesktop || !libraryLoaded) return
    const timer = setInterval(() => void evaluateSuspend(), 6 * 60 * 60 * 1000)
    return () => clearInterval(timer)
  }, [libraryLoaded])

  // Stage 10: lay down the default providers / models / agent roster once the
  // library is on screen. The reducer is idempotent, so a second device that
  // already has them (or a re-run) changes nothing.
  useEffect(() => {
    if (agentsSeeded || !libraryLoaded) return
    dispatch(entitiesActions.agentsSeeded(starterAgentConfig()))
  }, [agentsSeeded, libraryLoaded, dispatch])

  // Stage 61 — merge the offline model catalog: fill missing built-ins and
  // capability fields without overwriting labels / order the user edited.
  useEffect(() => {
    if (!libraryLoaded) return
    dispatch(entitiesActions.modelsManifestMerged(manifestModels()))
  }, [libraryLoaded, dispatch])

  // Stage 39 — which projects run a seat when a card lands in Doing.
  useEffect(() => {
    if (!isDesktop || !libraryLoaded) return
    let sweep = 0
    void call<Record<string, unknown>>('autopilot:get')
      .then((saved) => {
        loadAutopilot(saved)
        // a run whose listener died with the previous page cannot finish
        markInterruptedRuns()
        // ...and one whose terminal event is lost while this page is alive is
        // swept once it is past the backend's own timeout.
        sweep = window.setInterval(() => markStaleRuns(), 60_000)
      })
      .catch(() => loadAutopilot(null))
    return () => window.clearInterval(sweep)
  }, [libraryLoaded])

  // Stage 29: the starter tag set (🔬 Research, 🐛 Bug fix, …) is laid down
  // once, in the current language, and relabelled when the language changes —
  // `preset` on the tag is what makes the second part possible.
  useEffect(() => {
    if (!libraryLoaded) return
    if (!tagsSeeded) {
      dispatch(entitiesActions.tagsSeeded(makeStarterTags(translate, tags.map((tag) => tag.title))))
    }
  }, [tagsSeeded, libraryLoaded, dispatch, translate, tags])

  useEffect(() => {
    if (!libraryLoaded || !tagsSeeded) return
    // A tag the user made before presets existed is adopted, not duplicated:
    // it gains the preset key, so the relabel below keeps it in sync too.
    for (const adopt of presetTagAdoptions(tags)) {
      dispatch(entitiesActions.tagUpdated({ id: adopt.id, patch: { preset: adopt.preset } }))
    }
    for (const relabel of presetTagRelabels(tags, translate)) {
      dispatch(entitiesActions.tagUpdated({ id: relabel.id, patch: { title: relabel.title } }))
    }
    // `language` is the trigger: the labels come from the same dictionary.
  }, [uiLanguage, libraryLoaded, tagsSeeded, dispatch, translate, tags])

  // Stage 32 — "create a to-do, open its detail". Read once, then persisted on
  // every change like the appearance settings.
  const createOpenDetail = useAppSelector((state) => state.ui.createOpenDetail)
  const [createReady, setCreateReady] = useState(false)
  useEffect(() => {
    const apply = (value: unknown) => {
      dispatch(uiActions.setCreateOpenDetail(value !== false))
      setCreateReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('task.createOpenDetail').then(apply, () => apply(null))
    } else {
      apply(localStorage.getItem('todo.createOpenDetail'))
    }
  }, [dispatch])
  useEffect(() => {
    if (!createReady) return
    if (isDesktop) void tiny.store.set('task.createOpenDetail', createOpenDetail)
    else localStorage.setItem('todo.createOpenDetail', String(createOpenDetail))
  }, [createOpenDetail, createReady])

  // P1-3 — 每个对话的模型 / effort 覆盖是机器级偏好：不写进共享 Library，
  // 所以这台机器之外的设备保持自己的选择。
  const chatModelOverrides = useAppSelector((state) => state.ui.chatModelOverrides)
  const [overridesReady, setOverridesReady] = useState(false)
  useEffect(() => {
    const apply = (value: unknown) => {
      dispatch(
        uiActions.hydrateChatModelOverrides(
          value && typeof value === 'object' ? (value as Record<string, unknown>) : {},
        ),
      )
      setOverridesReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('chat.modelOverrides').then(apply, () => apply(null))
    } else {
      try {
        apply(JSON.parse(localStorage.getItem('todo.chatModelOverrides') ?? 'null'))
      } catch {
        apply(null)
      }
    }
  }, [dispatch])
  useEffect(() => {
    if (!overridesReady) return
    if (isDesktop) void tiny.store.set('chat.modelOverrides', chatModelOverrides)
    else localStorage.setItem('todo.chatModelOverrides', JSON.stringify(chatModelOverrides))
  }, [chatModelOverrides, overridesReady])

  // P1 — bounded local assistant conversation (device-local, not in library).
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('todo.assistant.history') ?? 'null')
      dispatch(uiActions.setAssistantHistory(normalizeAssistantHistory(raw)))
    } catch {
      // no history yet
    }
  }, [dispatch])

  // P2 — cache device-local assistant settings (voice / proactive / hotkey).
  useEffect(() => {
    void loadAssistantSettings()
  }, [])

  // P2-1 — the backend registered a system-wide hotkey and surfaced the window.
  useEffect(() => {
    return on('assistant:open', () => {
      dispatch(uiActions.setAutopilotInputOpen(true))
    })
  }, [dispatch])

  // P2-3 — opt-in due-task suggestion; the gates live in lib/proactive.
  useEffect(() => {
    if (!libraryLoaded) return
    let cancelled = false
    const run = () => {
      void loadAssistantSettings().then(() => {
        if (!cancelled) maybeOfferDueSuggestion()
      })
    }
    const first = setTimeout(run, 8000)
    const timer = setInterval(run, 10 * 60 * 1000)
    return () => {
      cancelled = true
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [libraryLoaded])

  // T3Code P0-2 — 模型选择器的收藏 / 隐藏是这台机器的口味，存设备级偏好。
  const favoriteModelIds = useAppSelector((state) => state.ui.favoriteModelIds)
  const hiddenModelIds = useAppSelector((state) => state.ui.hiddenModelIds)
  const [modelPrefsReady, setModelPrefsReady] = useState(false)
  useEffect(() => {
    const apply = (value: unknown) => {
      dispatch(uiActions.hydrateModelPrefs(value))
      setModelPrefsReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('models.prefs').then(apply, () => apply(null))
    } else {
      try {
        apply(JSON.parse(localStorage.getItem('todo.modelPrefs') ?? 'null'))
      } catch {
        apply(null)
      }
    }
  }, [dispatch])
  useEffect(() => {
    if (!modelPrefsReady) return
    const prefs = { favoriteModelIds, hiddenModelIds }
    if (isDesktop) void tiny.store.set('models.prefs', prefs)
    else localStorage.setItem('todo.modelPrefs', JSON.stringify(prefs))
  }, [favoriteModelIds, hiddenModelIds, modelPrefsReady])

  // P1-6 — 通知偏好同样是机器级设置（锁屏属于这台机器），不进共享 Library。
  const notificationPrefs = useAppSelector((state) => state.ui.notifications)
  const [notifyReady, setNotifyReady] = useState(false)
  useEffect(() => {
    const apply = (value: unknown) => {
      dispatch(uiActions.hydrateNotifications(value))
      setNotifyReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('notify.prefs').then(apply, () => apply(null))
    } else {
      try {
        apply(JSON.parse(localStorage.getItem('todo.notifications') ?? 'null'))
      } catch {
        apply(null)
      }
    }
  }, [dispatch])
  useEffect(() => {
    if (!notifyReady) return
    if (isDesktop) void tiny.store.set('notify.prefs', notificationPrefs)
    else localStorage.setItem('todo.notifications', JSON.stringify(notificationPrefs))
  }, [notificationPrefs, notifyReady])

  // Restore the saved appearance preference once.
  useEffect(() => {
    const apply = (value: unknown) => {
      if (value === 'light' || value === 'dark' || value === 'system') {
        dispatch(uiActions.setTheme(value))
      }
      setThemeReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('theme').then(apply)
    } else {
      apply(localStorage.getItem('todo.theme'))
    }
  }, [dispatch])

  // Restore the saved palette once (it is independent of light / dark).
  useEffect(() => {
    const apply = (value: unknown) => {
      if (typeof value === 'string' && PALETTES.includes(value as PaletteId)) {
        dispatch(uiActions.setPalette(value as PaletteId))
      }
      setPaletteReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('palette').then(apply, () => apply(null))
    } else {
      apply(localStorage.getItem('todo.palette'))
    }
  }, [dispatch])

  // The palette is a data attribute on <html>; `index.css` maps every token
  // from it, so a switch repaints without touching a single component. Applied
  // immediately, persisted only after the saved value has been read (otherwise
  // the first render would write the default over it).
  useEffect(() => {
    document.documentElement.dataset.palette = palette
  }, [palette])

  useEffect(() => {
    if (!paletteReady) return
    if (isDesktop) void tiny.store.set('palette', palette)
    else localStorage.setItem('todo.palette', palette)
  }, [palette, paletteReady])

  // Stage 61 — motion preference + accent-tint strength (device-level).
  useEffect(() => {
    const apply = (value: unknown) => {
      if (typeof value === 'string' && MOTION_MODES.includes(value as MotionMode)) {
        dispatch(uiActions.setMotion(value as MotionMode))
      }
      setMotionReady(true)
    }
    if (isDesktop) void tiny.store.get('motion').then(apply, () => apply(null))
    else apply(localStorage.getItem('todo.motion'))
  }, [dispatch])

  useEffect(() => {
    if (!motionReady) return
    if (isDesktop) void tiny.store.set('motion', motion)
    else localStorage.setItem('todo.motion', motion)
  }, [motion, motionReady])

  useEffect(() => {
    const root = document.documentElement
    if (motion === 'reduced') root.dataset.reduceMotion = 'true'
    else delete root.dataset.reduceMotion
  }, [motion])

  useEffect(() => {
    const apply = (value: unknown) => {
      if (typeof value === 'string' && ACCENT_INTENSITIES.includes(value as AccentIntensity)) {
        dispatch(uiActions.setAccentIntensity(value as AccentIntensity))
      }
      setIntensityReady(true)
    }
    if (isDesktop) void tiny.store.get('accentIntensity').then(apply, () => apply(null))
    else apply(localStorage.getItem('todo.accentIntensity'))
  }, [dispatch])

  useEffect(() => {
    if (!intensityReady) return
    if (isDesktop) void tiny.store.set('accentIntensity', accentIntensity)
    else localStorage.setItem('todo.accentIntensity', accentIntensity)
  }, [accentIntensity, intensityReady])

  useEffect(() => {
    document.documentElement.dataset.accentIntensity = accentIntensity
  }, [accentIntensity])

  // Apply light / dark / system — no persistence here.
  useEffect(() => {
    const root = document.documentElement
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark)
      root.style.colorScheme = dark ? 'dark' : 'light'
      dispatch(uiActions.setDark(dark))
    }

    if (theme === 'light' || theme === 'dark') {
      apply(theme === 'dark')
      return
    }

    // Every later callback is gated on `live`: a pending native call that
    // resolves after the user picked light / dark must not repaint the window.
    let live = true
    const follow = (dark: boolean) => {
      if (live) apply(dark)
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    follow(media.matches)

    if (isDesktop) {
      void tiny.theme.get().then((result) => {
        if (result) follow(result.dark)
      })
      const off = tiny.theme.on((dark) => follow(dark))
      return () => {
        live = false
        off()
      }
    }

    const handler = (event: MediaQueryListEvent) => follow(event.matches)
    media.addEventListener('change', handler)
    return () => {
      live = false
      media.removeEventListener('change', handler)
    }
  }, [theme, dispatch])

  // Persist only after the saved preference has been read.
  useEffect(() => {
    if (!themeReady) return
    if (isDesktop) void tiny.store.set('theme', theme)
    else localStorage.setItem('todo.theme', theme)
  }, [theme, themeReady])

  // Restore the saved language and follow the system locale.
  useEffect(() => {
    const applySaved = (value: unknown) => {
      if (value === 'system' || value === 'en' || value === 'zh') {
        dispatch(uiActions.setLanguage(value))
      }
      setLanguageReady(true)
    }
    if (isDesktop) {
      void tiny.store.get('language').then(applySaved, () => applySaved(null))
    } else {
      applySaved(localStorage.getItem('todo.language'))
    }

    const detect = (tag?: string | null) =>
      dispatch(uiActions.setSystemLanguage(detectLang(tag ?? navigator.language)))

    detect(navigator.language)
    if (isDesktop) {
      void tiny.system
        .locale()
        .then((value) => {
          if (value?.language) detect(value.language)
        })
        .catch(() => {})
    }
  }, [dispatch])

  // Apply the resolved language: persist it, tag the document and translate
  // the native menu bar / tray in the backend.
  useEffect(() => {
    if (!languageReady) return
    const resolved = language === 'system' ? systemLanguage : language
    document.documentElement.lang = resolved === 'zh' ? 'zh-CN' : 'en'
    if (isDesktop) {
      void tiny.store.set('language', language)
      void call('setLocale', { language: resolved }).catch(() => {})
    } else {
      localStorage.setItem('todo.language', language)
    }
  }, [language, systemLanguage, languageReady])

  // The backend reports system language changes.
  useEffect(() => {
    return on('locale', (payload) => {
      const value = (payload as { language?: string })?.language
      dispatch(uiActions.setSystemLanguage(detectLang(value ?? navigator.language)))
    })
  }, [dispatch])

  // `tiny-todo://` links (from the dev project, an agent, or a browser).
  // Before the library + router boot, links are queued so they are not lost.
  useEffect(() => {
    return on('open:uri', (payload) => {
      const url = (payload as { url?: string })?.url
      if (!url) return
      if (!libraryLoaded || !routerBooted) {
        pendingUriRef.current.push(url)
        return
      }
      navigateTodoLink(url, { dispatch, projects, memos, tasks, proposals })
    })
  }, [dispatch, projects, memos, tasks, proposals, libraryLoaded, routerBooted])

  // Drain queued external links after the initial hash has been applied: the
  // links are applied in arrival order, so the last valid one wins.
  useEffect(() => {
    if (!libraryLoaded || !routerBooted) return
    if (pendingUriRef.current.length === 0) return
    const pending = pendingUriRef.current
    pendingUriRef.current = []
    for (const url of pending) {
      navigateTodoLink(url, { dispatch, projects, memos, tasks, proposals })
    }
  }, [dispatch, libraryLoaded, routerBooted, projects, memos, tasks, proposals])

  // Stage 63 — scroll restoration is owned by the route history below.
  useEffect(() => {
    if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) return
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [])

  // Stage 60 — boot the route from the window hash once the library is ready.
  // No hash (or an empty/invalid one) just keeps today's default view.
  useEffect(() => {
    if (!libraryLoaded || routerBooted) return
    if (!hashSeededRef.current) {
      hashSeededRef.current = true
      const initial = parseRouteHash(window.location.hash)
      if (initial) {
        applyTodoRoute(
          initial,
          { dispatch, projects, memos, tasks, proposals },
          { resetQuery: true },
        )
      }
    }
    dispatch(routerActions.markBooted())
  }, [libraryLoaded, routerBooted, dispatch, projects, memos, tasks, proposals])

  // Record every UI-derived route change into the session history. Same-page
  // query changes (search / filters / settings section) replace the current
  // entry; real navigation pushes. Routes pointing at a missing/deleted entity
  // are left to the guard below so a stale intermediate route never gets
  // pushed into history.
  useEffect(() => {
    if (!libraryLoaded || !routerBooted) return
    const previous = lastRecordedRouteRef.current
    lastRecordedRouteRef.current = currentRoute
    if (
      !routeStillValid(currentRoute, {
        view,
        projectTabs,
        projects,
        tasks,
        memos,
        proposals,
      })
    ) {
      return
    }
    if (routeChangeMode(previous, currentRoute) === 'replace') {
      dispatch(routerActions.replace(currentRoute))
    } else {
      dispatch(routerActions.record(currentRoute))
    }
  }, [
    dispatch,
    libraryLoaded,
    routerBooted,
    currentRoute,
    view,
    projectTabs,
    projects,
    tasks,
    memos,
    proposals,
  ])

  // Stage 63 — mirror the settled route into the browser history stack
  // (pushState / replaceState with `__todo` state: index, key, from, scroll).
  useEffect(() => {
    if (!routerBooted || !routerTarget) return
    const currentKey = todoRouteKey(currentRoute)
    if (currentKey !== todoRouteKey(routerTarget)) return
    const hash = routeHash(currentRoute)
    if (!hash) return
    const nav = routerLastNav
    const state = browserHistoryState()
    const sameHash = window.location.hash === hash
    const makeState = (
      from: string | null,
      scroll: RouteScrollPosition[] | undefined,
    ): TodoHistoryState => ({
      __todo: true,
      index: routerIndex,
      key: currentKey,
      from,
      scroll,
    })

    if (!browserSyncedRef.current) {
      // First sync (boot / deep link / reload): replace the entry the browser
      // opened us on, preserving its saved scroll if it belongs to this route.
      const scroll = state?.key === currentKey ? state.scroll : undefined
      window.history.replaceState(makeState(state?.key ?? null, scroll), '', hash)
      restoreRouteScroll(scroll)
      browserSyncedRef.current = true
      return
    }

    if (nav === 'back' || nav === 'forward' || nav === 'pop') {
      if (!state) {
        window.history.replaceState(makeState(null, captureRouteScroll()), '', hash)
        return
      }
      if (state.index !== routerIndex) return // the cursor-move effect calls history.go
      if (state.key !== currentKey || !sameHash) {
        window.history.replaceState(makeState(state.from, undefined), '', hash)
        restoreRouteScroll([])
      }
      return
    }

    if (nav === 'sync') {
      if (!state || state.index !== routerIndex || state.key !== currentKey || !sameHash) {
        const scroll = state?.scroll ?? captureRouteScroll()
        window.history.replaceState(makeState(state?.from ?? null, scroll), '', hash)
      }
      restoreRouteScroll(state?.scroll)
      return
    }

    if (nav === 'replace') {
      window.history.replaceState(makeState(state?.from ?? null, state?.scroll), '', hash)
      return
    }

    if (nav === 'redirect') {
      window.history.replaceState(makeState(state?.from ?? null, undefined), '', hash)
      restoreRouteScroll([])
      return
    }

    // push / record
    if (state && state.key === currentKey && state.index === routerIndex && sameHash) return
    const hashRoute = parseRouteHash(window.location.hash)
    const hashKey = hashRoute && hashRoute.kind !== 'unknown' ? todoRouteKey(hashRoute) : null
    if (hashKey === currentKey) {
      // The browser already changed URL (hand-edited hash / boot deep link /
      // link navigation): adopt that entry instead of pushing a duplicate.
      const scroll = state?.key === currentKey ? state.scroll : undefined
      window.history.replaceState(makeState(state?.key ?? null, scroll), '', hash)
      restoreRouteScroll(scroll)
    } else {
      // Task details (sheet) and Settings (modal) sit over the current page:
      // keep the background scroll instead of snapping it to the top.
      const overlay = currentRoute.kind === 'task' || Boolean(currentRoute.params?.settings)
      const scroll = overlay ? captureRouteScroll() : undefined
      window.history.pushState(makeState(state?.key ?? null, scroll), '', hash)
      if (!overlay) restoreRouteScroll([])
    }
  }, [routerBooted, routerTarget, currentRoute, routerLastNav, routerIndex])

  // Programmatic back/forward/pop (not driven by the browser) mirror the
  // cursor move into browser history with history.go(), ignored on echo.
  useEffect(() => {
    if (!routerBooted) return
    if (routerLastNav !== 'back' && routerLastNav !== 'forward' && routerLastNav !== 'pop') return
    const state = browserHistoryState()
    if (!state || state.index === routerIndex) return
    const delta = routerIndex - state.index
    suppressPopRef.current = { index: routerIndex }
    window.history.go(delta)
    const timer = window.setTimeout(() => {
      if (suppressPopRef.current?.index === routerIndex) suppressPopRef.current = null
    }, 800)
    return () => window.clearTimeout(timer)
  }, [routerBooted, routerLastNav, routerIndex])

  // Browser Back/Forward + hand-edited hash / same-window links. Known entries
  // simply move the router cursor; unknown or stale locations are normalised.
  useEffect(() => {
    if (!routerBooted) return
    const restoreHash = () => {
      const state = store.getState()
      const route = selectCurrentRoute(state)
      const fallback = routeHash(route)
      if (!fallback) return
      const historyState = browserHistoryState()
      const nextState =
        historyState ??
        ({
          __todo: true,
          index: state.router.index,
          key: todoRouteKey(route),
          from: null,
        } satisfies TodoHistoryState)
      if (window.location.hash !== fallback || !historyState) {
        window.history.replaceState(nextState, '', fallback)
      }
    }
    const handleLocation = () => {
      const state = browserHistoryState()
      const suppress = suppressPopRef.current
      if (suppress && state?.index === suppress.index) {
        suppressPopRef.current = null
        handledLocationRef.current = `${state.index}:${window.location.hash}`
        restoreRouteScroll(state.scroll)
        return
      }
      const locationId = `${state?.index ?? 'x'}:${window.location.hash}`
      if (handledLocationRef.current === locationId) return
      handledLocationRef.current = locationId

      const route = parseRouteHash(window.location.hash)
      if (!route) {
        restoreHash()
        return
      }
      const key = todoRouteKey(route)
      const appState = store.getState()
      const currentKey = todoRouteKey(selectCurrentRoute(appState))
      if (state && state.index >= 0 && state.index < appState.router.history.length) {
        const target = appState.router.history[state.index]
        if (target && todoRouteKey(target) === key) {
          if (state.index !== appState.router.index) {
            dispatch(routerActions.sync(state.index))
            return
          }
          if (currentKey !== key) {
            const applied = applyTodoRoute(
              route,
              { dispatch, projects, memos, tasks, proposals },
              { resetQuery: true },
            )
            if (!applied) restoreHash()
            return
          }
          restoreRouteScroll(state.scroll)
          return
        }
      }
      if (key === currentKey) {
        restoreRouteScroll(state?.scroll)
        return
      }
      const applied = applyTodoRoute(
        route,
        { dispatch, projects, memos, tasks, proposals },
        { resetQuery: true },
      )
      if (!applied) restoreHash()
    }
    window.addEventListener('popstate', handleLocation)
    window.addEventListener('hashchange', handleLocation)
    return () => {
      window.removeEventListener('popstate', handleLocation)
      window.removeEventListener('hashchange', handleLocation)
    }
  }, [routerBooted, dispatch, projects, memos, tasks, proposals, store])

  // Persist the current page's scroll position onto the active browser entry.
  useEffect(() => {
    if (!routerBooted) return
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        saveBrowserScroll()
      })
    }
    const onPageHide = () => saveBrowserScroll()
    document.addEventListener('scroll', schedule, true)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      document.removeEventListener('scroll', schedule, true)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [routerBooted])

  // Apply the history cursor moved by back / forward / pop / redirect / sync.
  useEffect(() => {
    if (!routerBooted || routerApplySeq === 0 || routerApplySeq === appliedSeqRef.current) return
    appliedSeqRef.current = routerApplySeq
    if (routerTarget) {
      applyTodoRoute(
        routerTarget,
        { dispatch, projects, memos, tasks, proposals },
        { resetQuery: true },
      )
    }
  }, [routerBooted, routerApplySeq, routerTarget, dispatch, projects, memos, tasks, proposals])

  // Guard the derived route: a deleted / missing entity (or unknown route)
  // is redirected to the background page instead of lingering in the hash.
  useEffect(() => {
    if (!libraryLoaded || !routerBooted) return
    const fallback = guardFallbackRoute(currentRoute, {
      view,
      projectTabs,
      projects,
      tasks,
      memos,
      proposals,
      params: currentRoute.params,
    })
    if (!fallback) return
    dispatch(routerActions.redirect(fallback))
  }, [
    libraryLoaded,
    routerBooted,
    currentRoute,
    view,
    projectTabs,
    projects,
    tasks,
    memos,
    proposals,
    dispatch,
  ])

  // Native menu bar / tray actions.
  useEffect(() => {
    return on('menu:action', (payload) => {
      const id = (payload as { id?: string })?.id
      if (!id) return
      switch (id) {
        case 'new-task':
          focusQuickAdd()
          break
        case 'new-project':
          setNewProjectOpen(true)
          break
        case 'sync':
          void syncNow()
          break
        case 'settings':
          dispatch(uiActions.setSettingsOpen(true))
          break
        case 'focus-search':
          document.getElementById('todo-search')?.focus()
          break
        case 'toggle-detail':
          if (detailOpen) closeDetail()
          else if (selectedId) dispatch(uiActions.setDetailOpen(true))
          break
        default: {
          const match = /^view:(inbox|today|upcoming|anytime|someday|logbook|kanban|skills|links)$/.exec(id)
          if (match) {
            dispatch(uiActions.setView({ kind: match[1] as (typeof VIEW_KEYS)[number] }))
          }
        }
      }
    })
  }, [dispatch, detailOpen, selectedId, closeDetail])

  useEffect(() => {
    const createProject = () => setNewProjectOpen(true)
    window.addEventListener('todo:new-project', createProject)
    return () => window.removeEventListener('todo:new-project', createProject)
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA'

      if (!meta) {
        if (
          event.altKey &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        ) {
          event.preventDefault()
          if (event.key === 'ArrowLeft') {
            if (!browserBack()) dispatch(routerActions.back())
          } else if (!browserForward()) {
            dispatch(routerActions.forward())
          }
          return
        }
        if (event.key === 'Escape' && !typing) {
          // Let an open popover/dialog consume Escape first (Radix closes it);
          // otherwise dismissing a date picker would also close the details.
          if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"]')) return
          if (memoId) {
            closeMemoRoute()
            return
          }
          if (viewKind === 'skills' && selectedSkillId) {
            dispatch(uiActions.selectSkill(null))
            return
          }
          if (detailOpen && selectedId) closeDetail()
          else if (selectedId) dispatch(uiActions.selectTask(null))
        }
        return
      }

      // P1-7 — 绑定来自 `shared/shortcuts.ts`，设置里的快捷键表因此不会说谎。
      const id = shortcutFor({ key: event.key, shift: event.shiftKey })
      if (!id || id === 'close') return
      event.preventDefault()
      switch (id) {
        case 'back':
          if (!browserBack()) dispatch(routerActions.back())
          break
        case 'forward':
          if (!browserForward()) dispatch(routerActions.forward())
          break
        case 'palette':
          dispatch(uiActions.setPaletteOpen(true))
          break
        case 'quickAdd':
          focusQuickAdd()
          break
        case 'newProject':
          setNewProjectOpen(true)
          break
        case 'dockAgent':
          // Stage 46 — hand a sentence to the dock's agent (⌘Space is Spotlight's).
          dispatch(uiActions.setAutopilotInputOpen(true))
          break
        case 'search':
          document.getElementById('todo-search')?.focus()
          break
        case 'settings':
          dispatch(uiActions.setSettingsOpen(true))
          break
        case 'sync':
          void syncNow()
          break
        case 'toggleDetail':
          if (detailOpen) closeDetail()
          else if (selectedId) dispatch(uiActions.setDetailOpen(true))
          break
        case 'views': {
          const index = Number(event.key) - 1
          if (VIEW_KEYS[index]) dispatch(uiActions.setView({ kind: VIEW_KEYS[index] }))
          break
        }
      }
    }

    // Capture phase: inspect overlays (a popover/dialog closing on Escape)
    // before Radix's document listener tears them down.
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [
    dispatch,
    selectedId,
    detailOpen,
    memoId,
    viewKind,
    selectedSkillId,
    closeDetail,
    closeMemoRoute,
  ])

  return (
    <MotionConfig reducedMotion={motion === 'reduced' ? 'always' : 'user'}>
      <div className="relative flex h-full w-full overflow-hidden bg-bg text-fg">
        <Sidebar />
        <main className="relative flex min-w-0 flex-1 flex-col bg-bg">
          <Header />
          <div className="flex min-h-0 flex-1">
            {memoId ? (
              <MemoEditor />
            ) : (
              <MainView
                kind={viewKind}
                overlay={
                  /* A picked commit keeps the right-hand pane; the to-do detail
                     is now a dialog overlay (see below) so it no longer eats
                     horizontal space on smaller MacBook screens. */
                  selectedCommit ? <CommitDetail /> : null
                }
              />
            )}
          </div>
          <Dock />
        </main>

        {/* To-do detail as a route-backed right sheet, independent of the column layout. */}
        <TaskDetail />
        <CommandPalette />
        <SettingsDialog />
        <LibraryItemDialog
          open={newProjectOpen}
          onOpenChange={setNewProjectOpen}
          kind="project"
          editingId={null}
        />
        <Toast />
      </div>
    </MotionConfig>
  )
}
