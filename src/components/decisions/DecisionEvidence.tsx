// Stage 77 — 待决卡片上的一行证据摘要（元数据，不含输出正文）。
import { FlaskConical, GitBranch, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { evidenceCounts } from '@/shared/decisions'
import { formatFailureLine } from '@/shared/review'
import type { RunVerification } from '@/shared/types'

export function DecisionEvidence({ evidence }: { evidence: RunVerification | null }) {
  const { t } = useT()
  const counts = evidenceCounts(evidence)
  if (!evidence) {
    return <span className="text-caption text-muted">{t('decisions.evidence.none')}</span>
  }
  const failures = evidence.failures ?? []
  const firstFailure = failures[0]
  const failedCount = Math.max(failures.length, evidence.tests?.failed ?? 0)

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
      {counts.commands > 0 ? (
        <span className="inline-flex items-center gap-1">
          <Terminal className="size-3" />
          {t('decisions.evidence.commands', { n: counts.commands })}
          {counts.failedCommands > 0 ? (
            <span className="rounded bg-danger/10 px-1 text-danger">
              {t('decisions.evidence.failed', { n: counts.failedCommands })}
            </span>
          ) : null}
        </span>
      ) : null}
      {evidence.tests ? (
        <span className="inline-flex items-center gap-1">
          <FlaskConical className="size-3" />
          {t('decisions.evidence.tests', {
            passed: String(evidence.tests.passed ?? '?'),
            total: String(evidence.tests.total ?? '?'),
            failed: String(evidence.tests.failed ?? 0),
          })}
        </span>
      ) : failedCount > 0 ? (
        <span className="inline-flex items-center gap-1">
          <FlaskConical className="size-3" />
          {t('decisions.evidence.failures', { n: failedCount })}
        </span>
      ) : null}
      {firstFailure ? (
        <span
          className="inline-flex min-w-0 max-w-full items-center gap-1"
          title={formatFailureLine(firstFailure)}
        >
          <span className="truncate">· {formatFailureLine(firstFailure)}</span>
        </span>
      ) : null}
      {counts.diff ? (
        <span className="inline-flex items-center gap-1">
          <GitBranch className="size-3" />
          {t('decisions.evidence.diff', {
            files: String(evidence.diff?.files ?? 0),
            insertions: String(evidence.diff?.insertions ?? 0),
            deletions: String(evidence.diff?.deletions ?? 0),
          })}
        </span>
      ) : null}
      <span
        className={cn(
          'rounded px-1.5 py-px text-caption',
          evidence.source === 'agent' || evidence.source === 'run'
            ? 'bg-accent-soft text-accent'
            : 'bg-hover text-muted',
        )}
      >
        {t(`review.source.${evidence.source}`)}
      </span>
      {evidence.manifest ? (
        <span
          className="rounded bg-info/10 px-1.5 py-px text-caption font-medium text-info"
          title={evidence.manifest.capturedAt}
        >
          {t('review.manifest.badge')}
        </span>
      ) : null}
    </div>
  )
}
