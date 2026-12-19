// Stage 80 — M9 run self-report display (state / doing / intent / next risks).
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/shared/dates'
import type { RunProgress, RunProgressState } from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'

const RUN_PROGRESS_TONE: Record<RunProgressState, string> = {
  exploring: 'bg-info/10 text-info',
  editing: 'bg-accent-soft text-accent',
  testing: 'bg-warning/15 text-warning',
  blocked: 'bg-danger/10 text-danger',
  finishing: 'bg-success/10 text-success',
}

export function RunProgressView({
  progress,
  compact = false,
}: {
  progress: RunProgress | null | undefined
  compact?: boolean
}) {
  const { t, lang } = useT()
  if (!progress) {
    return <p className="text-caption text-muted">{t('run.progress.none')}</p>
  }
  return (
    <div className={cn('space-y-1', compact && 'space-y-0.5')}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            'rounded px-1.5 py-px text-caption font-medium',
            RUN_PROGRESS_TONE[progress.state],
          )}
        >
          {t(`run.progress.state.${progress.state}` as MessageKey)}
        </span>
        <span className="text-caption text-muted">
          {t('run.progress.updated', { date: formatDateTime(progress.updatedAt, lang) })}
        </span>
      </div>
      {progress.doing ? (
        <p className="text-caption leading-relaxed text-soft">
          {t('run.progress.doing', { text: progress.doing })}
        </p>
      ) : null}
      {progress.intent ? (
        <p className="text-caption leading-relaxed text-muted">
          {t('run.progress.intent', { text: progress.intent })}
        </p>
      ) : null}
      {progress.nextRisks.length > 0 ? (
        <div className="text-caption text-muted">
          <span className="font-medium">{t('run.progress.risks')}</span>
          <ul className="mt-0.5 space-y-0.5">
            {progress.nextRisks.map((risk) => (
              <li key={risk} className="flex items-start gap-1.5 leading-snug">
                <span className="mt-[5px] size-1 shrink-0 rounded-full bg-warning" />
                <span className="min-w-0 break-words text-soft">{risk}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
