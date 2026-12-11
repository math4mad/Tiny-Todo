// Stage 45 — the agent lives in the dock.
//
// The board's card strip says "someone is on it"; the dock says "this is the
// someone". One resident icon, always there:
//
//   idle    → a quiet status dot; the panel lists what is bound and to which model
//   working → a pulsing ring around the icon; the panel shows the card being
//             worked on, its project, the elapsed time, the queue, and a
//             shortcut to open the task
//
// Hover opens the panel, a click pins it (otherwise the buttons inside would be
// unreachable: the pointer leaves the icon on the way up).
//
// Specifics stay in the task chat: this is presence, not a transcript.
import { useEffect, useState } from 'react'
import { Bot, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { parseExecutorId } from '@/shared/executor'
import { formatElapsed } from '@/lib/autopilotUi'
import { useT } from '@/i18n'

export function DockAgent() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [now, setNow] = useState(() => Date.now())
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const open = hovered || pinned

  const live = useAppSelector((state) => Object.values(state.ui.autopilotLive)[0] ?? null)
  const queued = useAppSelector((state) =>
    Object.values(state.ui.autopilotQueue).reduce((total, ids) => total + ids.length, 0),
  )
  const bound = useAppSelector((state) => Object.keys(state.ui.autopilotConfigs).length)
  const task = useAppSelector((state) =>
    live ? (state.entities.tasks.entities[live.taskId] ?? null) : null,
  )
  const project = useAppSelector((state) =>
    task?.projectId ? (state.entities.projects.entities[task.projectId] ?? null) : null,
  )
  /** Only an agent executor carries a model; a seat runs its own CLI. */
  const model = useAppSelector((state) => {
    const executor = project ? state.ui.autopilotConfigs[project.id]?.executor : null
    const ref = parseExecutorId(executor)
    if (!ref || ref.kind !== 'agent') return null
    const agentId = ref.target
    const profile = state.entities.agents.entities[agentId]
    const boundModel = profile?.modelId ?? null
    if (!boundModel) return agentId
    return state.entities.agentModels.entities[boundModel]?.label ?? boundModel
  })

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live?.startedAt])

  const openTask = () => {
    if (!live) return
    setPinned(false)
    dispatch(uiActions.selectTask(live.taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  const openAgents = () => {
    setPinned(false)
    dispatch(uiActions.setAgentsTab('agents'))
    dispatch(uiActions.setView({ kind: 'agents' }))
  }

  const hover = {
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
  }

  return (
    <div className="relative" {...hover}>
      <button
        type="button"
        aria-label={t('dockAgent.label')}
        aria-expanded={open}
        onClick={() => setPinned((current) => !current)}
        className={cn(
          'relative flex size-[34px] items-center justify-center rounded-lg transition-[background-color,color] duration-150',
          live ? 'text-accent' : 'text-soft hover:bg-hover hover:text-fg',
          open && !live && 'bg-hover',
        )}
      >
        {live ? (
          <span className="absolute inset-1 animate-ping rounded-full bg-accent/20 [animation-duration:2.4s]" />
        ) : null}
        <Bot className="relative size-[17px]" />
        <span
          className={cn(
            'absolute bottom-[6px] right-[6px] size-1.5 rounded-full ring-2 ring-[color-mix(in_oklab,var(--panel)_80%,transparent)]',
            live ? 'bg-warning' : 'bg-success/70',
          )}
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={t('dockAgent.label')}
          className="absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-xl border border-line bg-panel/95 p-2.5 text-fg shadow-xl backdrop-blur-xl"
        >
          <div className="flex items-center gap-1.5">
            {live ? (
              <Loader2 className="size-3 shrink-0 animate-spin text-accent" />
            ) : (
              <span className="size-1.5 rounded-full bg-success" />
            )}
            <span className="font-mono text-[11px] font-medium">
              {live?.executor ?? t('dockAgent.agent')}
            </span>
            <span className="text-[10.5px] text-muted">
              {live ? t('dockAgent.working') : t('dockAgent.idle')}
            </span>
            {live ? (
              <span className="ml-auto text-[10.5px] tabular-nums text-muted">
                {formatElapsed(now - live.startedAt)}
              </span>
            ) : null}
          </div>

          {live && task ? (
            <>
              <div className="mt-1.5 line-clamp-2 text-[12px] leading-[17px]" title={task.title}>
                {task.title}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-muted">
                {project ? (
                  <>
                    <span
                      className="size-[6px] shrink-0 rounded-full"
                      style={{ backgroundColor: project.color ?? '#8e8e93' }}
                    />
                    <span className="truncate">{project.title}</span>
                  </>
                ) : null}
                {queued > 0 ? (
                  <span className="ml-auto shrink-0">{t('dockAgent.queue', { n: queued })}</span>
                ) : null}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openTask}
                  className="rounded-md bg-hover px-2 py-[3px] text-[11px] text-fg transition-colors hover:bg-active"
                >
                  {t('dockAgent.openTask')}
                </button>
                {model ? (
                  <span className="truncate text-[10.5px] text-muted" title={model}>
                    {t('dockAgent.model', { model })}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1.5 text-[10.5px] leading-[15px] text-muted">
                {bound > 0 ? t('dockAgent.bound', { n: bound }) : t('dockAgent.noBinding')}
                {queued > 0 ? ` · ${t('dockAgent.queue', { n: queued })}` : ''}
              </div>
              <button
                type="button"
                onClick={openAgents}
                className="mt-2 rounded-md bg-hover px-2 py-[3px] text-[11px] text-fg transition-colors hover:bg-active"
              >
                {t('dockAgent.openAgents')}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
