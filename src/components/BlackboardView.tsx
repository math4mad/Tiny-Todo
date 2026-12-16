/**
 * Stage 18 — 黑板面板。
 *
 * 三栏：协同任务、共享状态、资源与事件。数据经 bridge 走后端
 * `blackboard:state` / `blackboard:call`，与 MCP 工具是同一套 handler。
 * 浏览器模式（无桌面后端）下只展示空态，不影响页面打开。
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Activity, Boxes, ListChecks, Plus, RefreshCw, Send, Server, ShieldAlert } from 'lucide-react'
import { call, isDesktop } from '@/lib/bridge'
import { useT, type TranslateFn } from '@/i18n'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import type {
  BlackboardEntry,
  BlackboardEvent,
  BlackboardSnapshot,
  BlackboardTask,
  BlackboardTaskStatus,
} from '@/shared/blackboard'

interface ResourceView {
  level: 'ok' | 'warning' | 'critical'
  usedRatio: number
  concurrency: number
  active: number
  queued: number
  loaded: { model: string; lastUsedAt: string }[]
  reading: { rssBytes: number; systemTotalBytes: number; systemFreeBytes: number; at: string }
}

interface StateResponse {
  ok: boolean
  snapshot: BlackboardSnapshot | null
  resources: ResourceView | null
}

const STATUS_TONE: Record<BlackboardTaskStatus, string> = {
  open: 'bg-hover text-muted',
  claimed: 'bg-accent-soft text-accent',
  running: 'bg-accent-soft text-accent',
  done: 'bg-success/10 text-success',
  failed: 'bg-danger/10 text-danger',
  canceled: 'bg-hover text-muted',
}

const LEVEL_TONE: Record<ResourceView['level'], string> = {
  ok: 'text-success',
  warning: 'text-warning',
  critical: 'text-danger',
}

function formatBytes(value: number): string {
  if (!value) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = value
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i += 1
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}

function preview(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return value.length > 120 ? `${value.slice(0, 120)}…` : value
  try {
    const text = JSON.stringify(value)
    return text.length > 120 ? `${text.slice(0, 120)}…` : text
  } catch {
    return String(value)
  }
}

function Panel({
  title,
  icon: Icon,
  children,
  actions,
}: {
  title: string
  icon: typeof Boxes
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-panel">
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-4 py-2.5">
        <Icon className="size-4 text-muted" />
        <h3 className="text-[13px] font-semibold">{title}</h3>
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2" data-route-scroll="main">{children}</div>
    </section>
  )
}

function Empty({ label }: { label: string }) {
  return <p className="px-2 py-6 text-center text-[12px] text-muted">{label}</p>
}

export function BlackboardView() {
  const { t } = useT()
  const [snapshot, setSnapshot] = useState<BlackboardSnapshot | null>(null)
  const [resources, setResources] = useState<ResourceView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [title, setTitle] = useState('')
  const [entryKey, setEntryKey] = useState('')
  const [entryValue, setEntryValue] = useState('')

  async function refresh() {
    if (!isDesktop) return
    try {
      const res = await call<StateResponse>('blackboard:state', { cursor: 0 })
      if (!res) return
      setSnapshot(res.snapshot)
      setResources(res.resources)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  // 只在挂载时建立轮询；refresh 读取的都是最新快照。轮询体放在 effect 里，
  // 免得在调度它的那次渲染里写 state。
  useEffect(() => {
    if (!isDesktop) return
    let live = true
    const poll = async () => {
      try {
        const res = await call<StateResponse>('blackboard:state', { cursor: 0 })
        if (!live || !res) return
        setSnapshot(res.snapshot)
        setResources(res.resources)
        setError('')
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err))
      }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 3000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [])

  async function run(tool: string, args: Record<string, unknown>) {
    setBusy(tool)
    try {
      await call('blackboard:call', { tool, args })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const tasks = snapshot?.tasks ?? []
  const entries = snapshot?.entries ?? []
  const events = useMemo(() => [...(snapshot?.events ?? [])].reverse().slice(0, 60), [snapshot])

  async function publish(event: FormEvent) {
    event.preventDefault()
    const next = title.trim()
    if (!next) return
    await run('blackboard_publish_task', { title: next, actor: 'ui' })
    setTitle('')
  }

  async function writeEntry(event: FormEvent) {
    event.preventDefault()
    const key = entryKey.trim()
    if (!key) return
    let value: unknown = entryValue
    try {
      value = JSON.parse(entryValue)
    } catch {
      // 非 JSON 就按字符串写入
    }
    await run('blackboard_write', { key, value, actor: 'ui' })
    setEntryKey('')
    setEntryValue('')
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-6 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">{t('view.blackboard')}</h2>
          <p className="truncate text-[11px] text-muted">{t('blackboard.subtitle')}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <form onSubmit={publish} className="flex items-center gap-1.5">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('blackboard.publish')}
              className="h-8 w-44 rounded-md border border-line bg-panel px-2.5 text-[12px] outline-none focus:border-accent"
            />
            <Button type="submit" size="sm" disabled={!title.trim() || Boolean(busy)}>
              <Plus className="size-3.5" />
              {t('blackboard.publish')}
            </Button>
          </form>
          <Button variant="ghost" size="icon-sm" onClick={() => void refresh()} title={t('blackboard.refresh')}>
            <RefreshCw className={cn('size-4', busy === 'refresh' && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {!isDesktop ? (
        <p className="px-6 py-3 text-[12px] text-muted">黑板需要桌面后端；浏览器预览模式下只读空态。</p>
      ) : null}
      {error ? (
        <p className="flex items-center gap-1.5 px-6 py-2 text-[12px] text-danger">
          <ShieldAlert className="size-3.5" />
          {error}
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-5 lg:grid-cols-3">
        <Panel title={t('blackboard.tasks')} icon={ListChecks}>
          {tasks.length === 0 ? <Empty label={t('blackboard.empty')} /> : null}
          <ul className="space-y-1.5">
            {tasks.map((task) => (
              <TaskItem key={task.id} task={task} busy={busy} run={run} t={t} />
            ))}
          </ul>
        </Panel>

        <Panel title={t('blackboard.entries')} icon={Boxes}>
          <form onSubmit={writeEntry} className="mb-2 flex items-center gap-1.5">
            <input
              value={entryKey}
              onChange={(event) => setEntryKey(event.target.value)}
              placeholder={t('blackboard.key')}
              className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2 text-[11px] outline-none focus:border-accent"
            />
            <input
              value={entryValue}
              onChange={(event) => setEntryValue(event.target.value)}
              placeholder={t('blackboard.value')}
              className="h-7 min-w-0 flex-1 rounded-md border border-line bg-panel px-2 text-[11px] outline-none focus:border-accent"
            />
            <Button type="submit" size="icon-sm" variant="ghost" disabled={!entryKey.trim()} title={t('blackboard.write')}>
              <Send className="size-3.5" />
            </Button>
          </form>
          {entries.length === 0 ? <Empty label={t('blackboard.empty')} /> : null}
          <ul className="space-y-1.5">
            {entries.map((entry) => (
              <EntryItem key={entry.key} entry={entry} />
            ))}
          </ul>
        </Panel>

        <div className="flex min-h-0 flex-col gap-4">
          <Panel title={t('blackboard.resources')} icon={Server}>
            {resources ? (
              <div className="space-y-1.5 px-1 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted">{t('blackboard.level')}</span>
                  <span className={cn('font-semibold uppercase', LEVEL_TONE[resources.level])}>
                    {resources.level}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">{t('blackboard.progress')}</span>
                  <span className="tabular-nums">{(resources.usedRatio * 100).toFixed(0)}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-hover">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      resources.level === 'critical'
                        ? 'bg-danger'
                        : resources.level === 'warning'
                          ? 'bg-warning'
                          : 'bg-success',
                    )}
                    style={{ width: `${Math.min(100, resources.usedRatio * 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">RSS</span>
                  <span className="tabular-nums">{formatBytes(resources.reading.rssBytes)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">{t('blackboard.active')}</span>
                  <span className="tabular-nums">
                    {resources.active} / {resources.queued} · max {resources.concurrency}
                  </span>
                </div>
                <div className="pt-1 text-muted">{t('blackboard.loaded')}</div>
                {resources.loaded.length === 0 ? (
                  <div className="text-muted/70">—</div>
                ) : (
                  <ul className="space-y-0.5">
                    {resources.loaded.map((model) => (
                      <li key={model.model} className="truncate font-mono text-[10.5px]">
                        {model.model}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <Empty label={t('blackboard.empty')} />
            )}
          </Panel>

          <Panel title={t('blackboard.events')} icon={Activity}>
            {events.length === 0 ? <Empty label={t('blackboard.empty')} /> : null}
            <ul className="space-y-1">
              {events.map((event) => (
                <EventItem key={event.id} event={event} />
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  )
}

function TaskItem({
  task,
  busy,
  run,
  t,
}: {
  task: BlackboardTask
  busy: string
  run: (tool: string, args: Record<string, unknown>) => Promise<void>
  t: TranslateFn
}) {
  return (
    <li className="rounded-lg border border-line/60 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold', STATUS_TONE[task.status])}>
          {task.status}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{task.title}</span>
        <span className="shrink-0 text-[10px] text-muted">{task.assignee ?? '—'}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-hover">
          <div className="h-full rounded-full bg-accent" style={{ width: `${task.progress}%` }} />
        </div>
        <span className="w-8 shrink-0 text-right text-[10px] tabular-nums text-muted">{task.progress}%</span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        {task.status === 'open' ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={Boolean(busy)}
            onClick={() => void run('blackboard_claim_task', { id: task.id, agent: 'ui' })}
          >
            {t('blackboard.claim')}
          </Button>
        ) : null}
        {task.status === 'claimed' || task.status === 'running' ? (
          <Button
            size="sm"
            disabled={Boolean(busy)}
            onClick={() => void run('blackboard_complete_task', { id: task.id, result: { by: 'ui' }, actor: 'ui' })}
          >
            {t('blackboard.complete')}
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function EntryItem({ entry }: { entry: BlackboardEntry }) {
  return (
    <li className="rounded-lg border border-line/60 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium">{entry.key}</span>
        <span className="shrink-0 text-[10px] text-muted">v{entry.version}</span>
      </div>
      <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted">{preview(entry.value)}</p>
      <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted/80">
        <span className="truncate">{entry.writer}</span>
        {entry.tags.length ? <span className="truncate">#{entry.tags.join(' #')}</span> : null}
      </div>
    </li>
  )
}

function EventItem({ event }: { event: BlackboardEvent }) {
  return (
    <li className="flex items-start gap-2 px-1 py-0.5 text-[10.5px]">
      <span className="mt-1 size-1.5 shrink-0 rounded-full bg-accent/70" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="font-medium">{event.type}</span>
          <span className="truncate text-muted">{event.actor}</span>
          <span className="ml-auto shrink-0 tabular-nums text-muted/70">
            {event.at.slice(11, 19)}
          </span>
        </div>
        <p className="truncate font-mono text-muted/80">{preview(event.data)}</p>
      </div>
    </li>
  )
}
