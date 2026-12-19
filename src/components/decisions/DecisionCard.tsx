// Stage 77 — 待决队列的一张卡片：先给判断所需的最小信息，动作落回原 reducer。
import { useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleCheck, PackageCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLibrary, selectProjects } from '@/store/selectors'
import { decisionChoices, type DecisionChoiceId, type DecisionItem } from '@/shared/decisions'
import { buildProposalDelta, buildTaskDelta } from '@/shared/deltaReview'
import { waitingLabel } from '@/shared/review'
import { useT, type MessageKey } from '@/i18n'
import { DecisionEvidence } from './DecisionEvidence'
import { DecisionPack } from './DecisionPack'
import { ConsultationCard } from './ConsultationCard'
import { DeltaBadge } from '../readiness/DeltaChanges'

const KIND_CLASS: Record<DecisionItem['kind'], string> = {
  review: 'bg-warning/15 text-warning',
  'run-failed': 'bg-danger/10 text-danger',
  'proposal-ready': 'bg-accent-soft text-accent',
  consult: 'bg-info/10 text-info',
}

const GRADE_CLASS: Record<NonNullable<DecisionItem['grade']>, string> = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
}

const CHOICE_LABEL: Record<DecisionChoiceId, MessageKey> = {
  accept: 'decisions.accept',
  review: 'decisions.review',
  open: 'decisions.open',
  'open-proposal': 'decisions.openProposal',
  answer: 'decisions.answer',
}

const CHOICE_IMPACT: Record<DecisionChoiceId, MessageKey> = {
  accept: 'decisions.impact.accept',
  review: 'decisions.impact.review',
  open: 'decisions.impact.open',
  'open-proposal': 'decisions.impact.openProposal',
  answer: 'decisions.impact.answer',
}

