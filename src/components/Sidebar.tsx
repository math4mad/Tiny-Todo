import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Settings2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { selectView } from '@/store/selectors'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { LibraryItemDialog, type LibraryItemKind } from './LibraryItemDialog'
import { Kbd } from './bits'
import { useT } from '@/i18n'
import { ProjectInitDialog } from './ProjectInitDialog'
import { PRIMARY } from './sidebar/navItems'
import { RailButton, SyncFooter } from './sidebar/parts'
import { AreasSection } from './sidebar/AreasSection'
import { ProjectsSection } from './sidebar/ProjectsSection'
import { TodoViewsSection } from './sidebar/TodoViewsSection'
import { TagsSection } from './sidebar/TagsSection'
import { SuspendedSection } from './sidebar/SuspendedSection'

/**
 * The sidebar shell: logo/rail, the rail-only nav, and the four lists
 * (areas, projects, smart lists, tags) composed from `./sidebar/*`.
 */
export function Sidebar() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const [rail, setRail] = useState(false)
  const [dialog, setDialog] = useState<{ kind: LibraryItemKind; editingId: string | null } | null>(null)
  // Stage 33 — "Add" opens the project initialiser, not just a name dialog.
  const [initOpen, setInitOpen] = useState(false)
  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id
  const onDialog = (kind: LibraryItemKind, editingId: string | null) => setDialog({ kind, editingId })

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-line bg-sidebar transition-[width] duration-200',
        rail ? 'w-[64px]' : 'w-[248px]',
      )}
    >
      <div data-tiny-drag className="h-[42px] shrink-0" />

      <div
        data-tiny-drag
        className={cn('flex pt-0.5', rail ? 'flex-col items-center gap-2 px-2 pb-2' : 'items-center gap-2.5 px-3.5 pb-3.5')}
      >
        <div className="flex size-[28px] items-center justify-center rounded-sm bg-gradient-to-b from-[#55a0ff] to-[#2878e8] text-white shadow-[0_2px_6px_rgba(42,120,232,0.28),inset_0_1px_0_rgba(255,255,255,0.28)] ring-1 ring-black/[0.06]">
          <svg viewBox="0 0 20 20" className="size-[16px]" fill="none">
            <path d="M4.5 10.4 8 13.9 15.6 6.3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {rail ? (
          <button
            type="button"
            onClick={() => setRail(false)}
            className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
            title={t('sidebar.expandSidebar')}
            aria-label={t('sidebar.expandSidebar')}
          >
            <ChevronRight className="size-4" />
          </button>
        ) : (
          <>
            <span className="text-[15px] font-semibold tracking-[-0.025em]">Todo</span>
            <button
              type="button"
              onClick={() => dispatch(uiActions.setPaletteOpen(true))}
              className="ml-auto flex items-center gap-1 rounded-md px-1.5 py-1 text-muted transition-colors hover:bg-hover hover:text-fg"
              title={t('sidebar.commandPalette')}
            >
              <Kbd>⌘K</Kbd>
            </button>
            <button
              type="button"
              onClick={() => setRail(true)}
              className="flex items-center justify-center rounded-md p-1 text-muted transition-colors hover:bg-hover hover:text-fg"
              title={t('sidebar.collapseSidebar')}
              aria-label={t('sidebar.collapseSidebar')}
            >
              <ChevronLeft className="size-4" />
            </button>
          </>
        )}
      </div>

      {rail ? (
        <nav className="space-y-1 px-2">
          {PRIMARY.map((item) => (
            <RailButton
              key={item.kind}
              viewKind={item.kind}
              active={active(item.kind)}
              label={t(`view.${item.kind}`)}
              icon={item.icon}
              onClick={() => dispatch(uiActions.setView({ kind: item.kind }))}
            />
          ))}
        </nav>
      ) : null}

      {rail ? (
        <div className="mt-auto flex flex-col items-center gap-1 px-2 pb-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="text-muted" title={t('sidebar.new')}>
                <Plus className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'project', editingId: null })}>
                {t('sidebar.newProject')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'area', editingId: null })}>
                {t('sidebar.newArea')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'tag', editingId: null })}>
                {t('sidebar.newTag')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted"
            onClick={() => dispatch(uiActions.setSettingsOpen(true))}
            title={t('sidebar.settings')}
          >
            <Settings2 className="size-4" />
          </Button>
        </div>
      ) : (
        <>
      <div className="mx-5 my-2.5 h-px bg-line" />

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <AreasSection onDialog={onDialog} />

        <ProjectsSection onDialog={onDialog} onInit={() => setInitOpen(true)} />

        <TodoViewsSection />

        <TagsSection onDialog={onDialog} />

        <SuspendedSection onEdit={(id) => onDialog('project', id)} />
      </div>

      <div className="border-t border-line bg-sidebar/80 pt-1.5 backdrop-blur-xl">
        <div className="flex items-center gap-1 px-2.5 pb-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="flex-1 justify-start gap-2 text-muted">
                <Plus className="size-3.5" />
                {t('sidebar.new')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'project', editingId: null })}>
                {t('sidebar.newProject')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'area', editingId: null })}>
                {t('sidebar.newArea')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'tag', editingId: null })}>
                {t('sidebar.newTag')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted"
            onClick={() => dispatch(uiActions.setSettingsOpen(true))}
            title={t('sidebar.settings')}
          >
            <Settings2 className="size-4" />
          </Button>
        </div>
        <SyncFooter />
      </div>
        </>
      )}

      <ProjectInitDialog open={initOpen} onOpenChange={setInitOpen} />

      <LibraryItemDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        kind={dialog?.kind ?? 'project'}
        editingId={dialog?.editingId ?? null}
      />
    </aside>
  )
}
