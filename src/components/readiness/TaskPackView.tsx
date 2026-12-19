// Stage 78 — M1 Readiness Pack view for one task (decision-ready summary).
import type { ReactNode } from 'react'
import { ShieldCheck, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useT, type MessageKey } from '@/i18n'
import { formatDateTime } from '@/shared/dates'
import { waitingLabel } from '@/shared/review'
import type { TaskReadinessPack } from '@/shared/readiness'
import type { DoneGrade } from '@/shared/rubric'
import { DecisionEvidence } from '../decisions/DecisionEvidence'
import { RunManifestSummary } from '../taskDetail/RunManifestSummary'
import { DeltaChangeList } from './DeltaChanges'
import { PlanLedgerView } from './PlanLedgerView'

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

function durationText(ms: number | null): string | null {
  if (!ms || ms <= 0) return null
  const seconds = ms / 1000
  return seconds >= 60 ? `${Math.round(seconds / 60)}m` : `${seconds.toFixed(1)}s`
}

function Section({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="rounded-lg bg-panel/60 px-2.5 py-2">
      <div className={cn(SECTION_LABEL, 'mb-1')}>{label}</div>
      {children}
    </div>
  )
}

function LinkButton({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors',
        onClick ? 'hover:border-line-strong hover:bg-hover hover:text-fg' : 'opacity-60',
      )}
    >
      {label}
    </button>
  )
}

export function TaskPackView({
  pack,
  onOpenDiff,
  onOpenLink,
}: {
  pack: TaskReadinessPack
  onOpenDiff?: () => void
  onOpenLink?: (uri: string) => void
}) {
  const { t, lang } = useT()
  const decisionText = pack.decisionKind
    ? t(
        pack.decisionKind === 'review'
          ? 'readiness.decision.review'
          : 'readiness.decision.runFailed',
      )
    : t('readiness.decision.none')
  const duration = durationText(pack.provenance.durationMs)
  const proposalUri = pack.links.proposalUri
  const provenanceParts = [
    pack.provenance.runStatus ? t('readiness.run', { status: pack.provenance.runStatus }) : null,
    duration,
    pack.provenance.recordedAt
      ? t('readiness.recorded', { date: formatDateTime(pack.provenance.recordedAt, lang) })
      : null,
    pack.provenance.commit ? t('readiness.commit', { sha: pack.provenance.commit }) : null,
    pack.provenance.machine ? t('readiness.machine', { name: pack.provenance.machine }) : null,
    pack.provenance.model ? t('readiness.model', { name: pack.provenance.model }) : null,
  ].filter((part): part is string => Boolean(part))

  return (
    <div className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5" data-readiness-pack={pack.taskId}>
      <Section label={t('readiness.decision')}>
        <p className="text-caption leading-relaxed text-soft">{decisionText}</p>
      </Section>

      <div className="grid gap-2 sm:grid-cols-2">
        <Section label={t('readiness.risk')}>
          <div className="flex flex-wrap items-center gap-1.5">
            {pack.grade ? (
              <span
                className={cn(
                  'rounded px-1.5 py-px text-caption font-medium',
                  GRADE_TONE[pack.grade],
                )}
              >
                {t(`review.grade.${pack.grade}`)}
              </span>
            ) : null}
            {pack.waitingSince ? (
              <span className="text-caption text-muted">
                {t('readiness.waiting', { age: waitingLabel(pack.waitingSince) })}
              </span>
            ) : null}
            {pack.priority > 0 ? (
              <span className="text-caption text-muted">
                {t('readiness.priority', { n: pack.priority })}
              </span>
            ) : null}
          </div>
          {pack.unmetRequired > 0 ? (
            <p className="mt-1 text-caption text-danger">
              {t('readiness.unmet', { n: pack.unmetRequired })}
            </p>
          ) : null}
          {pack.reviewNote ? (
            <p className="mt-1 line-clamp-2 text-caption text-muted" title={pack.reviewNote}>
              {t('decisions.lastRejection', { note: pack.reviewNote })}
            </p>
          ) : null}
          {pack.openComments > 0 ? (
            <p className="mt-1 text-caption text-info">
              {t('review.comments.openCount', { n: pack.openComments })}
            </p>
          ) : null}
        </Section>

        <Section label={t('readiness.evidence')}>
          <div className="flex items-start gap-1.5">
            <Terminal className="mt-[2px] size-3 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <DecisionEvidence evidence={pack.evidence} />
              {pack.evidence?.manifest ? (
                <RunManifestSummary manifest={pack.evidence.manifest} />
              ) : null}
            </div>
          </div>
        </Section>
      </div>

      <Section label={t('readiness.provenance')}>
        {provenanceParts.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-caption text-muted">
            {provenanceParts.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </div>
        ) : (
          <p className="text-caption text-muted">{t('decisions.evidence.none')}</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {proposalUri && onOpenLink ? (
            <LinkButton
              label={t('readiness.link.proposal')}
              onClick={() => onOpenLink(proposalUri)}
            />
          ) : null}
          {pack.links.diffCommit && onOpenDiff ? (
            <LinkButton label={t('readiness.link.diff')} onClick={onOpenDiff} />
          ) : null}
          {pack.memos.map((memo) => (
            <LinkButton
              key={memo.id}
              label={t('readiness.link.memo', { title: memo.title })}
              onClick={onOpenLink ? () => onOpenLink(memo.uri) : undefined}
            />
          ))}
        </div>
      </Section>

      <PlanLedgerView taskId={pack.taskId} />

      <div className="grid gap-2 sm:grid-cols-2">
        <Section label={t('readiness.lastDecision')}>
          {pack.lastResolution ? (
            <div className="space-y-0.5 text-caption text-muted">
              <div className="flex flex-wrap items-center gap-1.5">
                <ShieldCheck className="size-3 text-muted" />
                <span className="font-medium text-soft">
                  {t(RESOLUTION_KIND[pack.lastResolution.kind] ?? 'resolution.kind.reviewAccept')}
                </span>
                {pack.lastResolution.grade ? (
                  <span className="text-muted">{t(`review.grade.${pack.lastResolution.grade}`)}</span>
                ) : null}
              </div>
              <div>{formatDateTime(pack.lastResolution.decidedAt, lang)}</div>
              {pack.lastResolution.note && pack.lastResolution.kind === 'review-return' ? (
                <div className="break-words">
                  {t('resolution.returnNote', { note: pack.lastResolution.note })}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-caption text-muted">{t('readiness.noLastDecision')}</p>
          )}
        </Section>

        <Section label={t('readiness.delta')}>
          {pack.delta.baselineAt ? (
            <DeltaChangeList delta={pack.delta} />
          ) : (
            <p className="text-caption text-muted">{t('readiness.noLastDecision')}</p>
          )}
        </Section>
      </div>
    </div>
  )
}
