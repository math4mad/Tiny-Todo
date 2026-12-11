import { Bot, BookOpen, Columns3, Folder, Layers, LayoutGrid, Link2, MessagesSquare, Plug, Sparkles, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { DockAgent } from './DockAgent'

interface DockItem {
  id: string
  label: string
  icon: LucideIcon
  active?: boolean
  reserved?: boolean
  onClick: () => void
}

/** Floating app dock. Stage 2 wires the board, Stage 5 skills, Stage 6 links. */
export function Dock() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const agentsTab = useAppSelector((state) => state.ui.agentsTab)

  const reserved = (kind: 'url' | 'folder' | 'book' | 'more') => () =>
    dispatch(uiActions.showToast({ message: t('dock.comingSoon', { kind: t(`dock.${kind}`) }) }))

  const items: DockItem[] = [
    {
      id: 'board',
      label: t('view.kanban'),
      icon: Columns3,
      active: view.kind === 'kanban',
      onClick: () => dispatch(uiActions.setView({ kind: 'kanban' })),
    },
    {
      id: 'blackboard',
      label: t('view.blackboard'),
      icon: Layers,
      active: view.kind === 'blackboard',
      onClick: () => dispatch(uiActions.setView({ kind: 'blackboard' })),
    },
    {
      id: 'rooms',
      label: t('view.rooms'),
      icon: MessagesSquare,
      active: view.kind === 'rooms',
      onClick: () => dispatch(uiActions.setView({ kind: 'rooms' })),
    },
    {
      id: 'skills',
      label: t('dock.skills'),
      icon: Sparkles,
      active: view.kind === 'skills',
      onClick: () => dispatch(uiActions.setView({ kind: 'skills' })),
    },
    {
      id: 'links',
      label: t('dock.url'),
      icon: Link2,
      active: view.kind === 'links',
      onClick: () => dispatch(uiActions.setView({ kind: 'links' })),
    },
    {
      id: 'agents',
      label: t('dock.agents'),
      icon: Bot,
      active: view.kind === 'agents' && agentsTab !== 'mcp',
      onClick: () => {
        dispatch(uiActions.setAgentsTab('agents'))
        dispatch(uiActions.setView({ kind: 'agents' }))
      },
    },
    {
      id: 'mcp',
      label: t('dock.mcp'),
      icon: Plug,
      active: view.kind === 'agents' && agentsTab === 'mcp',
      onClick: () => {
        dispatch(uiActions.setAgentsTab('mcp'))
        dispatch(uiActions.setView({ kind: 'agents' }))
      },
    },
    {
      id: 'folders',
      label: t('dock.folder'),
      icon: Folder,
      reserved: true,
      onClick: reserved('folder'),
    },
    {
      id: 'books',
      label: t('dock.book'),
      icon: BookOpen,
      reserved: true,
      onClick: reserved('book'),
    },
    {
      id: 'more',
      label: t('dock.more'),
      icon: LayoutGrid,
      reserved: true,
      onClick: reserved('more'),
    },
  ]

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center">
      <nav
        aria-label={t('dock.label')}
        className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-white/[0.12] bg-[color-mix(in_oklab,var(--panel)_82%,transparent)] p-1.5 shadow-[0_10px_36px_hsl(var(--shadow-color)/0.18),0_1px_2px_hsl(var(--shadow-color)/0.08),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-2xl"
      >
        <DockAgent />
        <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line/70" />
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-current={item.active ? 'page' : undefined}
            onClick={item.onClick}
            className={cn(
              'relative flex size-[34px] items-center justify-center rounded-lg transition-[background-color,color,transform,box-shadow] duration-150 active:scale-95',
              item.active
                ? 'bg-accent text-accent-fg shadow-[0_2px_7px_color-mix(in_oklab,var(--accent)_35%,transparent),inset_0_1px_0_rgba(255,255,255,0.22)]'
                : 'text-soft hover:bg-hover hover:text-fg',
              item.reserved && !item.active && 'text-muted/70',
            )}
          >
            <item.icon className="size-[17px]" />
            {item.reserved ? (
              <span className="absolute right-1 top-1 size-1 rounded-full bg-accent/50" />
            ) : null}
          </button>
        ))}
      </nav>
    </div>
  )
}