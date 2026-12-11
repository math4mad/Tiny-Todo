/**
 * The pieces every sidebar section is built from: the nav row, the rail button,
 * the collapsible section header, the project row and the sync footer.
 */
import { motion } from 'motion/react'
import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  ChevronRight,
  Cloud,
  CloudOff,
  Inbox,
  Link2,
  Loader2,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { MENU_ITEM, MENU_ITEM_DANGER, MENU_SURFACE, SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { syncNow } from '@/lib/sync'
import { setProjectSuspended } from '@/lib/projectSuspend'
import { projectUri } from '@/shared/uri'
import type { Project } from '@/shared/types'
import { Button } from '../ui/button'
import { useT } from '@/i18n'
import { NAV_TINT } from './navItems'

export function NavButton({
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
export function RailButton({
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

export function SectionHeader({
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

export function ProjectNavRow({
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

export function SyncFooter() {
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

