// Stage 77 — 人类信箱 P1：任务详情里的决议记录时间线。
import { useMemo } from 'react'
import { Check, RotateCcw, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppSelector } from '@/store/hooks'
import { selectResolutions } from '@/store/selectors'
import { formatDateTime } from '@/shared/dates'
import { resolutionsForTask } from '@/shared/resolutions'
import { evidenceCounts } from '@/shared/decisions'
import type { ResolutionRecord, Task } from '@/shared/types'
import type { MessageKey } from '@/i18n'
import { useT } from '@/i18n'

const RESOLUTION_KIND: Record<ResolutionRecord['kind'], MessageKey> = {
  'review-accept': 'resolution.kind.reviewAccept',
  'review-return': 'resolution.kind.reviewReturn',
  'proposal-close': 'resolution.kind.proposalClose',
  'divergence-accepted': 'resolution.kind.divergenceAccepted',
  'human-intervention': 'resolution.kind.humanIntervention',
  'consult-answered': 'resolution.kind.consultAnswered',
}

const GRADE_CLASS: Record<NonNullable<ResolutionRecord['grade']>, string> = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
}

export function ResolutionTimeline({ task }: { task: Task }) {
  const { t, lang } = useT()
  const resolutions = useAppSelector(selectResolutions)
  const records = useMemo(
    () => resolutionsForTask(resolutions, task.id),
    [resolutions, task.id],
  )
  if (records.length === 0) return null

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="flex items-center justify-between">
        <div className={SECTION_LABEL}>{t('resolution.title')}</div>
        <ShieldCheck className="size-3.5 text-muted" />
      </div>
      <ol className="mt-2 space-y-2">
        {records.map((record) => {
          const counts = evidenceCounts(record.evidence)
          const label = t(RESOLUTION_KIND[record.kind])
          return (
            <li
              key={record.id}
              className="rounded-lg border border-line/80 bg-panel/60 px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {record.kind === 'review-return' ? (
                  <RotateCcw className="size-3.5 text-warning" />
                ) : (
                  <Check className="size-3.5 text-accent" />
                )}
                <span className="text-meta font-medium text-fg">{label}</span>
                {record.grade ? (
                  <span
                    className={cn(
                      'rounded px-1.5 py-px text-caption font-medium',
                      GRADE_CLASS[record.grade],
                    )}
                  >
                    {t(`review.grade.${record.grade}`)}
                  </span>
                ) : null}
                {record.kind === 'proposal-close' && record.note ? (
                  <span className="rounded bg-hover px-1.5 py-px text-caption text-muted">
                    {record.note === 'archived'
                      ? t('resolution.proposalOutcome.archived')
                      : t('resolution.proposalOutcome.done')}
                  </span>
                ) : null}
                <time
                  className="ml-auto shrink-0 text-caption tabular-nums text-muted"
                  dateTime={record.decidedAt}
                >
                  {formatDateTime(record.decidedAt, lang)}
                </time>
              </div>
              {record.note && record.kind === 'review-return' ? (
                <p className="mt-1 text-caption leading-relaxed text-muted">
                  {t('resolution.returnNote', { note: record.note })}
                </p>
              ) : null}
              {record.kind === 'human-intervention' && record.intervention ? (
                <p className="mt-1 break-words text-caption leading-relaxed text-muted">
                  {t('resolution.interventionDetail', {
                    target: record.intervention.target,
                    intent: record.intervention.intent || record.note || '—',
                  })}
                </p>
              ) : null}
              {record.kind === 'divergence-accepted' && record.note ? (
                <p className="mt-1 break-words text-caption leading-relaxed text-muted">
                  {t('resolution.divergenceDetail', { id: record.note })}
                </p>
              ) : null}
              {record.kind === 'consult-answered' && record.note ? (
                <p className="mt-1 break-words text-caption leading-relaxed text-muted">
                  {t('resolution.consultAnswer', { note: record.note })}
                </p>
              ) : null}
              {record.kind !== 'proposal-close' ? (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
                  {counts.commands > 0 ? (
                    <span>
                      {t('decisions.evidence.commands', { n: counts.commands })}
                      {counts.failedCommands > 0
                        ? ` · ${t('decisions.evidence.failed', { n: counts.failedCommands })}`
                        : ''}
                    </span>
                  ) : null}
                  {record.evidence?.tests ? (
                    <span>
                      {t('decisions.evidence.tests', {
                        passed: String(record.evidence.tests.passed ?? '?'),
                        total: String(record.evidence.tests.total ?? '?'),
                        failed: String(record.evidence.tests.failed ?? 0),
                      })}
                    </span>
                  ) : null}
                  {counts.diff ? <span>{counts.diff}</span> : null}
                  {!record.evidence ? (
                    <span>{t('resolution.noEvidence')}</span>
                  ) : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
