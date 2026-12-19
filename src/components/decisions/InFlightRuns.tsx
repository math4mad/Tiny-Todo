// Stage 80 — M9 read-only "in flight" section on the Decisions page.
import { useMemo } from 'react'
import { Activity, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { collectInFlightRuns } from '@/shared/inFlight'
import { useT } from '@/i18n'
import { RunProgressView } from '../readiness/RunProgressView'

export function InFlightRuns() {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const runs = useMemo(() => collectInFlightRuns(library), [library])
  if (runs.length === 0) return null

  return (
    <section className="mb-5" aria-label={t('decisions.inFlight.title', { n: runs.length })}>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 className="inline-flex items-center gap-1.5 text-meta font-semibold text-soft">
          <Activity className="size-3.5 text-accent" />
          {t('decisions.inFlight.title', { n: runs.length })}
        </h2>
        <span className="text-caption text-muted">{t('decisions.inFlight.hint')}</span>
      </div>
      <div className="space-y-2">
        {runs.map((run) => (
          <article
            key={run.runId}
            className={cn(
              'rounded-xl border bg-panel px-4 py-3',
              run.stale ? 'border-danger/40' : 'border-line/80',
            )}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {run.projectTitle ? (
                    <span className="text-caption text-muted">{run.projectTitle}</span>
                  ) : null}
                  {run.stale ? (
                    <span className="rounded bg-danger/10 px-1.5 py-px text-caption font-medium text-danger">
                      {t('decisions.inFlight.stale')}
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-0.5 truncate text-ui font-semibold tracking-tight">
                  {run.taskTitle}
                </h3>
                <div className="mt-1.5">
                  <RunProgressView progress={run.progress} compact />
                </div>
              </div>
              {run.taskId ? (
                <button
                  type="button"
                  onClick={() => {
                    dispatch(uiActions.selectTask(run.taskId as string))
                    dispatch(uiActions.setDetailOpen(true))
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
                >
                  {t('decisions.inFlight.open')}
                  <ChevronRight className="size-3" />
                </button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
