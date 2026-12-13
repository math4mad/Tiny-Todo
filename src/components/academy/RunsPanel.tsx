import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectRunRows, selectRunningCount } from '@/store/selectors'
import { type AgentRun } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Empty, SectionAdd } from './shared'
import { DispatchDialog } from './DispatchDialog'

const STATUS_STYLE: Record<AgentRun['status'], string> = {
  running: 'bg-accent-soft text-accent',
  ok: 'bg-[#30d158]/12 text-[#1f9d47] dark:text-[#4ade80]',
  error: 'bg-danger/10 text-danger',
  canceled: 'bg-hover text-muted',
}

export function RunsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectRunRows)
  const running = useAppSelector(selectRunningCount)
  const [open, setOpen] = useState<string | null>(null)
  const [dispatching, setDispatching] = useState<string[] | null>(null)

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <SectionAdd label={t('agents.runs.dispatch')} onClick={() => setDispatching([])} />
        {running > 0 ? (
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-accent-soft px-2 text-[11px] text-accent">
            <Loader2 className="size-3 animate-spin" />
            {t('agents.runs.running', { n: running })}
          </span>
        ) : null}
        {rows.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              for (const row of rows) dispatch(entitiesActions.runDeleted(row.run.id))
            }}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <Trash2 className="size-3" />
            {t('agents.runs.clear')}
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? <Empty text={t('agents.runs.empty')} /> : null}

      {rows.map(({ run, taskTitle, projectTitle }) => {
        const expanded = open === run.id
        return (
          <div key={run.id} className="rounded-xl border border-line bg-panel/60">
            <div className="flex items-center gap-2 px-2.5 py-1.5">
              <span
                className={cn(
                  'inline-flex h-[16px] shrink-0 items-center gap-1 rounded-full px-1.5 text-[10px] uppercase',
                  STATUS_STYLE[run.status],
                )}
              >
                {run.status === 'running' ? <Loader2 className="size-2.5 animate-spin" /> : null}
                {run.status}
              </span>
              <span className="truncate text-[12px] font-medium">{run.agentName}</span>
              <span className="shrink-0 text-[10px] text-muted/70">{t(`agents.role.${run.role}`)}</span>
              <span className="min-w-0 truncate font-mono text-[10.5px] text-muted/80">{run.modelId}</span>
              {taskTitle ? (
                <span className="shrink-0 truncate rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                  {taskTitle}
                </span>
              ) : projectTitle ? (
                <span className="shrink-0 truncate rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                  {projectTitle}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : run.id)}
                className="ml-auto shrink-0 tabular-nums text-[10.5px] text-muted/70 hover:text-fg"
              >
                {run.status === 'running' ? '…' : `${run.durationMs}ms`}
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.runs.delete')}
                onClick={() => dispatch(entitiesActions.runDeleted(run.id))}
                className="text-muted hover:text-danger"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>

            {run.errorCode ? (
              <p className="border-t border-line/60 px-2.5 py-1 text-[10.5px] text-danger">
                {t(`agents.error.${run.errorCode}`)}
                {run.error ? `: ${run.error.slice(0, 240)}` : null}
              </p>
            ) : null}

            {run.output && expanded ? (
              <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap border-t border-line/60 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-fg/90">
                {run.output}
              </pre>
            ) : run.output ? (
              <button
                type="button"
                onClick={() => setOpen(run.id)}
                className="block w-full truncate border-t border-line/60 px-2.5 py-1 text-left text-[11px] text-muted hover:text-fg"
              >
                {run.output.replace(/\s+/g, ' ').slice(0, 160)}
              </button>
            ) : null}
          </div>
        )
      })}

      {dispatching ? (
        <DispatchDialog
          preselected={dispatching}
          onClose={() => setDispatching(null)}
          onDone={() => setDispatching(null)}
        />
      ) : null}
    </div>
  )
}
