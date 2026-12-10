import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  Archive,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Hash,
  Inbox,
  Layers,
  LayoutDashboard,
  Loader2,
  Moon,
  Plus,
  Link2,
  Columns3,
  Settings2,
  RefreshCw,
  Star,
  Trash2,
  Pencil,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE, SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { selectAreas, selectCounts, selectProjects, selectTags, selectView } from '@/store/selectors'
import { syncNow } from '@/lib/sync'
import { setProjectSuspended } from '@/lib/projectSuspend'
import { projectUri } from '@/shared/uri'
import type { Project } from '@/shared/types'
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

const PRIMARY: { kind: ViewKind; icon: typeof Inbox; key: string }[] = [
  { kind: 'inbox', icon: Inbox, key: '1' },
  { kind: 'today', icon: Star, key: '2' },
  { kind: 'upcoming', icon: CalendarDays, key: '3' },
  { kind: 'anytime', icon: Layers, key: '4' },
  { kind: 'someday', icon: Archive, key: '5' },
  { kind: 'logbook', icon: BookOpen, key: '6' },
  { kind: 'kanban', icon: Columns3, key: '7' },
  { kind: 'blackboard', icon: LayoutDashboard, key: '' },
]

const NAV_TINT: Partial<Record<ViewKind, string>> = {
  inbox: 'var(--muted)',
  today: 'var(--warning)',
  upcoming: 'var(--info)',
  anytime: 'var(--accent)',
  someday: 'var(--muted)',
  logbook: 'var(--muted)',
  kanban: 'var(--accent)',
  blackboard: 'var(--info)',
}

function NavButton({
  active,
  label,
  count,
  danger,
  icon: Icon,
  trailing,
  onClick,
  indent = false,
  dotColor,
  viewKind,
  muted = false,
}: {
  active: boolean
  label: string
  count?: number
  danger?: boolean
  icon?: typeof Inbox
  trailing?: React.ReactNode
  onClick: () => void
  indent?: boolean
  dotColor?: string
  viewKind?: ViewKind
  muted?: boolean
}) {
  const tint = viewKind ? NAV_TINT[viewKind] : undefined
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group relative flex h-[31px] w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-[13px] transition-colors duration-150',
        active ? 'font-medium text-fg' : 'text-soft hover:bg-hover hover:text-fg',
        indent && 'pl-[29px]',
        muted && 'text-muted/85',
      )}
    >
      {active ? (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-sm bg-accent-soft ring-1 ring-inset ring-accent/[0.07]"
          transition={{ type: 'spring', stiffness: 520, damping: 38 }}
        />
      ) : null}
      <span className="relative flex min-w-0 items-center gap-2.5 truncate">
        {dotColor ? (
          <span
            className="ml-[3px] size-[7px] shrink-0 rounded-full shadow-[0_0_0_2px_color-mix(in_oklab,var(--sidebar)_72%,transparent)]"
            style={{ backgroundColor: dotColor }}
          />
        ) : Icon ? (
          <Icon
            className={cn('size-[16px] shrink-0 transition-opacity', !active && 'opacity-75 group-hover:opacity-100')}
            style={tint ? { color: tint, fill: viewKind === 'today' ? tint : 'none' } : undefined}
          />
        ) : null}
        <span className="truncate">{label}</span>
      </span>
      <span className="relative ml-auto flex items-center gap-1.5">
        {trailing}
        {count ? (
          <span
            className={cn(
              'min-w-[15px] text-right text-[11px] tabular-nums',
              danger ? 'font-semibold text-danger' : active ? 'font-medium text-accent' : 'text-muted/85',
            )}
          >
            {count}
          </span>
        ) : null}
      </span>
    </button>
  )
}

/** 收起态侧边栏里的图标按钮：只显示图标，名称走 title。 */
function RailButton({
  active,
  label,
  icon: Icon,
  viewKind,
  onClick,
}: {
  active: boolean
  label: string
  icon?: typeof Inbox
  viewKind?: ViewKind
  onClick: () => void
}) {
  const tint = viewKind ? NAV_TINT[viewKind] : undefined
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        'flex h-8 w-full items-center justify-center rounded-md transition-colors',
        active ? 'bg-accent-soft text-accent' : 'text-soft hover:bg-hover hover:text-fg',
      )}
    >
      {Icon ? (
        <Icon
          className="size-[17px]"
          style={tint && !active ? { color: tint, fill: viewKind === 'today' ? tint : 'none' } : undefined}
        />
      ) : null}
    </button>
  )
}

