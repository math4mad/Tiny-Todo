import { useState } from 'react'
import { Loader2, RotateCcw } from 'lucide-react'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLatestRunByTask } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { rollbackRunWorkspace } from '@/lib/seatChat'
import { useT } from '@/i18n'
import { RunProgressView } from '../readiness/RunProgressView'
import { SeatBar } from '../SeatBar'
import { Button } from '../ui/button'
import { RunManifestSummary } from './RunManifestSummary'

/**
 * Stage 31 / 53 — the project's pi seat controls plus the latest run record
 * for this to-do. Stage 84 shows the per-run worktree and lets a failed run be
 * rolled back (with confirmation) to the pre-run commit.
 */
export function SeatArea({ task }: { task: Task }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [rollingBack, setRollingBack] = useState(false)
  const [rollbackError, setRollbackError] = useState('')
  const run = useAppSelector((state) => selectLatestRunByTask(state).get(task.id) ?? null)
  const running = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotLive[task.projectId]?.taskId === task.id ? state.ui.autopilotLive[task.projectId] : null) : null,
  )
  const manifest = run?.verification?.manifest ?? null
  const workspace = manifest?.workspace ?? null
  const canRollback =
    run?.status === 'error' &&
    workspace?.mode === 'worktree' &&
    workspace.cleanup === 'kept'

  const rollback = async () => {
    if (!run || !manifest || !workspace || rollingBack) return
    const detail = t('autopilot.rollbackConfirmDetail', {
      path: workspace.path,
      branch: workspace.branch ?? '—',
    })
    let confirmed = false
    try {
      confirmed =
        typeof tiny !== 'undefined' && tiny.dialog?.confirm
          ? await tiny.dialog.confirm(t('autopilot.rollbackConfirmTitle'), {
              detail,
              ok: t('autopilot.rollback'),
            })
          : window.confirm(`${t('autopilot.rollbackConfirmTitle')}\n\n${detail}`)
    } catch {
      confirmed = false
    }
    if (!confirmed) return
    setRollingBack(true)
    const result = await rollbackRunWorkspace({
      mainCwd: workspace.mainCwd,
      path: workspace.path,
      branch: workspace.branch,
      baseSha: workspace.baseSha,
    })
    setRollingBack(false)
    if (!result.ok) {
      setRollbackError(result.error ?? '?')
      return
    }
    setRollbackError('')
    const verification = run.verification
    if (!verification) return
    dispatch(
      entitiesActions.runFinished({
        id: run.id,
        patch: {
          verification: {
            ...verification,
            manifest: {
              ...manifest,
              workspace: {
                ...workspace,
                cleanup: 'rolled_back',
                rolledBackAt: result.rolledBackAt ?? new Date().toISOString(),
              },
            },
          },
        },
      }),
    )
    dispatch(uiActions.showToast({ message: t('autopilot.rollbackDone') }))
  }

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
          {running?.workspace ? (
            <div className="truncate font-mono text-caption text-muted" title={running.workspace.path}>
              {t('autopilot.workspace', {
                branch: running.workspace.branch ?? '—',
                path: running.workspace.path,
              })}
            </div>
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
              {manifest ? <RunManifestSummary manifest={manifest} /> : null}
              {canRollback ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={rollingBack}
                    onClick={() => void rollback()}
                  >
                    {rollingBack ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3" />
                    )}
                    {t('autopilot.rollback')}
                  </Button>
                  {rollbackError ? (
                    <span className="text-caption text-danger">
                      {t('autopilot.rollbackFailed', { error: rollbackError })}
                    </span>
                  ) : null}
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
