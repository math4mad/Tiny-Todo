// Stage 78 — M2 delta-first UI: badge + compact list of changes since baseline.
import { History } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT, type MessageKey, type TranslateFn } from '@/i18n'
import { formatDateTime } from '@/shared/dates'
import type { DeltaChange, TaskDelta } from '@/shared/deltaReview'

function gradeLabel(value: string | undefined, t: TranslateFn): string {
  if (!value) return '—'
  const key = `review.grade.${value}` as MessageKey
  return t(key)
}

function changeText(change: DeltaChange, t: TranslateFn): string {
  const count = change.count ?? 0
  switch (change.kind) {
    case 'new-runs':
      return t('delta.change.newRuns', { n: count, status: change.to ?? '' })
    case 'new-evidence':
      return t('delta.change.newEvidence')
    case 'tests-changed':
      return t('delta.change.testsChanged', { from: change.from ?? '—', to: change.to ?? '—' })
    case 'diff-changed':
      return t('delta.change.diffChanged', { from: change.from ?? '—', to: change.to ?? '—' })
    case 'grade-changed':
      return t('delta.change.gradeChanged', {
        from: gradeLabel(change.from, t),
        to: gradeLabel(change.to, t),
      })
    case 'checklist-changed':
      return t('delta.change.checklistChanged', { from: change.from ?? '—', to: change.to ?? '—' })
    case 'required-changed':
      return t('delta.change.requiredChanged', { from: change.from ?? '—', to: change.to ?? '—' })
    case 'commit-changed':
      return t('delta.change.commitChanged', { to: change.to ?? '—' })
    case 'card-edited':
      return t('delta.change.cardEdited')
    case 'proposal-tasks-added':
      return t('delta.change.proposalTasksAdded', { n: count })
    case 'proposal-tasks-completed':
      return t('delta.change.proposalTasksCompleted', { n: count })
    case 'proposal-children-added':
      return t('delta.change.proposalChildrenAdded', { n: count })
    default:
      return t('delta.change.unknown')
  }
}

/** Small inline badge on a decision card / task header. */
export function DeltaBadge({ delta, className }: { delta: TaskDelta; className?: string }) {
  const { t } = useT()
  if (!delta.baselineAt || delta.changes.length === 0) return null
  return (
    <span
      title={t('delta.since', { date: delta.baselineAt })}
      className={cn(
        'inline-flex items-center gap-1 rounded bg-info/10 px-1.5 py-px text-caption font-medium text-info',
        className,
      )}
    >
      <History className="size-3" />
      {t('delta.badge', { n: delta.changes.length })}
    </span>
  )
}

/** Full list, used inside the readiness pack and task detail. */
export function DeltaChangeList({ delta }: { delta: TaskDelta }) {
  const { t, lang } = useT()
  if (!delta.baselineAt) return null
  return (
    <div>
      <div className="text-caption text-muted">
        {t('delta.since', { date: formatDateTime(delta.baselineAt, lang) })}
      </div>
      {delta.changes.length === 0 ? (
        <p className="mt-0.5 text-caption text-muted">{t('readiness.delta.empty')}</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {delta.changes.map((change, index) => (
            <li key={`${change.kind}-${index}`} className="flex items-start gap-1.5 text-caption leading-snug">
              <span className="mt-[5px] size-1 shrink-0 rounded-full bg-info" />
              <span className="min-w-0 break-words text-soft">{changeText(change, t)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