function SectionHeader({
  title,
  addLabel,
  onAdd,
  collapsed,
  onToggle,
}: {
  title: string
  addLabel?: string
  onAdd?: () => void
  /** pass both to make the header itself a collapse toggle */
  collapsed?: boolean
  onToggle?: () => void
}) {
  return (
    <div className="mb-1 flex h-6 items-center justify-between px-2.5">
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex min-w-0 items-center gap-1 rounded text-muted/75 transition-colors hover:text-fg"
        >
          <ChevronRight
            className={cn('size-3 shrink-0 transition-transform', !collapsed && 'rotate-90')}
          />
          <span className={SECTION_LABEL}>{title}</span>
        </button>
      ) : (
        <span className={cn(SECTION_LABEL, 'text-muted/75')}>{title}</span>
      )}
      {onAdd ? (
        <button
          type="button"
          onClick={onAdd}
          className="rounded p-0.5 text-muted opacity-0 transition-[color,background-color,opacity] hover:bg-hover hover:text-fg group-hover/section:opacity-100"
          aria-label={addLabel ?? title}
        >
          <Plus className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

function ProjectNavRow({
  project,
  count,
  active,
  indent = false,
  onEdit,
}: {
  project: Project
  count: number
  active: boolean
  indent?: boolean
  onEdit: () => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const suspended = Boolean(project.suspendedAt)

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div>
          <NavButton
            active={active}
            label={project.title}
            count={count}
            dotColor={suspended ? undefined : project.color}
            indent={indent}
            icon={suspended ? Moon : undefined}
            muted={suspended}
            onClick={() => dispatch(uiActions.setView({ kind: 'project', id: project.id }))}
          />
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
          <ContextMenu.Item
            className={MENU_ITEM}
            onSelect={() => {
              void navigator.clipboard.writeText(projectUri(project))
              dispatch(
                uiActions.showToast({ message: t('project.linkCopied', { uri: projectUri(project) }) }),
              )
            }}
          >
            <Link2 className="size-3.5 text-muted" /> {t('project.copyLink')}
          </ContextMenu.Item>
          <ContextMenu.Item className={MENU_ITEM} onSelect={onEdit}>
            <Pencil className="size-3.5 text-muted" /> {t('sidebar.editProject')}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={MENU_ITEM}
            onSelect={() => setProjectSuspended(project.id, !suspended)}
          >
            <Moon className="size-3.5 text-muted" />
            {suspended ? t('project.resume') : t('project.suspend')}
          </ContextMenu.Item>
          <ContextMenu.Item
            className={MENU_ITEM_DANGER}
            onSelect={() => dispatch(entitiesActions.projectDeleted(project.id))}
          >
            <Trash2 className="size-3.5" /> {t('sidebar.deleteProject')}
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

function SyncFooter() {
  const { t } = useT()
  const sync = useAppSelector((state) => state.sync)
  const dispatch = useAppDispatch()
  const Icon = sync.status === 'error' ? CloudOff : sync.status === 'saving' ? Loader2 : Cloud
  const label =
    sync.status === 'booting'
      ? t('sync.waking')
      : sync.status === 'saving'
        ? t('sync.saving')
        : sync.mode === 'local'
          ? t('sync.local')
          : t('sync.browser')

  return (
    <div className="flex items-center gap-1 px-2 pb-2">
      <button
        type="button"
        onClick={() => dispatch(uiActions.setSettingsOpen(true))}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-muted transition-colors hover:bg-hover hover:text-fg"
        title={sync.error ?? sync.path ?? label}
      >
        <Icon className={cn('size-3.5 shrink-0', sync.status === 'saving' && 'animate-spin', sync.status === 'error' && 'text-danger')} />
        <span className="truncate">{label}</span>
                <span
                  className={cn(
                    'ml-auto size-1.5 shrink-0 rounded-full',
                    sync.status === 'error' ? 'bg-danger' : sync.status === 'saving' ? 'bg-warning' : 'bg-success',
                  )}
                />
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted"
        onClick={() => void syncNow()}
        title={t('sync.now')}
      >
        <RefreshCw className="size-3.5" />
      </Button>
    </div>
  )
}

export function Sidebar() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const areas = useAppSelector(selectAreas)
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [rail, setRail] = useState(false)
  const [dialog, setDialog] = useState<{ kind: LibraryItemKind; editingId: string | null } | null>(null)
  // Stage 33 — “Add” opens the project initialiser, not just a name dialog.
  const [initOpen, setInitOpen] = useState(false)
  const suspendedProjects = projects.filter((project) => Boolean(project.suspendedAt))
  // Stage 29 — the to-do views moved below projects and start collapsed; the
  // tag list gets a collapse toggle too, so a long tag list stops pushing the
  // footer off screen.
  const [todoCollapsed, setTodoCollapsed] = useState(true)
  const [tagsCollapsed, setTagsCollapsed] = useState(false)

  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id

  /** Sidebar badge for a to-do view (the board shows the whole open pool). */
  const viewCount = (kind: ViewKind): number | undefined => {
    switch (kind) {
      case 'inbox':
        return counts.inbox
      case 'today':
        return counts.today
      case 'upcoming':
        return counts.upcoming
      case 'anytime':
        return counts.anytime
      case 'someday':
        return counts.someday
      case 'kanban':
        return counts.open
      default:
        return undefined
    }
  }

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
        <div className="group/section">
          <SectionHeader title={t('sidebar.areas')} addLabel={t('sidebar.add', { name: t('sidebar.areas') })} onAdd={() => setDialog({ kind: 'area', editingId: null })} />
          <div className="space-y-px">
            {areas.map((area) => {
              const areaProjects = projects.filter((project) => project.areaId === area.id)
              const isCollapsed = collapsed[area.id] ?? false
              return (
                <div key={area.id}>
                  <ContextMenu.Root>
                    <ContextMenu.Trigger asChild>
                      <div className="group/area relative">
                        <NavButton
                          active={active('area', area.id)}
                          label={area.title}
                          count={counts.areas[area.id]}
                          onClick={() => dispatch(uiActions.setView({ kind: 'area', id: area.id }))}
                          trailing={
                            <span
                              role="button"
                              tabIndex={-1}
                              onClick={(event) => {
                                event.stopPropagation()
                                setCollapsed((state) => ({ ...state, [area.id]: !isCollapsed }))
                              }}
                              className="rounded p-0.5 text-muted opacity-0 transition-opacity hover:text-fg group-hover/area:opacity-100"
                              aria-label={isCollapsed ? t('sidebar.expandArea') : t('sidebar.collapseArea')}
                            >
                              <ChevronRight className={cn('size-3 transition-transform duration-200', !isCollapsed && 'rotate-90')} />
                            </span>
                          }
                        />
                      </div>
                    </ContextMenu.Trigger>
                    <ContextMenu.Portal>
                      <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
                        <ContextMenu.Item
                          className={MENU_ITEM}
                          onSelect={() => setDialog({ kind: 'area', editingId: area.id })}
                        >
                          <Pencil className="size-3.5 text-muted" /> {t('sidebar.editArea')}
                        </ContextMenu.Item>
                        <ContextMenu.Item
                          className={MENU_ITEM_DANGER}
                          onSelect={() => dispatch(entitiesActions.areaDeleted(area.id))}
                        >
                          <Trash2 className="size-3.5" /> {t('sidebar.deleteArea')}
                        </ContextMenu.Item>
                      </ContextMenu.Content>
                    </ContextMenu.Portal>
                  </ContextMenu.Root>
                  <AnimatePresence initial={false}>
                    {!isCollapsed ? (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }}
                        className="overflow-hidden"
                      >
                        {areaProjects
                          .filter((project) => !project.suspendedAt)
                          .map((project) => (
                            <ProjectNavRow
                              key={project.id}
                              project={project}
                              count={counts.projects[project.id]}
                              active={active('project', project.id)}
                              indent
                              onEdit={() => setDialog({ kind: 'project', editingId: project.id })}
                            />
                          ))}
                        {areaProjects.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => setDialog({ kind: 'project', editingId: null })}
                            className="ml-7 flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
                          >
                            <Plus className="size-3" /> {t('sidebar.project')}
                          </button>
                        ) : null}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </div>

        <div className="group/section mt-5">
          <div className="mb-1 flex h-6 items-center justify-between px-2.5">
            <span className={cn(SECTION_LABEL, 'text-muted/75')}>{t('sidebar.projects')}</span>
            {/* Stage 33 — a real button: adding a project now initialises its folder. */}
            <button
              type="button"
              onClick={() => setInitOpen(true)}
              className="flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-[2px] text-[11px] font-medium text-accent transition-colors hover:bg-accent/15"
              title={t('init.title')}
            >
              <Plus className="size-3" />
              {t('sidebar.projectAdd')}
            </button>
          </div>
          <div className="space-y-px">
            {projects
              .filter((project) => !project.areaId && !project.suspendedAt)
              .map((project) => (
                <ProjectNavRow
                  key={project.id}
                  project={project}
                  count={counts.projects[project.id]}
                  active={active('project', project.id)}
                  onEdit={() => setDialog({ kind: 'project', editingId: project.id })}
                />
              ))}
            {projects.filter((project) => !project.areaId).length === 0 ? (
              <button
                type="button"
                onClick={() => setDialog({ kind: 'project', editingId: null })}
                className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
              >
                <Plus className="size-3" /> {t('sidebar.newProject')}
              </button>
            ) : null}
          </div>
        </div>

        {!rail ? (
          <div className="group/section mt-5">
            <SectionHeader
              title={t('sidebar.todo')}
              collapsed={todoCollapsed}
              onToggle={() => setTodoCollapsed((value) => !value)}
            />
            {todoCollapsed ? null : (
              <div className="space-y-px">
                {PRIMARY.map((item) => (
                  <NavButton
                    key={item.kind}
                    viewKind={item.kind}
                    active={active(item.kind)}
                    label={t(`view.${item.kind}`)}
                    icon={item.icon}
                    danger={item.kind === 'today' && counts.overdue > 0}
                    count={viewCount(item.kind)}
                    onClick={() => dispatch(uiActions.setView({ kind: item.kind }))}
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}

        <div className="group/section mt-5">
          <SectionHeader
            title={t('sidebar.tags')}
            addLabel={t('sidebar.add', { name: t('sidebar.tags') })}
            onAdd={() => setDialog({ kind: 'tag', editingId: null })}
            collapsed={tagsCollapsed}
            onToggle={() => setTagsCollapsed((value) => !value)}
          />
          <div className={cn('space-y-px', tagsCollapsed && 'hidden')}>
            {tags.map((tag) => (
              <ContextMenu.Root key={tag.id}>
                <ContextMenu.Trigger asChild>
                  <div>
                    <NavButton
                      active={active('tag', tag.id)}
                      label={tag.title}
                      icon={Hash}
                      dotColor={tag.color}
                      count={counts.tags[tag.id]}
                      onClick={() => dispatch(uiActions.setView({ kind: 'tag', id: tag.id }))}
                    />
                  </div>
                </ContextMenu.Trigger>
                <ContextMenu.Portal>
                  <ContextMenu.Content className={cn(MENU_SURFACE, 'min-w-[180px]')}>
                    <ContextMenu.Item
                      className={MENU_ITEM}
                      onSelect={() => setDialog({ kind: 'tag', editingId: tag.id })}
                    >
                      <Pencil className="size-3.5 text-muted" /> {t('sidebar.editTag')}
                    </ContextMenu.Item>
                    <ContextMenu.Item
                      className={MENU_ITEM_DANGER}
                      onSelect={() => dispatch(entitiesActions.tagDeleted(tag.id))}
                    >
                      <Trash2 className="size-3.5" /> {t('sidebar.deleteTag')}
                    </ContextMenu.Item>
                  </ContextMenu.Content>
                </ContextMenu.Portal>
              </ContextMenu.Root>
            ))}
            {tags.length === 0 ? (
              <button
                type="button"
                onClick={() => setDialog({ kind: 'tag', editingId: null })}
                className="flex h-[26px] items-center gap-1 rounded-md px-2 text-[12px] text-muted/70 transition-colors hover:text-fg"
              >
                <Plus className="size-3" /> {t('sidebar.newTag')}
              </button>
            ) : null}
          </div>
        </div>

        {/* Stage 28 — dormant projects: still openable, just not scanned. */}
        {suspendedProjects.length > 0 ? (
          <div className="group/section mt-5">
            <SectionHeader title={t('sidebar.suspended')} />
            <div className="space-y-px">
              {suspendedProjects.map((project) => (
                <ProjectNavRow
                  key={project.id}
                  project={project}
                  count={counts.projects[project.id]}
                  active={active('project', project.id)}
                  indent
                  onEdit={() => setDialog({ kind: 'project', editingId: project.id })}
                />
              ))}
            </div>
          </div>
        ) : null}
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