export function DecisionCard({ item }: { item: DecisionItem }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const projects = useAppSelector(selectProjects)
  const library = useAppSelector(selectLibrary)
  const [packOpen, setPackOpen] = useState(false)
  const project = item.projectId ? projects.find((entry) => entry.id === item.projectId) : null
  const delta = useMemo(() => {
    if (item.kind === 'proposal-ready' && item.proposalId) {
      return buildProposalDelta(library, item.proposalId)
    }
    if (item.taskId) {
      return buildTaskDelta(library, item.taskId, { requireEvidence: item.requireEvidence })
    }
    return null
  }, [library, item])

  if (item.kind === 'consult') return <ConsultationCard item={item} />

  const kindKey =
    item.kind === 'review'
      ? 'decisions.kind.review'
      : item.kind === 'run-failed'
        ? 'decisions.kind.runFailed'
        : 'decisions.kind.proposalReady'

  const askKey =
    item.kind === 'review'
      ? item.grade === 'needs-rework'
        ? 'decisions.ask.reviewNeedsRework'
        : 'decisions.ask.review'
      : item.kind === 'run-failed'
        ? 'decisions.ask.runFailed'
        : 'decisions.ask.proposalReady'

  const openTask = () => {
    if (!item.taskId) return
    dispatch(uiActions.selectTask(item.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const accept = () => {
    if (item.kind !== 'review' || !item.taskId || !item.canAccept) return
    dispatch(
      entitiesActions.taskReviewResolved({
        id: item.taskId,
        accept: true,
        requireEvidence: item.requireEvidence,
      }),
    )
    dispatch(uiActions.showToast({ message: t('decisions.accepted') }))
  }

  const openProposal = () => {
    if (!item.proposalId || !item.projectId) return
    dispatch(uiActions.setView({ kind: 'project', id: item.projectId }))
    dispatch(uiActions.setProjectTab({ projectId: item.projectId, tab: 'proposals' }))
    dispatch(uiActions.focusProposal(item.proposalId))
  }

  const choices = decisionChoices(item)
  const runChoice = (id: DecisionChoiceId) => {
    if (id === 'accept') {
      accept()
      return
    }
    if (id === 'open-proposal') openProposal()
    else openTask()
  }
  const choiceIcon = (id: DecisionChoiceId) => {
    if (id === 'accept' || id === 'answer') return <Check className="size-3.5" />
    if (id === 'open-proposal') return <CircleCheck className="size-3.5" />
    return <ChevronRight className="size-3.5" />
  }

  return (
    <article
      data-decision-id={item.id}
      className="rounded-xl border border-line bg-panel px-4 py-3 transition-colors hover:border-line-strong"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'rounded px-1.5 py-px text-caption font-medium',
                KIND_CLASS[item.kind],
              )}
            >
              {t(kindKey)}
            </span>
            {item.grade ? (
              <span
                className={cn(
                  'rounded px-1.5 py-px text-caption font-medium',
                  GRADE_CLASS[item.grade],
                )}
              >
                {t(`review.grade.${item.grade}`)}
              </span>
            ) : null}
            {project ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-caption text-muted">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: project.color }}
                />
                <span className="truncate">{project.title}</span>
              </span>
            ) : null}
            {delta ? <DeltaBadge delta={delta} /> : null}
            <span className="ml-auto shrink-0 text-caption tabular-nums text-muted">
              {t('detail.reviewWaiting', { age: waitingLabel(item.waitingSince) })}
            </span>
          </div>

          <h3 className="mt-1.5 truncate text-ui font-semibold tracking-tight">{item.title}</h3>
          <p className="mt-0.5 text-meta leading-relaxed text-muted">{t(askKey)}</p>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            {item.kind !== 'proposal-ready' ? <DecisionEvidence evidence={item.evidence} /> : null}
            {item.unmetRequired > 0 ? (
              <span className="inline-flex items-center gap-1 text-caption text-danger">
                <AlertTriangle className="size-3" />
                {t('decisions.unmet', { n: item.unmetRequired })}
              </span>
            ) : null}
          </div>

          {item.reviewNote ? (
            <p className="mt-1.5 truncate text-caption text-muted" title={item.reviewNote}>
              {t('decisions.lastRejection', { note: item.reviewNote })}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-1.5">
        {choices.map((choice) => {
          const disabled = choice.id === 'accept' && !item.canAccept
          return (
            <button
              key={choice.id}
              type="button"
              onClick={() => runChoice(choice.id)}
              disabled={disabled}
              title={disabled ? t('review.acceptBlocked') : undefined}
              className={cn(
                'flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors',
                choice.recommended
                  ? 'border-accent/35 bg-accent-soft hover:border-accent/55'
                  : 'border-line bg-hover/35 hover:border-line-strong hover:bg-hover',
                disabled && 'cursor-not-allowed opacity-55 hover:border-line hover:bg-hover/35',
              )}
            >
              <span className="mt-0.5 shrink-0 text-muted">{choiceIcon(choice.id)}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="text-caption font-medium text-fg">
                    {t(CHOICE_LABEL[choice.id])}
                  </span>
                  {choice.recommended ? (
                    <span className="rounded bg-accent/15 px-1.5 py-px text-caption font-medium text-accent">
                      {t('decisions.recommended')}
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-caption leading-relaxed text-muted">
                  {t(CHOICE_IMPACT[choice.id])}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <button
        type="button"
        onClick={() => setPackOpen((value) => !value)}
        aria-expanded={packOpen}
        className="mt-2 flex w-full items-center justify-between rounded-lg border border-line/80 bg-hover/25 px-2.5 py-1.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
      >
        <span className="inline-flex items-center gap-1.5">
          <PackageCheck className="size-3.5" />
          {packOpen ? t('readiness.close') : t('readiness.open')}
        </span>
        <ChevronDown
          className={cn('size-3.5 transition-transform', packOpen && 'rotate-180')}
        />
      </button>
      {packOpen ? <DecisionPack item={item} /> : null}
    </article>
  )
}
