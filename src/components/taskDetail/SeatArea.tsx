import { SECTION_LABEL } from '@/lib/styles'
import { useAppSelector } from '@/store/hooks'
import { selectLatestRunByTask } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { useT } from '@/i18n'
import { RunProgressView } from '../readiness/RunProgressView'
import { SeatBar } from '../SeatBar'

/**
 * Stage 31 / 53 — the project's pi seat controls plus the latest run record
 * for this to-do. Chat was removed; what remains is who ran, whether it worked,
 * and the output/evidence the review panel reads.
 */
export function SeatArea({ task }: { task: Task }) {
  const { t } = useT()
  const run = useAppSelector((state) => selectLatestRunByTask(state).get(task.id) ?? null)
  const running = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotLive[task.projectId]?.taskId === task.id ? state.ui.autopilotLive[task.projectId] : null) : null,
  )

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="mb-2 flex items-center gap-2">
        <div className={SECTION_LABEL}>{t('seat.title')}</div>
        <SeatBar projectId={task.projectId} compact />
      </div>
      {running || run ? (
        <div className="space-y-1.5 rounded-lg border border-line/70 bg-hover/30 px-2.5 py-2">
          {running ? (
            <div className="text-caption font-medium text-accent">{t('autopilot.working')}</div>
          ) : null}
          {run ? (
            <>
              <div className="flex items-center gap-1.5 text-caption text-muted">
                <span className="font-mono text-fg">{run.agentName || 'pi'}</span>
                <span className="rounded bg-hover px-1 py-px uppercase tracking-wide">
                  {run.status}
                </span>
                {run.durationMs > 0 ? (
                  <span className="tabular-nums">{(run.durationMs / 1000).toFixed(1)}s</span>
                ) : null}
              </div>
              {run.error ? (
                <div className="whitespace-pre-wrap text-caption leading-[16px] text-danger">
                  {run.error}
                </div>
              ) : null}
              {run.progress ? (
                <div className="rounded-md border border-line/60 bg-panel/50 px-2 py-1.5">
                  <RunProgressView progress={run.progress} compact />
                </div>
              ) : null}
              {run.output ? (
                <div className="max-h-56 overflow-y-auto whitespace-pre-wrap text-caption leading-[16px] text-soft">
                  {run.output}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : (
        <p className="text-caption leading-relaxed text-muted">{t('seat.noRun')}</p>
      )}
    </div>
  )
}
