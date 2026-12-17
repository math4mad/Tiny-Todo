// Stage 77 — 待决队列的一张卡片：先给判断所需的最小信息，动作落回原 reducer。
import { AlertTriangle, Check, ChevronRight, CircleCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjects } from '@/store/selectors'
import type { DecisionItem } from '@/shared/decisions'
import { waitingLabel } from '@/shared/review'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { DecisionEvidence } from './DecisionEvidence'

const KIND_CLASS: Record<DecisionItem['kind'], string> = {
  review: 'bg-warning/15 text-warning',
  'run-failed': 'bg-danger/10 text-danger',
  'proposal-ready': 'bg-accent-soft text-accent',
}

const GRADE_CLASS: Record<NonNullable<DecisionItem['grade']>, string> = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
}

export function DecisionCard({ item }: { item: DecisionItem }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const projects = useAppSelector(selectProjects)
  const project = item.projectId ? projects.find((entry) => entry.id === item.projectId) : null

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

      <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
        {item.kind === 'review' ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={openTask}
              title={t('decisions.review')}
            >
              <ChevronRight className="size-3.5" /> {t('decisions.review')}
            </Button>
            <Button
              size="sm"
              onClick={accept}
              disabled={!item.canAccept}
              title={item.canAccept ? undefined : t('review.acceptBlocked')}
            >
              <Check className="size-3.5" /> {t('decisions.accept')}
            </Button>
          </>
        ) : item.kind === 'run-failed' ? (
          <Button size="sm" variant="secondary" onClick={openTask}>
            {t('decisions.open')}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={openProposal}>
            <CircleCheck className="size-3.5" /> {t('decisions.openProposal')}
          </Button>
        )}
      </div>
    </article>
  )
}
