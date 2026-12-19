// Stage 81 — M5 plan ledger UI (concept vs execution + divergence map).
import { useMemo } from 'react'
import { Check, GitCommitHorizontal, ListChecks, MessageCircleQuestion, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { buildTaskPlanLedger } from '@/shared/planLedger'
import { createReviewComment } from '@/shared/reviewComments'
import { useT } from '@/i18n'

export function PlanLedgerView({ taskId }: { taskId: string }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const ledger = useMemo(() => buildTaskPlanLedger(library, taskId), [library, taskId])
  if (!ledger) return null

  const accept = (divergenceId: string) => {
    dispatch(
      entitiesActions.divergenceAccepted({
        taskId: ledger.taskId,
        divergenceId,
        projectId: ledger.projectId,
        proposalId: ledger.proposalId,
      }),
    )
  }

  const requestExplanation = (divergenceId: string, title: string, detail: string) => {
    const comment = createReviewComment({
      projectId: ledger.projectId,
      taskId: ledger.taskId,
      proposalId: ledger.proposalId,
      anchor: { kind: 'plan-step', id: divergenceId, label: title },
      body: t('plan.ledger.explanationBody', { title, detail }),
      author: 'human',
      at: new Date().toISOString(),
    })
    dispatch(entitiesActions.reviewCommentCreated(comment))
    dispatch(uiActions.showToast({ message: t('plan.ledger.explanationAdded') }))
  }

  const unresolved = ledger.divergences.filter((item) => !item.resolved).length

  return (
    <details className="mt-2 rounded-lg border border-line/70 bg-panel/45 px-2.5 py-2" data-plan-ledger>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-caption">
        <ListChecks className="size-3.5 text-muted" />
        <span className="font-medium text-soft">{t('plan.ledger.title')}</span>
        {unresolved > 0 ? (
          <span className="rounded bg-warning/15 px-1.5 py-px font-medium text-warning">
            {t('plan.ledger.unresolvedCount', { n: unresolved })}
          </span>
        ) : (
          <span className="text-muted">{t('plan.ledger.noDivergences')}</span>
        )}
      </summary>

      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div>
          <div className={cn(SECTION_LABEL, 'mb-1')}>{t('plan.ledger.conceptual')}</div>
          {ledger.conceptual.length === 0 ? (
            <p className="text-caption text-muted">{t('plan.ledger.noPlan')}</p>
          ) : (
            <ul className="space-y-0.5">
              {ledger.conceptual.map((step) => (
                <li key={step.id} className="flex items-start gap-1.5 text-caption">
                  <span
                    className={cn(
                      'mt-[2px] flex size-3 shrink-0 items-center justify-center rounded-full border',
                      step.done
                        ? 'border-accent bg-accent text-accent-fg'
                        : 'border-line-strong',
                    )}
                  >
                    {step.done ? <Check className="size-2" strokeWidth={3} /> : null}
                  </span>
                  <span className={cn('min-w-0 break-words', step.done ? 'text-muted' : 'text-soft')}>
                    {step.title}
                  </span>
                  {step.required ? (
                    <span className="shrink-0 rounded bg-warning/15 px-1 text-caption text-warning">
                      {t('detail.required')}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <div className={cn(SECTION_LABEL, 'mb-1')}>{t('plan.ledger.executed')}</div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-muted">
            <span>{t('plan.ledger.runs', { n: ledger.executed.runs })}</span>
            <span>
              {t('plan.ledger.commands', {
                n: ledger.executed.commands,
                failed: ledger.executed.failedCommands,
              })}
            </span>
            {ledger.executed.tests ? (
              <span>{t('plan.ledger.tests', { tests: ledger.executed.tests })}</span>
            ) : null}
            {ledger.executed.diff ? (
              <span>{t('plan.ledger.diff', { diff: ledger.executed.diff })}</span>
            ) : null}
            {ledger.executed.commits.length > 0 ? (
              <span className="inline-flex items-center gap-1 font-mono">
                <GitCommitHorizontal className="size-3" />
                {t('plan.ledger.commits', { list: ledger.executed.commits.join(', ') })}
              </span>
            ) : null}
            <span>{t('plan.ledger.resolutions', { n: ledger.executed.resolutions })}</span>
            <span>{t('plan.ledger.interventions', { n: ledger.executed.interventions })}</span>
          </div>
        </div>
      </div>

      {ledger.divergences.length > 0 ? (
        <div className="mt-2">
          <div className={cn(SECTION_LABEL, 'mb-1')}>
            {t('plan.ledger.divergences', { n: ledger.divergences.length })}
          </div>
          <ul className="space-y-1.5">
            {ledger.divergences.map((item) => (
              <li
                key={item.id}
                className="rounded-md border border-line/60 bg-panel/55 px-2 py-1.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-caption font-medium text-soft">{item.title}</span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-px text-caption font-medium',
                      item.resolved
                        ? 'bg-accent-soft text-accent'
                        : 'bg-warning/15 text-warning',
                    )}
                  >
                    {item.resolved ? t('plan.ledger.accepted') : t('plan.ledger.unresolved')}
                  </span>
                </div>
                {item.detail ? (
                  <p className="mt-0.5 break-words text-caption text-muted">{item.detail}</p>
                ) : null}
                <p className="mt-0.5 break-words text-caption text-muted">
                  {t('plan.ledger.trigger', { text: item.trigger })}
                </p>
                {!item.resolved ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => accept(item.id)}
                      className="inline-flex items-center gap-1 rounded border border-accent/35 bg-accent-soft px-1.5 py-0.5 text-caption font-medium text-accent transition-colors hover:border-accent/55"
                    >
                      <ShieldCheck className="size-3" />
                      {t('plan.ledger.accept')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestExplanation(item.id, item.title, item.detail || item.trigger)
                      }
                      className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
                    >
                      <MessageCircleQuestion className="size-3" />
                      {t('plan.ledger.requestExplanation')}
                    </button>
                    <span className="text-caption text-muted">{t('plan.ledger.returnHint')}</span>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {ledger.interventions.length > 0 ? (
        <div className="mt-2">
          <div className={cn(SECTION_LABEL, 'mb-1')}>{t('plan.ledger.interventionHistory')}</div>
          <ul className="space-y-0.5">
            {ledger.interventions.map((record) => (
              <li key={record.id} className="text-caption leading-snug text-muted">
                {t('plan.ledger.interventionLine', {
                  target: record.intervention?.target ?? '—',
                  intent: record.intervention?.intent || record.note || '—',
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </details>
  )
}
