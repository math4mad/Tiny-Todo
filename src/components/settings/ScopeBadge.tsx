import { useT, type MessageKey } from '@/i18n'
import { cn } from '@/lib/utils'
import type { SettingScope } from './registry'

const SCOPE_META: Record<SettingScope, { key: MessageKey; className: string }> = {
  device: { key: 'settings.scope.device', className: 'border-line text-muted' },
  sync: { key: 'settings.scope.sync', className: 'border-accent/30 text-accent' },
  host: { key: 'settings.scope.host', className: 'border-warning/30 text-warning' },
  mixed: { key: 'settings.scope.mixed', className: 'border-line text-soft' },
  none: { key: 'settings.scope.none', className: 'border-line text-muted' },
}

/** 统一的作用域徽标，避免每个面板各写一套文案。 */
export function ScopeBadge({
  scope,
  className,
}: {
  scope: SettingScope
  className?: string
}) {
  const { t } = useT()
  const meta = SCOPE_META[scope]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border bg-hover/50 px-1.5 py-0.5 text-[9.5px] leading-none',
        meta.className,
        className,
      )}
    >
      {t(meta.key)}
    </span>
  )
}
