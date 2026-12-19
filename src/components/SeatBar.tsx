import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Pencil, RefreshCw, Square, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isDesktop } from '@/lib/bridge'
import { useAppSelector } from '@/store/hooks'
import { seatInfo, setSeats } from '@/lib/seats'
import { saveAutopilot, setAutopilotPrompt, stopAutopilot } from '@/lib/autopilot'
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

const STATUS_DOT: Record<ReturnType<typeof seatStatus>, string> = {
  ready: 'bg-success',
  running: 'bg-accent',
  login: 'bg-warning',
  missing: 'bg-muted/40',
}

/**
 * Stage 31 — the pi agent seat of one project, as a chip next to the title.
 * Clicking it attaches/detaches the pi seat for this project.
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
    projectId ? state?.ui.autopilotRunning[projectId] : undefined,
  )
  const liveRun = useAppSelector((state) =>
    projectId ? (state.ui.autopilotLive[projectId] ?? null) : null,
  )

  const attached = (projectId ? state?.attached[projectId] ?? [] : []) as SeatId[]
  const piSeat = state?.seats.find((seat) => seat.id === 'pi') ?? null

  if (!isDesktop || !state) return null

  const toggle = async (seat: SeatProbe) => {
    if (!projectId) return
    const next = attached.includes(seat.id)
      ? attached.filter((id) => id !== seat.id)
      : [...attached, seat.id]
    setBusy(seat.id)
    setState({ ...state, attached: { ...state.attached, [projectId]: next } })
    const saved = await setSeats({ projectId, attached: next })
    if (saved) {
      setState((current) =>
        current
          ? { ...current, attached: saved.attached, models: saved.models, policies: saved.policies }
          : current,
      )
    }
    setBusy(null)
  }

  /** Stage 56 — 统一项目策略：approval + verification 改一次对整个项目生效。 */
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

  /** Stage 39 — switch this project's autopilot (always the pi seat) on/off. */
  const toggleAutopilot = async () => {
    if (!projectId) return
    await saveAutopilot(projectId, autopilot ? null : { prompt: '' })
  }

  const savePrompt = async () => {
    if (!projectId) return
    await setAutopilotPrompt(projectId, draft)
    setPromptOpen(false)
  }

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
      {piSeat ? (
        (() => {
          const status = seatStatus(piSeat)
          const on = attached.includes('pi')
          return (
            <button
              type="button"
              onClick={() => void toggle(piSeat)}
              disabled={!projectId || busy !== null || (!piSeat.installed && !on)}
              title={
                piSeat.installed
                  ? status === 'login'
                    ? t('seat.loginHint', { name: piSeat.label })
                    : t('seat.toggleHint', {
                        name: piSeat.label,
                        version: piSeat.version ?? '?',
                        state: on ? t('seat.on') : t('seat.off'),
                      })
                  : t('seat.missingHint', { name: piSeat.label })
              }
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-2 py-[3px] text-caption transition-colors',
                on
                  ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                  : 'border-line text-muted hover:border-line-strong hover:text-fg',
                !piSeat.installed && 'opacity-55',
              )}
            >
              <span className={cn('size-1.5 rounded-full', STATUS_DOT[status])} />
              <Terminal className="size-3" />
              <span className="font-mono">{piSeat.label}</span>
              {piSeat.version && !compact ? (
                <span className="text-caption text-muted">{piSeat.version}</span>
              ) : null}
              {status === 'login' ? <span className="text-caption text-warning">{t('seat.login')}</span> : null}
            </button>
          )
        })()
      ) : null}
      {projectId
        ? (() => {
            const policy = projectPolicyFor(state.projectPolicy, projectId)
            return (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title={`${t('projectPolicy.title')} — ${t('projectPolicy.hint')}`}
                    className="flex items-center gap-1 rounded-full border border-line px-1.5 py-[3px] text-caption text-muted transition-colors hover:text-fg"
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
            )
          })()
        : null}
      {withAutopilot && projectId && piSeat ? (
        <div className="flex items-center gap-1 rounded-full border border-line px-1.5 py-[2px]">
          <span className="text-caption uppercase tracking-wide text-muted">
            {t('autopilot.title')}
          </span>
          <button
            type="button"
            disabled={!piSeat.installed && !autopilot}
            onClick={() => void toggleAutopilot()}
            aria-pressed={Boolean(autopilot)}
            title={
              piSeat.installed ? t('autopilot.hint') : t('autopilot.blocked', { executor: 'pi', reason: 'NO_SEAT' })
            }
            className={cn(
              'rounded-full px-1.5 text-caption font-mono transition-colors',
              autopilot ? 'bg-accent text-accent-fg' : 'text-muted hover:bg-hover hover:text-fg',
              !piSeat.installed && !autopilot && 'opacity-45',
            )}
          >
            {autopilot ? '⚡' : '○'} pi
          </button>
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
                    autopilot.prompt ? 'text-accent' : 'text-muted hover:text-fg',
                  )}
                >
                  <Pencil className="size-2.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-80 space-y-2">
                <span className="block text-caption uppercase tracking-wide text-muted">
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
          title={
            liveRun?.workspace
              ? t('autopilot.workspace', {
                  branch: liveRun.workspace.branch ?? '—',
                  path: liveRun.workspace.path,
                })
              : t('autopilot.stop')
          }
          aria-label={t('autopilot.stop')}
          className="flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-[3px] text-caption font-medium text-warning transition-colors hover:bg-warning/20"
        >
          <Square className="size-2.5" />
          {liveRun?.workspace?.branch
            ? t('autopilot.runningBranch', { branch: liveRun.workspace.branch })
            : t('autopilot.running')}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => void refresh()}
        title={t('seat.refresh')}
        className="rounded-full border border-transparent p-1 text-muted transition-colors hover:border-line hover:text-fg"
      >
        <RefreshCw className={cn('size-3', busy === 'refresh' && 'animate-spin')} />
      </button>
    </div>
  )
}
