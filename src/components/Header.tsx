import { ArrowLeft, ArrowRight, Plus, MoreHorizontal, PanelRight, Search, RefreshCw, Settings2, Trash2, Columns3, List } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectCanGoBack,
  selectCanGoForward,
  selectCounts,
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

  let subtitle = ''
  if (view.kind === 'today') {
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
      className="flex h-[62px] shrink-0 items-center gap-4 border-b border-line bg-bg/80 px-6 backdrop-blur-xl"
    >
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-[21px] font-bold leading-[1.15] tracking-[-0.035em]">{title}</h1>
          {/* Stage 31 — the project's agent seats, right beside its name. */}
          {view.kind === 'project' && view.id ? (
            <SeatBar projectId={view.id} compact withAutopilot />
          ) : null}
        </div>
        <p className="mt-0.5 truncate text-[11px] leading-tight text-muted">{subtitle}</p>
      </div>

      <div className="no-drag flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-8 rounded-lg text-muted disabled:opacity-30"
          disabled={!canGoBack}
          onClick={() => {
            if (!browserBack()) dispatch(routerActions.back())
          }}
          title={t('header.back')}
          aria-label={t('header.back')}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-8 rounded-lg text-muted disabled:opacity-30"
          disabled={!canGoForward}
          onClick={() => {
            if (!browserForward()) dispatch(routerActions.forward())
          }}
          title={t('header.forward')}
          aria-label={t('header.forward')}
        >
          <ArrowRight className="size-4" />
        </Button>
        <div className="relative mr-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-[15px] -translate-y-1/2 text-muted/65" />
          <Input
            id="todo-search"
            value={query}
            onChange={(event) => dispatch(uiActions.setSearch(event.target.value))}
            placeholder={t('header.search')}
            className="h-8 w-[158px] rounded-lg bg-hover/70 pl-8 text-[12px] shadow-none transition-[width,border-color,background-color] duration-200 focus:w-[210px] focus:border-accent/40 focus:bg-panel focus:ring-[3px] focus:ring-accent/10"
          />
        </div>

        <Button variant="ghost" size="icon-sm" className="size-8 rounded-lg text-muted" onClick={focusQuickAdd} title={t('header.newTodo')}>
          <Plus className="size-[17px]" />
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
