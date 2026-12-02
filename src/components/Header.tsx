import { Plus, MoreHorizontal, PanelRight, Search, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectCounts, selectProjectById, selectSearchQuery, selectView, selectViewTitle } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { focusQuickAdd } from './QuickAdd'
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
  const view = useAppSelector(selectView)
  const title = useAppSelector(selectViewTitle)
  const counts = useAppSelector(selectCounts)
  const query = useAppSelector(selectSearchQuery)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const selectedId = useAppSelector((state) => state.ui.selectedTaskId)
  const project = useAppSelector((state) => selectProjectById(state, view.kind === 'project' ? (view.id ?? null) : null))

  let subtitle = ''
  if (view.kind === 'today') {
    subtitle = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  } else if (view.kind === 'inbox') {
    subtitle = counts.inbox === 1 ? '1 to-do' : `${counts.inbox} to-dos`
  } else if (view.kind === 'upcoming') {
    subtitle = `${counts.upcoming} scheduled`
  } else if (view.kind === 'anytime') {
    subtitle = `${counts.anytime} to-dos`
  } else if (view.kind === 'someday') {
    subtitle = `${counts.someday} parked`
  } else if (view.kind === 'logbook') {
    subtitle = `${counts.logbook} completed`
  } else if (view.kind === 'project') {
    subtitle = project?.notes || `${counts.projects[view.id ?? ''] ?? 0} to-dos`
  } else if (view.kind === 'area') {
    subtitle = `${counts.areas[view.id ?? ''] ?? 0} to-dos`
  } else if (view.kind === 'tag') {
    subtitle = `${counts.tags[view.id ?? ''] ?? 0} tagged`
  }

  return (
    <header
      data-tiny-drag
      className="flex h-[54px] shrink-0 items-center gap-3 border-b border-line px-5"
    >
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[16px] font-semibold leading-tight tracking-[-0.015em]">{title}</h1>
        <p className="truncate text-[11px] leading-tight text-muted">{subtitle}</p>
      </div>

      <div className="no-drag flex items-center gap-1.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted/70" />
          <Input
            id="todo-search"
            value={query}
            onChange={(event) => dispatch(uiActions.setSearch(event.target.value))}
            placeholder="Search"
            className="h-7 w-[150px] border-transparent bg-hover/70 pl-7 text-[12px] focus:w-[200px] focus:border-accent/50 focus:bg-panel"
            style={{ transition: 'width 180ms ease, border-color 150ms ease, background-color 150ms ease' }}
          />
        </div>

        <Button variant="ghost" size="icon-sm" className="text-muted" onClick={focusQuickAdd} title="New to-do (⌘N)">
          <Plus className="size-4" />
        </Button>

        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted"
          onClick={() => dispatch(uiActions.setDetailOpen(!detailOpen))}
          title="Toggle details (⌘⇧D)"
          disabled={!selectedId}
        >
          <PanelRight className="size-4" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted" title="More">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8}>
            <DropdownMenuItem onSelect={() => void syncNow()}>
              <RefreshCw className="size-3.5" /> Sync now
              <DropdownMenuShortcut>⇧⌘R</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => dispatch(uiActions.setSettingsOpen(true))}>
              <Settings2 className="size-3.5" /> Settings…
              <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-danger"
              disabled={!selectedId}
              onSelect={() => {
                if (selectedId) dispatch(uiActions.selectTask(null))
              }}
            >
              <Trash2 className="size-3.5" /> Clear selection
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
