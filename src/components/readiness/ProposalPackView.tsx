// Stage 78 — M1 Readiness Pack view for a proposal ready to close.
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useT, type MessageKey } from '@/i18n'
import { formatDateTime } from '@/shared/dates'
import { waitingLabel } from '@/shared/review'
import type { ProposalReadinessPack } from '@/shared/readiness'
import type { DoneGrade } from '@/shared/rubric'
import { DecisionEvidence } from '../decisions/DecisionEvidence'
import { DeltaBadge, DeltaChangeList } from './DeltaChanges'

const GRADE_TONE: Record<DoneGrade, string> = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
}

const RESOLUTION_KIND: Record<string, MessageKey> = {
  'review-accept': 'resolution.kind.reviewAccept',
  'review-return': 'resolution.kind.reviewReturn',
  'proposal-close': 'resolution.kind.proposalClose',
  'divergence-accepted': 'resolution.kind.divergenceAccepted',
  'human-intervention': 'resolution.kind.humanIntervention',
  'consult-answered': 'resolution.kind.consultAnswered',
}

export function ProposalPackView({
  pack,
  onOpenLink,
}: {
  pack: ProposalReadinessPack
  onOpenLink?: (uri: string) => void
}) {
  const { t, lang } = useT()
  return (
    <div className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5" data-readiness-pack={pack.proposalId}>
      <div className="rounded-lg bg-panel/60 px-2.5 py-2">
        <div className={cn(SECTION_LABEL, 'mb-1')}>{t('readiness.decision')}</div>
        <p className="text-caption leading-relaxed text-soft">
          {t('decisions.ask.proposalReady')}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted">
          <span>
            {t('proposal.progress', {
              done: pack.progress.done,
              total: pack.progress.total,
            })}
          </span>
          <span>{t('readiness.waiting', { age: waitingLabel(pack.waitingSince) })}</span>
          {pack.needsReview > 0 ? (
            <span className="text-warning">
              {t('readiness.proposal.reviewCount', { n: pack.needsReview })}
            </span>
          ) : null}
          {pack.failedRuns > 0 ? (
            <span className="text-danger">
              {t('readiness.proposal.failedCount', { n: pack.failedRuns })}
            </span>
          ) : null}
          {pack.unmetRequired > 0 ? (
            <span className="text-danger">{t('readiness.unmet', { n: pack.unmetRequired })}</span>
          ) : null}
          {pack.openComments > 0 ? (
            <span className="text-info">
              {t('review.comments.openCount', { n: pack.openComments })}
            </span>
          ) : null}
          {onOpenLink ? (
            <button
              type="button"
              onClick={() => onOpenLink(pack.links.proposalUri)}
              className="ml-auto inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
            >
              <ExternalLink className="size-3" />
              {t('readiness.proposal.open')}
            </button>
          ) : null}
        </div>
        {pack.delta.baselineAt ? (
          <div className="mt-2 border-t border-line/60 pt-1.5">
            <DeltaChangeList delta={pack.delta} />
          </div>
        ) : null}
      </div>

      <div className="rounded-lg bg-panel/60 px-2.5 py-2">
        <div className={cn(SECTION_LABEL, 'mb-1')}>{t('readiness.proposal.cards')}</div>
        {pack.packs.length === 0 ? (
          <p className="text-caption text-muted">{t('readiness.proposal.noCards')}</p>
        ) : (
          <ul className="space-y-1.5">
            {pack.packs.map((child) => (
              <li key={child.taskId} className="rounded-md border border-line/70 bg-panel/45 px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenLink ? (
                    <button
                      type="button"
                      onClick={() => onOpenLink(child.uri)}
                      className="min-w-0 flex-1 truncate text-left text-meta font-medium text-fg transition-colors hover:text-accent"
                    >
                      {child.title}
                    </button>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-meta font-medium text-fg">
                      {child.title}
                    </span>
                  )}
                  {child.grade ? (
                    <span
                      className={cn(
                        'rounded px-1.5 py-px text-caption font-medium',
                        GRADE_TONE[child.grade],
                      )}
                    >
                      {t(`review.grade.${child.grade}`)}
                    </span>
                  ) : null}
                  <DeltaBadge delta={child.delta} />
                </div>
                <div className="mt-1">
                  <DecisionEvidence evidence={child.evidence} />
                </div>
                {child.unmetRequired > 0 ? (
                  <div className="mt-0.5 text-caption text-danger">
                    {t('readiness.unmet', { n: child.unmetRequired })}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg bg-panel/60 px-2.5 py-2">
        <div className={cn(SECTION_LABEL, 'mb-1')}>{t('readiness.lastDecision')}</div>
        {pack.lastResolution ? (
          <div className="flex flex-wrap items-center gap-1.5 text-caption text-muted">
            <ShieldCheck className="size-3" />
            <span className="font-medium text-soft">
              {t(RESOLUTION_KIND[pack.lastResolution.kind] ?? 'resolution.kind.proposalClose')}
            </span>
            <span>{formatDateTime(pack.lastResolution.decidedAt, lang)}</span>
          </div>
        ) : (
          <p className="text-caption text-muted">{t('readiness.noLastDecision')}</p>
        )}
      </div>
    </div>
  )
}
