import { ArrowLeft, ArrowRight, Plus, MoreHorizontal, PanelRight, Search, RefreshCw, Settings2, Trash2, Columns3, List } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectCanGoBack,
  selectCanGoForward,
  selectCounts,
  selectDecisionCount,
  selectFilterActive,
  selectFilteredCounts,
  selectFocus,
  selectProjectWorkspace,
  selectSearchQuery,
  selectView,
  selectViewTitle,
} from '@/store/selectors'
import { routerActions } from '@/store/routerSlice'
import { browserBack, browserForward } from '@/lib/browserHistory'
import { syncNow } from '@/lib/sync'
import { formatFullDate } from '@/shared/dates'
import { useT } from '@/i18n'
import { currentSkillCatalog } from '@/lib/skillCatalog'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { focusQuickAdd } from '@/lib/quickAdd'
import { useCloseTaskDetail } from '@/hooks/useOverlayRoutes'
import { SeatBar } from './SeatBar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

export function Header() {
  const dispatch = useAppDispatch()
  const { lang, t, tn } = useT()
  const view = useAppSelector(selectView)
  const title = useAppSelector(selectViewTitle)
  // While a project filter is on, the header must count what the page shows.
  const allCounts = useAppSelector(selectCounts)
  const filteredCounts = useAppSelector(selectFilteredCounts)
  const filterActive = useAppSelector(selectFilterActive)
  const counts = filterActive ? filteredCounts : allCounts
  const query = useAppSelector(selectSearchQuery)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const canGoBack = useAppSelector(selectCanGoBack)
  const canGoForward = useAppSelector(selectCanGoForward)
  const closeDetail = useCloseTaskDetail()
  const focus = useAppSelector(selectFocus)
  // One project scope: its row, the live count and its notes, without filtering tasks here.
  const workspace = useAppSelector((state) => selectProjectWorkspace(state, focus.projectId))
  const skillCount = currentSkillCatalog().skills.length
  const decisionCount = useAppSelector(selectDecisionCount)

  let subtitle = ''
  if (view.kind === 'decisions') {
    subtitle = decisionCount > 0
      ? t('decisions.subtitle', { n: decisionCount })
      : t('decisions.subtitleEmpty')
  } else if (view.kind === 'today') {
    subtitle = formatFullDate(lang)
  } else if (view.kind === 'inbox') {
    subtitle = tn('header.todos', counts.inbox)
  } else if (view.kind === 'upcoming') {
    subtitle = tn('header.scheduled', counts.upcoming)
  } else if (view.kind === 'anytime') {
    subtitle = tn('header.todos', counts.anytime)
  } else if (view.kind === 'someday') {
    subtitle = tn('header.parked', counts.someday)
  } else if (view.kind === 'logbook') {
    subtitle = tn('header.completed', counts.logbook)
  } else if (view.kind === 'kanban') {
    subtitle = tn('header.cards', counts.open)
  } else if (view.kind === 'project') {
    subtitle = workspace?.project.notes || tn('header.todos', workspace?.counts.open ?? 0)
  } else if (view.kind === 'area') {
    subtitle = tn('header.todos', counts.areas[view.id ?? ''] ?? 0)
  } else if (view.kind === 'tag') {
    subtitle = tn('header.tagged', counts.tags[view.id ?? ''] ?? 0)
  } else if (view.kind === 'skills') {
    subtitle = t('skills.summary', { n: skillCount, total: skillCount })
  }

  return (
    <header
      data-tiny-drag
      className="flex h-[72px] shrink-0 items-center gap-5 border-b border-line/80 bg-bg/75 px-7 backdrop-blur-xl"
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-display font-bold leading-tight tracking-[-0.035em]">{title}</h1>
          {/* Stage 31 — the project's agent seats, right beside its name. */}
          {view.kind === 'project' && view.id ? (
            <SeatBar projectId={view.id} compact withAutopilot />
          ) : null}
        </div>
        <p className="mt-1 truncate text-meta leading-tight text-muted">{subtitle}</p>
      </div>

      <div className="no-drag flex items-center gap-1.5">
        <div className="mr-1 flex items-center gap-0.5 rounded-lg border border-line-strong bg-panel p-0.5 elev-control">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-md text-fg hover:bg-hover disabled:text-muted disabled:opacity-100 disabled:hover:bg-transparent"
            disabled={!canGoBack}
            onClick={() => {
              if (!browserBack()) dispatch(routerActions.back())
            }}
            title={t('header.back')}
            aria-label={t('header.back')}
          >
            <ArrowLeft className="size-[18px]" strokeWidth={2.2} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 rounded-md text-fg hover:bg-hover disabled:text-muted disabled:opacity-100 disabled:hover:bg-transparent"
            disabled={!canGoForward}
            onClick={() => {
              if (!browserForward()) dispatch(routerActions.forward())
            }}
            title={t('header.forward')}
            aria-label={t('header.forward')}
          >
            <ArrowRight className="size-[18px]" strokeWidth={2.2} />
          </Button>
        </div>
        <div className="relative mr-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="todo-search"
            value={query}
            onChange={(event) => dispatch(uiActions.setSearch(event.target.value))}
            placeholder={t('header.search')}
            className="h-9 w-[168px] rounded-lg bg-panel pl-9 pr-3 text-ui shadow-none transition-[width,background-color,border-color] duration-200 focus:w-[220px]"
          />
        </div>

        <Button
          variant="default"
          size="default"
          onClick={focusQuickAdd}
          title={t('header.newTodo')}
          className="gap-1.5 rounded-lg px-3.5 font-semibold"
        >
          <Plus className="size-[17px]" strokeWidth={2.5} />
          <span>{t('header.new')}</span>
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          className={view.kind === 'kanban' ? 'size-8 rounded-lg text-accent' : 'size-8 rounded-lg text-muted'}
          onClick={() =>
            dispatch(uiActions.setView({ kind: view.kind === 'kanban' ? 'today' : 'kanban' }))
          }
          title={view.kind === 'kanban' ? t('header.listView') : t('header.boardView')}
        >
          {view.kind === 'kanban' ? <List className="size-4" /> : <Columns3 className="size-4" />}
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted"
          onClick={() => {
            if (detailOpen) closeDetail()
            else dispatch(uiActions.setDetailOpen(true))
          }}
          title={t('header.toggleDetails')}
          disabled={!selectedId}
        >
          <PanelRight className="size-[17px]" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted" title={t('header.more')}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8}>
            <DropdownMenuItem onSelect={() => void syncNow()}>
              <RefreshCw className="size-3.5" /> {t('header.syncNow')}
              <DropdownMenuShortcut>⇧⌘R</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => dispatch(uiActions.setSettingsOpen(true))}>
              <Settings2 className="size-3.5" /> {t('header.settings')}
              <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-danger"
              disabled={!selectedId}
              onSelect={() => {
                if (detailOpen) closeDetail()
                else if (selectedId) dispatch(uiActions.selectTask(null))
              }}
            >
              <Trash2 className="size-3.5" /> {t('header.clearSelection')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
