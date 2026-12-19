import { FlaskConical } from 'lucide-react'
import { useT } from '@/i18n'
import { formatFailureLine } from '@/shared/review'
import type { RunVerification } from '@/shared/types'

/** P0 — compact list of failed-test locators from RunVerification.failures[]. */
export function ReviewFailures({ verification }: { verification: RunVerification | null | undefined }) {
  const { t } = useT()
  const failures = verification?.failures ?? []
  if (failures.length === 0) return null
  const failed = Math.max(failures.length, verification?.tests?.failed ?? 0)
  const more = Math.max(0, failed - failures.length)
  return (
    <div className="mt-1.5 space-y-1 text-caption leading-snug">
      <div className="flex items-center gap-1.5 text-muted">
        <FlaskConical className="size-3 shrink-0" />
        <span className="font-medium">{t('review.failuresTitle')}</span>
        <span>· {t('review.failuresCount', { n: failed })}</span>
      </div>
      <ul className="space-y-0.5">
        {failures.map((failure, index) => (
          <li key={`${failure.name}-${index}`} className="break-words font-mono text-fg">
            {formatFailureLine(failure)}
          </li>
        ))}
      </ul>
      {more > 0 ? <div className="text-muted">{t('review.failureMore', { n: more })}</div> : null}
    </div>
  )
}
