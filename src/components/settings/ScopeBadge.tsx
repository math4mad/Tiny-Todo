import { Info } from 'lucide-react'
import { useT, type MessageKey } from '@/i18n'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import type { SettingScope } from './registry'
import { ScopeExplain } from './ScopeExplain'

const SCOPE_META: Record<SettingScope, { key: MessageKey; className: string }> = {
  device: { key: 'settings.scope.device', className: 'border-line text-muted hover:text-fg' },
  sync: { key: 'settings.scope.sync', className: 'border-accent/30 text-accent hover:bg-accent-soft' },
  host: { key: 'settings.scope.host', className: 'border-warning/35 text-warning hover:bg-warning/10' },
  mixed: {
    key: 'settings.scope.mixed',
    className: 'border-warning/30 bg-warning/10 text-warning hover:bg-warning/15',
  },
  none: { key: 'settings.scope.none', className: 'border-dashed border-line text-muted/70 hover:text-fg' },
}

/**
 * Stage 61 — a scope badge that is also the explanation trigger: clicking it
 * opens a popover answering where the setting lives, whether it syncs and
 * what overrides it. Keyboard: Tab reaches it, Enter/Space opens, Esc closes.
 */
export function ScopeBadge({
  scope,
  className,
  source,
}: {
  scope: SettingScope
  className?: string
  /** live source override shown inside the popover (e.g. project override / host default) */
  source?: string
}) {
  const { t } = useT()
  const meta = SCOPE_META[scope]
  const label = t(meta.key)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={`${label} — ${t('settings.scopeExplain')}`}
          aria-label={`${label} — ${t('settings.scopeExplain')}`}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-full border bg-hover/50 px-1.5 py-0.5 text-[9.5px] leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30',
            meta.className,
            className,
          )}
        >
          {label}
          <Info className="size-2.5 opacity-65" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-72 p-3">
        <ScopeExplain scope={scope} source={source} title={label} />
      </PopoverContent>
    </Popover>
  )
}
