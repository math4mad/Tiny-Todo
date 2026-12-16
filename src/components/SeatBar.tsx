import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Pencil, RefreshCw, Square, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/bridge'
import { useAppSelector } from '@/store/hooks'
import { seatInfo, setSeats } from '@/lib/seats'
import { saveAutopilot, setAutopilotPrompt, stopAutopilot } from '@/lib/autopilot'
import { executorCatalog } from '@/shared/executor'
import { selectAgentModels, selectAgentProviders, selectAgents } from '@/store/selectors'
import { seatStatus, type SeatId, type SeatProbe, type SeatState } from '@/shared/seats'
import {
  APPROVAL_MODES,
  projectPolicyFor,
  VERIFICATION_REQUIREMENTS,
  withProjectPolicy,
  type ProjectPolicy,
} from '@/shared/projectPolicy'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Textarea } from './ui/input'
import { Button } from './ui/button'
import { useT } from '@/i18n'
import { SeatDefaultModelChip } from './SeatDefaultModelChip'

const STATUS_DOT: Record<ReturnType<typeof seatStatus>, string> = {
  ready: 'bg-success',
  running: 'bg-accent',
  login: 'bg-warning',
  missing: 'bg-muted/40',
}

/**
 * Stage 31 — the agent seats of one project, as chips next to the title.
 *
 * A seat is a real CLI agent (`pi`, `opencode`) this project may hand work to.
 * The chip answers three questions at a glance — installed? signed in? running?
 * — and clicking it attaches/detaches the seat for this project. Nothing is
 * started here (that is S2); the chip is the place the sessions will hang off.
 */
