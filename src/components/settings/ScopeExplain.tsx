/**
 * Stage 61 — plain-language explanation of every settings scope. Rendered
 * inside the clickable ScopeBadge popover (and covered by registry tests).
 */
import { useT } from '@/i18n'
import { SCOPE_EXPLAIN_MESSAGES, type SettingScope } from './registry'

function ExplainRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2 border-t border-line/70 py-1.5 first:border-t-0 first:pt-0 last:pb-0">
      <span className="text-caption uppercase tracking-[0.05em] text-muted">{label}</span>
      <span className="text-caption leading-relaxed text-soft">{value}</span>
    </div>
  )
}

export function ScopeExplain({
  scope,
  source,
  title,
}: {
  scope: SettingScope
  /** when set (e.g. host default / project override), shown as the live source */
  source?: string
  title: string
}) {
  const { t } = useT()
  const keys = SCOPE_EXPLAIN_MESSAGES[scope]
  return (
    <div className="space-y-2">
      <div>
        <div className="text-meta font-semibold">{title}</div>
        <div className="text-caption text-muted">{t('settings.scopeExplainHint')}</div>
      </div>
      <div className="rounded-lg border border-line bg-hover/40 px-2.5 py-1">
        <ExplainRow label={t('settings.scopeWhere')} value={t(keys.where)} />
        <ExplainRow label={t('settings.scopeSync')} value={t(keys.sync)} />
        <ExplainRow label={t('settings.scopeSource')} value={t(keys.source)} />
      </div>
      {source ? (
        <div className="rounded-md bg-accent-soft px-2.5 py-1.5 text-caption leading-relaxed text-accent">
          {t('settings.scopeCurrentSource', { source })}
        </div>
      ) : null}
    </div>
  )
}
