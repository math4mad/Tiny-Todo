import { useEffect, useRef, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { Sidebar } from '@/components/Sidebar'
import { Header } from '@/components/Header'
import { TaskList } from '@/components/TaskList'
import { SkillBrowser } from '@/components/SkillBrowser'
import { LinkBoard } from '@/components/LinkBoard'
import { AgentAcademy } from '@/components/AgentAcademy'
import { BlackboardView } from '@/components/BlackboardView'
import { RoomsView } from '@/components/RoomsView'
import { Dock } from '@/components/Dock'
import { TaskDetail } from '@/components/TaskDetail'
import { CommitDetail } from '@/components/CommitDetail'
import { MemoEditor } from '@/components/MemoEditor'
import { CommandPalette } from '@/components/CommandPalette'
import { SettingsDialog } from '@/components/SettingsDialog'
import { Toast } from '@/components/Toast'
import { LibraryItemDialog } from '@/components/LibraryItemDialog'
import { focusQuickAdd } from '@/lib/quickAdd'
import { shortcutFor } from '@/shared/shortcuts'
import {
  selectAgentsSeededAt,
  selectLibraryLoaded,
  selectTags,
  selectTagsSeededAt,
  selectMemos,
  selectProjects,
  selectTasks,
} from '@/store/selectors'
import { entitiesActions } from '@/store/librarySlice'
import { starterAgentConfig } from '@/lib/agents'
import { makeStarterTags, presetTagAdoptions, presetTagRelabels } from '@/lib/tagPresets'
import { loadAutopilot, markInterruptedRuns, markStaleRuns } from '@/lib/autopilot'
import { useT } from '@/i18n'
import { navigateTodoLink } from '@/lib/todoLinks'
import { startSync, syncNow } from '@/lib/sync'
import { scanAndAdopt } from '@/lib/projectScan'
import { evaluateSuspend } from '@/lib/projectSuspend'
import { call, isDesktop, on } from '@/lib/bridge'
import { detectLang } from '@/i18n/translations'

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
  const theme = useAppSelector((state) => state.ui.theme)
  const palette = useAppSelector((state) => state.ui.palette)
  const [themeReady, setThemeReady] = useState(false)
  const [paletteReady, setPaletteReady] = useState(false)
  const language = useAppSelector((state) => state.ui.language)
  const systemLanguage = useAppSelector((state) => state.ui.systemLanguage)
  const [languageReady, setLanguageReady] = useState(false)
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const selectedCommit = useAppSelector((state) => state.ui.selectedCommit)
  const selectedSkillId = useAppSelector((state) => state.ui.selectedSkillId)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const memoId = useAppSelector((state) => state.ui.memoId)
  const viewKind = useAppSelector((state) => state.ui.view.kind)
  const memos = useAppSelector(selectMemos)
  const agentsSeeded = useAppSelector(selectAgentsSeededAt)
  const tagsSeeded = useAppSelector(selectTagsSeededAt)
  const { t: translate, lang: uiLanguage } = useT()
  const tags = useAppSelector(selectTags)
  const libraryLoaded = useAppSelector(selectLibraryLoaded)
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const [newProjectOpen, setNewProjectOpen] = useState(false)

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
      if (value === 'violet' || value === 'sand') dispatch(uiActions.setPalette(value))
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
  useEffect(() => {
    return on('open:uri', (payload) => {
      const url = (payload as { url?: string })?.url
      if (!url) return
      navigateTodoLink(url, { dispatch, projects, memos, tasks })
    })
  }, [dispatch, projects, memos, tasks])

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
          dispatch(uiActions.setDetailOpen(!detailOpen))
          break
        default: {
          const match = /^view:(inbox|today|upcoming|anytime|someday|logbook|kanban|skills|links)$/.exec(id)
          if (match) {
            dispatch(uiActions.setView({ kind: match[1] as (typeof VIEW_KEYS)[number] }))
          }
        }
      }
    })
  }, [dispatch, detailOpen])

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
        if (event.key === 'Escape' && !typing) {
          // Let an open popover/dialog consume Escape first (Radix closes it);
          // otherwise dismissing a date picker would also close the details.
          if (document.querySelector('[data-radix-popper-content-wrapper], [role="dialog"]')) return
          if (memoId) {
            dispatch(uiActions.closeMemo())
            return
          }
          if (viewKind === 'skills' && selectedSkillId) {
            dispatch(uiActions.selectSkill(null))
            return
          }
          if (selectedId) dispatch(uiActions.selectTask(null))
        }
        return
      }

      // P1-7 — 绑定来自 `shared/shortcuts.ts`，设置里的快捷键表因此不会说谎。
      const id = shortcutFor({ key: event.key, shift: event.shiftKey })
      if (!id || id === 'close') return
      event.preventDefault()
      switch (id) {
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
          if (selectedId) dispatch(uiActions.setDetailOpen(!detailOpen))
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
  }, [dispatch, selectedId, detailOpen, memoId, viewKind, selectedSkillId])

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex h-full w-full overflow-hidden bg-bg text-fg">
        <Sidebar />
        <main className="relative flex min-w-0 flex-1 flex-col bg-bg">
          <Header />
          <div className="flex min-h-0 flex-1">
            {memoId ? (
              <MemoEditor />
            ) : viewKind === 'skills' ? (
              <SkillBrowser />
            ) : viewKind === 'links' ? (
              <LinkBoard />
            ) : viewKind === 'agents' ? (
              <AgentAcademy />
            ) : viewKind === 'blackboard' ? (
              <BlackboardView />
            ) : viewKind === 'rooms' ? (
              <RoomsView />
            ) : (
              <>
                <TaskList />
                {/* A picked commit keeps the right-hand pane; the to-do detail
                    is now a dialog overlay (see below) so it no longer eats
                    horizontal space on smaller MacBook screens. */}
                {selectedCommit ? <CommitDetail /> : null}
              </>
            )}
          </div>
          <Dock />
        </main>

        {/* To-do detail as a modal overlay, independent of the column layout. */}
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