export function SeatBar({
  projectId,
  compact = false,
  withAutopilot = false,
}: {
  projectId: string | null
  compact?: boolean
  /** the project header shows the autopilot switch; the task pane does not */
  withAutopilot?: boolean
}) {
  const { t } = useT()
  const [state, setState] = useState<SeatState | null>(null)
  // Stage 44 — the binding lives in the store, so the header reacts to a save
  // (and to the initial `autopilot:get`) instead of freezing at mount.
  const autopilot = useAppSelector((state) =>
    projectId ? (state.ui.autopilotConfigs[projectId] ?? null) : null,
  )
  const [busy, setBusy] = useState<SeatId | 'refresh' | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [draft, setDraft] = useState('')

  const load = useCallback(async (deep: boolean) => {
    const next = await seatInfo(deep)
    setState(next)
    return next
  }, [])

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void seatInfo().then((next) => {
      if (live) setState(next)
    })
    return () => {
      live = false
    }
  }, [])


  const runningTaskId = useAppSelector((state) =>
    projectId ? state.ui.autopilotRunning[projectId] : undefined,
  )
  const agents = useAppSelector(selectAgents)
  const models = useAppSelector(selectAgentModels)
  const providers = useAppSelector(selectAgentProviders)
  const billingPolicy = useAppSelector((state) => state.entities.billingPolicy ?? 'any')

  const attached = (projectId ? state?.attached[projectId] ?? [] : []) as SeatId[]

  // Stage 41 — a project hands work to an *executor*: an attached seat or any
  // enabled agent. Same list the autopilot resolves its binding against.
  // Cheap enough to build on render (a handful of seats and agents) and it
  // keeps the list in sync with every probe/agent edit without memo plumbing.
  const executors = executorCatalog({
    seats: attached.map((id) => {
      const probe = state?.seats.find((item) => item.id === id)
      return { id, label: probe?.label ?? id, installed: probe?.installed ?? false, attached: true }
    }),
    agents,
    models,
    providers,
    billingPolicy,
  })

  if (!isDesktop || !state) return null

  const toggle = async (seat: SeatProbe) => {
    if (!projectId) return
    const next = attached.includes(seat.id)
      ? attached.filter((id) => id !== seat.id)
      : [...attached, seat.id]
    setBusy(seat.id)
    // optimistic: the chip flips now, the store confirms right after
    setState({ ...state, attached: { ...state.attached, [projectId]: next } })
    const saved = await setSeats({ projectId, attached: next })
    // merge only what the call returns — spreading the whole state would take
    // its placeholder `seats: []` and blank the chips
    if (saved) {
      setState((current) =>
        current
          ? { ...current, attached: saved.attached, models: saved.models, policies: saved.policies }
          : current,
      )
    }
    setBusy(null)
  }

  /**
   * Stage 56 — 统一项目策略：approval + verification 改一次对整个项目生效。
   * 旧的 per-seat 覆盖仍保留在数据里，但这里只写统一策略。
   */
  const setProjectPolicy = async (patch: Partial<ProjectPolicy>) => {
    if (!projectId) return
    const nextMap = withProjectPolicy(state?.projectPolicy, projectId, patch)
    setState((current) => (current ? { ...current, projectPolicy: nextMap } : current))
    const saved = await setSeats({ projectPolicy: { [projectId]: nextMap[projectId] ?? {} } })
    if (saved) {
      setState((current) =>
        current
          ? {
              ...current,
              attached: saved.attached,
              models: saved.models,
              policies: saved.policies,
              projectPolicies: saved.projectPolicies,
              projectPolicy: saved.projectPolicy,
            }
          : current,
      )
    }
  }

  /** Stage 39/41 — bind an executor so a drop into Doing starts it. */
  const setAutopilotExecutor = async (executor: string | null) => {
    if (!projectId) return
    const next = executor ? { executor, prompt: autopilot?.prompt ?? '' } : null
    await saveAutopilot(projectId, next)
  }

  /** Stage 39 — the project-level prompt; empty keeps the default template. */
  const savePrompt = async () => {
    if (!projectId) return
    await setAutopilotPrompt(projectId, draft)
    setPromptOpen(false)
  }

  /** Clear the custom prompt so the next run uses `defaultPrompt()` again. */
  const resetPrompt = async () => {
    if (!projectId) return
    setDraft('')
    await setAutopilotPrompt(projectId, '')
    setPromptOpen(false)
  }

  const refresh = async () => {
    setBusy('refresh')
    try {
      await load(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {state.seats.map((seat) => {
        const status = seatStatus(seat)
        const on = attached.includes(seat.id)
        return (
          <button
            key={seat.id}
            type="button"
            onClick={() => void toggle(seat)}
            disabled={!projectId || busy !== null || (!seat.installed && !on)}
            title={
              seat.installed
                ? status === 'login'
                  ? t('seat.loginHint', { name: seat.label })
                  : t('seat.toggleHint', {
                      name: seat.label,
                      version: seat.version ?? '?',
                      state: on ? t('seat.on') : t('seat.off'),
                    })
                : t('seat.missingHint', { name: seat.label })
            }
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-2 py-[3px] text-[11px] transition-colors',
              on
                ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                : 'border-line text-muted hover:border-line-strong hover:text-fg',
              !seat.installed && 'opacity-55',
            )}
          >
            <span className={cn('size-1.5 rounded-full', STATUS_DOT[status])} />
            <Terminal className="size-3" />
            <span className="font-mono">{seat.label}</span>
            {seat.version && !compact ? (
              <span className="text-[10px] text-muted/70">{seat.version}</span>
            ) : null}
            {status === 'login' ? <span className="text-[10px] text-warning">{t('seat.login')}</span> : null}
          </button>
        )
      })}
      {projectId
        ? (() => {
            const policy = projectPolicyFor(state.projectPolicy, projectId)
            return (
              <>
              <SeatDefaultModelChip projectId={projectId} models={models} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title={`${t('projectPolicy.title')} — ${t('projectPolicy.hint')}`}
                    className="flex items-center gap-1 rounded-full border border-line px-1.5 py-[3px] text-[10.5px] text-muted transition-colors hover:text-fg"
                  >
                    {t('projectPolicy.badge', {
                      approval: t(`seat.policy.short.${policy.approval}`),
                      verification: t(`projectPolicy.verification.${policy.verification}.short`),
                    })}
                    <ChevronDown className="size-2.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>{t('projectPolicy.approval')}</DropdownMenuLabel>
                  {APPROVAL_MODES.map((option) => (
                    <DropdownMenuItem
                      key={`approval-${option}`}
                      onSelect={() => void setProjectPolicy({ approval: option })}
                    >
                      {policy.approval === option ? '● ' : ''}
                      {t(`seat.policy.${option}`)}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t('projectPolicy.verification')}</DropdownMenuLabel>
                  {VERIFICATION_REQUIREMENTS.map((option) => (
                    <DropdownMenuItem
                      key={`verification-${option}`}
                      onSelect={() => void setProjectPolicy({ verification: option })}
                    >
                      {policy.verification === option ? '● ' : ''}
                      {t(`projectPolicy.verification.${option}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              </>
            )
          })()
        : null}
      {withAutopilot && projectId && executors.length > 0 ? (
        <div className="flex items-center gap-1 rounded-full border border-line px-1.5 py-[2px]">
          <span className="text-[10px] uppercase tracking-wide text-muted/70">
            {t('autopilot.title')}
          </span>
          {executors.map((executor) => {
            const on = autopilot?.executor === executor.id
            return (
              <button
                key={`auto-${executor.id}`}
                type="button"
                disabled={Boolean(executor.blocker) && !on}
                onClick={() => void setAutopilotExecutor(on ? null : executor.id)}
                aria-pressed={on}
                title={
                  executor.blocker
                    ? t('autopilot.blocked', { executor: executor.label, reason: executor.blocker })
                    : t('autopilot.hint')
                }
                className={cn(
                  'rounded-full px-1.5 text-[10.5px] font-mono transition-colors',
                  on
                    ? 'bg-accent text-accent-fg'
                    : 'text-muted hover:bg-hover hover:text-fg',
                  executor.blocker && !on && 'opacity-45',
                )}
              >
                {on ? '⚡' : '○'} {executor.label}
              </button>
            )
          })}
          {autopilot ? (
            <Popover
              open={promptOpen}
              onOpenChange={(open) => {
                setPromptOpen(open)
                if (open) setDraft(autopilot.prompt)
              }}
            >
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title={t('autopilot.promptLabel')}
                  aria-label={t('autopilot.promptLabel')}
                  className={cn(
                    'rounded-full p-1 transition-colors hover:bg-hover',
                    autopilot.prompt ? 'text-accent' : 'text-muted/70 hover:text-fg',
                  )}
                >
                  <Pencil className="size-2.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-80 space-y-2">
                <span className="block text-[10px] uppercase tracking-wide text-muted/70">
                  {t('autopilot.promptLabel')}
                </span>
                <Textarea
                  rows={5}
                  autoFocus
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setPromptOpen(false)
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void savePrompt()
                  }}
                  placeholder={t('autopilot.promptPlaceholder')}
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mr-auto"
                    onClick={() => void resetPrompt()}
                  >
                    {t('autopilot.promptDefault')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPromptOpen(false)}>
                    {t('common.cancel')}
                  </Button>
                  <Button size="sm" onClick={() => void savePrompt()}>
                    {t('common.save')}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>
      ) : null}
      {withAutopilot && projectId && runningTaskId ? (
        <button
          type="button"
          onClick={() => stopAutopilot(projectId)}
          title={t('autopilot.stop')}
          aria-label={t('autopilot.stop')}
          className="flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-[3px] text-[10.5px] font-medium text-warning transition-colors hover:bg-warning/20"
        >
          <Square className="size-2.5" />
          {t('autopilot.running')}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => void refresh()}
        title={t('seat.refresh')}
        className="rounded-full border border-transparent p-1 text-muted/70 transition-colors hover:border-line hover:text-fg"
      >
        <RefreshCw className={cn('size-3', busy === 'refresh' && 'animate-spin')} />
      </button>
    </div>
  )
}
