import type { LucideIcon } from 'lucide-react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

/**
 * One empty state for the whole app.
 *
 * Before this, every panel invented its own: a tile here, a bare paragraph
 * there, three different paddings, and — most of the time — no way out. The
 * rule now is a title, one line of explanation, and a primary action that does
 * something about the emptiness. `action` is the point of the component; an
 * empty state without one is a dead end.
 */
export interface EmptyStateAction {
  label: string
  onClick: () => void
  icon?: LucideIcon
  disabled?: boolean
  /** The action is in flight: swap the icon for a spinner and stay disabled. */
  busy?: boolean
  title?: string
}

export interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  body?: string
  action?: EmptyStateAction
  /** Muted footnote under the action, for a shortcut or a caveat. */
  help?: string
  /**
   * Inset variant for narrow surfaces (a sidebar, a thread column): no big
   * tile, tighter spacing. The page variant is the default.
   */
  compact?: boolean
  className?: string
}

export function EmptyState({ icon: Icon, title, body, action, help, compact = false, className }: EmptyStateProps) {
  const ActionIcon = action?.icon
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-1.5 px-6 py-8' : 'px-6 pb-10 pt-24',
        className,
      )}
    >
      {Icon ? (
        compact ? (
          <Icon className="size-6 text-muted/50" />
        ) : (
          <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-hover/80 text-muted">
            <Icon className="size-6" />
          </div>
        )
      ) : null}

      <div className={cn('font-semibold tracking-tight', compact ? 'text-[12px] font-medium' : 'text-[15px]')}>
        {title}
      </div>
      {body ? (
        <p className={cn('mt-1 max-w-[300px] leading-relaxed text-muted', compact ? 'text-[11px]' : 'text-[12.5px]')}>
          {body}
        </p>
      ) : null}

      {action ? (
        <Button
          size="sm"
          className="mt-3"
          disabled={action.disabled || action.busy}
          title={action.title}
          onClick={action.onClick}
        >
          {action.busy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : ActionIcon ? (
            <ActionIcon className="size-3.5" />
          ) : null}
          {action.label}
        </Button>
      ) : null}

      {help ? <p className="mt-2 text-[11px] text-muted/70">{help}</p> : null}
    </div>
  )
}
