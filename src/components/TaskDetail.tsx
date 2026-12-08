import { forwardRef, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AtSign,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Flag,
  GitBranch,
  Loader2,
  Monitor,
  NotebookPen,
  Pin,
  Plus,
  Repeat2,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { POPOVER_ITEM, SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectAgents,
  selectChatMessagesForProject,
  selectChatMessagesForTask,
  selectMemosForTask,
  selectProjectById,
  selectProjects,
  selectTags,
  selectTaskById,
} from '@/store/selectors'
import {
  PRIORITY_COLORS,
  type ChatAction,
  type ChatMessage,
  type Priority,
  type RepeatFreq,
  type Task,
} from '@/shared/types'
import { dayKey, formatDay, formatDateTime } from '@/shared/dates'
import { projectUri, taskUri } from '@/shared/uri'
import { makeChatMessage, makeMemo, makeTag, makeTask } from '@/lib/tasks'
import { isDesktop, sendChat } from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { currentMachine } from '@/lib/env'
import { markdown } from '@/lib/markdown'
import { useT, type MessageKey } from '@/i18n'
import { TodoCheckbox, PriorityFlag, TagChip } from './bits'
import { Button } from './ui/button'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Dialog, DialogContent } from './ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Textarea } from './ui/input'
import { Input } from './ui/input'

const Pill = forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean
  }
>(function Pill({ children, active, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'inline-flex h-[27px] items-center gap-1.5 rounded-sm border px-2.5 text-[11.5px] font-medium transition-all duration-150 active:scale-[0.98]',
        active
          ? 'border-accent/20 bg-accent-soft text-accent'
          : 'border-line bg-panel/80 text-soft shadow-[0_1px_1px_hsl(var(--shadow-color)/0.03)] hover:border-line-strong hover:bg-hover',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
})

function DatePicker({
  value,
  onChange,
  label,
  allowSomeday = false,
  tone,
}: {
  value: string | null
  onChange: (value: string | null) => void
  label: string
  allowSomeday?: boolean
  tone?: 'danger'
}) {
  const { t, lang } = useT()
  const [open, setOpen] = useState(false)
  const isSomeday = value === 'someday'
  const quick = [
    { label: t('date.today'), value: dayKey() },
    { label: t('date.tomorrow'), value: dayKey(new Date(Date.now() + 86_400_000)) },
    { label: t('date.inWeek'), value: dayKey(new Date(Date.now() + 7 * 86_400_000)) },
  ]

  const choose = (next: string | null) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Pill active={Boolean(value)} className={cn(value && tone === 'danger' && 'border-danger/30 bg-danger/10 text-danger')}>
          <CalendarDays className="size-3.5" />
          {value ? (isSomeday ? t('date.someday') : formatDay(value, lang)) : label}
          <ChevronDown className="size-3 opacity-60" />
        </Pill>
      </PopoverTrigger>
      <PopoverContent className="w-[232px] p-1.5">
        {quick.map((option) => (
          <button
            key={option.label}
            type="button"
            onClick={() => choose(option.value)}
            className={cn(POPOVER_ITEM, 'justify-between')}
          >
            {option.label}
            <span className="text-[11px] text-muted">{formatDay(option.value, lang)}</span>
          </button>
        ))}
        {allowSomeday ? (
          <button
            type="button"
            onClick={() => choose('someday')}
            className={cn(POPOVER_ITEM, 'justify-between')}
          >
            {t('date.someday')}
          </button>
        ) : null}
        <div className="my-1 h-px bg-line" />
        <div className="px-1.5 py-1">
          <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-muted">{t('date.pick')}</div>
          <input
            type="date"
            value={value && value !== 'someday' ? value : ''}
            onChange={(event) => choose(event.target.value || null)}
            className="h-7 w-full rounded-md border border-line bg-panel px-2 text-[12px] text-fg outline-none focus:border-accent/60"
          />
        </div>
        {value ? (
          <>
            <div className="my-1 h-px bg-line" />
            <button
              type="button"
              onClick={() => choose(null)}
              className={cn(POPOVER_ITEM, 'text-danger hover:bg-danger/10')}
            >
              <X className="size-3.5" /> {t('common.clear')}
            </button>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

function PriorityPicker({ value, onChange }: { value: Priority; onChange: (value: Priority) => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const options: { label: string; value: Priority }[] = [
    { label: t('priority.none'), value: 0 },
    { label: t('priority.low'), value: 1 },
    { label: t('priority.medium'), value: 2 },
    { label: t('priority.high'), value: 3 },
  ]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Pill active={value > 0}>
          <PriorityFlag value={value} />
          {value === 0 ? t('detail.priority') : value === 1 ? t('priority.low') : value === 2 ? t('priority.medium') : t('priority.high')}
          <ChevronDown className="size-3 opacity-60" />
        </Pill>
      </PopoverTrigger>
      <PopoverContent className="w-[180px] p-1.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              onChange(option.value)
              setOpen(false)
            }}
            className={POPOVER_ITEM}
          >
            <Flag
              className="size-3.5"
              style={
                option.value === 0
                  ? { color: 'var(--muted)' }
                  : { color: PRIORITY_COLORS[option.value], fill: PRIORITY_COLORS[option.value] }
              }
            />
            {option.label}
            {option.value === value ? <Check className="ml-auto size-3.5 text-accent" /> : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

const REPEAT_OPTIONS: { labelKey: MessageKey; value: RepeatFreq | null }[] = [
  { labelKey: 'repeat.never', value: null },
  { labelKey: 'repeat.daily', value: 'daily' },
  { labelKey: 'repeat.weekly', value: 'weekly' },
  { labelKey: 'repeat.monthly', value: 'monthly' },
  { labelKey: 'repeat.yearly', value: 'yearly' },
]

const REPEAT_SHORT: Record<RepeatFreq, MessageKey> = {
  daily: 'repeat.dailyShort',
  weekly: 'repeat.weeklyShort',
  monthly: 'repeat.monthlyShort',
  yearly: 'repeat.yearlyShort',
}

function RepeatPicker({ task }: { task: Task }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [open, setOpen] = useState(false)
  const current = task.repeat?.freq ?? null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Pill active={current !== null}>
          <Repeat2 className="size-3.5" />
          {current === null ? t('detail.repeat') : t(REPEAT_SHORT[current])}
          <ChevronDown className="size-3 opacity-60" />
        </Pill>
      </PopoverTrigger>
      <PopoverContent className="w-[170px] p-1.5">
        {REPEAT_OPTIONS.map((option) => (
          <button
            key={option.labelKey}
            type="button"
            onClick={() => {
              dispatch(
                entitiesActions.taskUpdated({
                  id: task.id,
                  patch: { repeat: option.value ? { freq: option.value, interval: 1 } : null },
                }),
              )
              setOpen(false)
            }}
            className={cn(POPOVER_ITEM, 'justify-between')}
          >
            {t(option.labelKey)}
            {current === option.value ? <Check className="size-3.5 text-accent" /> : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function TagPicker({ task }: { task: Task }) {
  const { t, tn } = useT()
  const dispatch = useAppDispatch()
  const tags = useAppSelector(selectTags)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')

  const toggle = (tagId: string) => {
    const next = task.tagIds.includes(tagId)
      ? task.tagIds.filter((id) => id !== tagId)
      : [...task.tagIds, tagId]
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { tagIds: next } }))
  }

  const create = () => {
    const title = draft.trim()
    if (!title) return
    const tag = makeTag({ title })
    dispatch(entitiesActions.tagCreated(tag))
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { tagIds: [...task.tagIds, tag.id] } }))
    setDraft('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Pill active={task.tagIds.length > 0}>
          <TagIcon className="size-3.5" />
          {task.tagIds.length > 0 ? tn('detail.tagsCount', task.tagIds.length) : t('detail.tags')}
          <ChevronDown className="size-3 opacity-60" />
        </Pill>
      </PopoverTrigger>
      <PopoverContent className="w-[210px] p-1.5">
        <div className="max-h-52 overflow-y-auto">
          {tags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              onClick={() => toggle(tag.id)}
              className={POPOVER_ITEM}
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: tag.color }} />
              {tag.title}
              {task.tagIds.includes(tag.id) ? <Check className="ml-auto size-3.5 text-accent" /> : null}
            </button>
          ))}
          {tags.length === 0 ? <div className="px-2 py-2 text-[12px] text-muted">{t('detail.noTags')}</div> : null}
        </div>
        <div className="mt-1 flex items-center gap-1 border-t border-line pt-1.5">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              }
            }}
            placeholder={t('detail.newTagPlaceholder')}
            className="h-7 min-w-0 flex-1 rounded-md px-2 text-[12px] outline-none placeholder:text-muted/70"
          />
          <Button variant="ghost" size="icon-sm" onClick={create} disabled={!draft.trim()}>
            <Plus className="size-3.5" />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Checklist({ task }: { task: Task }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [draft, setDraft] = useState('')
  const done = task.checklist.filter((item) => item.done).length
  const pct = task.checklist.length === 0 ? 0 : (done / task.checklist.length) * 100

  const update = (items: Task['checklist']) => {
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { checklist: items } }))
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className={cn('flex items-center gap-2', SECTION_LABEL)}>
          {t('detail.checklist')}
          {task.checklist.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {done}/{task.checklist.length}
            </span>
          ) : null}
        </div>
      </div>

      {task.checklist.length > 0 ? (
        <div className="mb-2.5 h-[3px] overflow-hidden rounded-full bg-line">
          <motion.div
            className="h-full rounded-full bg-accent"
            animate={{ width: `${pct}%` }}
            transition={{ type: 'spring', stiffness: 220, damping: 28 }}
          />
        </div>
      ) : null}

      <div className="space-y-0.5">
        {task.checklist.map((item) => (
          <div key={item.id} className="group flex items-center gap-2 rounded-md px-1 py-[3px]">
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              onClick={() =>
                update(task.checklist.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)))
              }
              className={cn(
                'flex size-[15px] shrink-0 items-center justify-center rounded-full border transition-colors',
                item.done ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong hover:border-accent',
              )}
            >
              {item.done ? <Check className="size-2.5" strokeWidth={3.5} /> : null}
            </button>
            <input
              value={item.title}
              onChange={(event) =>
                update(
                  task.checklist.map((entry) =>
                    entry.id === item.id ? { ...entry, title: event.target.value } : entry,
                  ),
                )
              }
              className={cn(
                'h-6 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none',
                item.done && 'text-muted line-through',
              )}
            />
            <button
              type="button"
              onClick={() => update(task.checklist.filter((entry) => entry.id !== item.id))}
              className="rounded p-0.5 text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
              aria-label={t('detail.removeChecklist')}
            >
              <X className="size-3" />
            </button>
          </div>
        ))}
      </div>

      <div className="mt-1 flex items-center gap-2 rounded-md px-1">
        <Plus className="size-3.5 text-muted/70" />
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && draft.trim()) {
              event.preventDefault()
              update([
                ...task.checklist,
                { id: `check_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: draft.trim(), done: false },
              ])
              setDraft('')
            }
          }}
          placeholder={t('detail.addChecklistItem')}
          className="h-6 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted/60"
        />
      </div>
    </div>
  )
}

/**
 * Stage 12 — where the work landed. Three free-text fields, not pickers: the
 * commit is whatever hash the tree shows, the model may be one this machine has
 * never configured, and the machine may be another Mac. `本机` fills this one.
 */
function WorkSection({ task, patch }: { task: Task; patch: (changes: Partial<Task>) => void }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const field =
    'h-7 min-w-0 flex-1 rounded-md border border-transparent bg-hover/45 px-2 text-[12px] outline-none transition-colors placeholder:text-muted/50 focus:border-accent/30 focus:bg-panel'

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className={cn('mb-1.5', SECTION_LABEL)}>
        {t('detail.work')}
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <GitBranch className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.commit}
            onChange={(event) => patch({ commit: event.target.value.trim() })}
            placeholder={t('detail.commitPlaceholder')}
            spellCheck={false}
            className={cn(field, 'font-mono')}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Cpu className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.model}
            onChange={(event) => patch({ model: event.target.value })}
            placeholder={t('detail.modelPlaceholder')}
            className={field}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Monitor className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.machine}
            onChange={(event) => patch({ machine: event.target.value })}
            placeholder={t('detail.machinePlaceholder')}
            className={field}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void currentMachine().then((name) => {
                if (!name) {
                  dispatch(uiActions.showToast({ message: t('detail.machineUnknown') }))
                  return
                }
                patch({ machine: name })
              })
            }}
          >
            {t('detail.thisMachine')}
          </Button>
        </div>
      </div>
      {task.projectId ? (
        <button
          type="button"
          onClick={() => {
            dispatch(uiActions.setView({ kind: 'project', id: task.projectId ?? undefined }))
            dispatch(uiActions.setProjectTab({ projectId: task.projectId ?? '', tab: 'git' }))
            dispatch(uiActions.setDetailOpen(false))
          }}
          className="mt-1.5 flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-accent"
        >
          <GitBranch className="size-3" />
          {t('detail.openGit')}
        </button>
      ) : null}
    </div>
  )
}

function MemoSection({ task }: { task: Task }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const memos = useAppSelector((state) => selectMemosForTask(state, task.id))

  const create = () => {
    const memo = makeMemo({ taskId: task.id })
    dispatch(entitiesActions.memoCreated(memo))
    dispatch(uiActions.openMemo(memo.id))
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className={cn('flex items-center gap-2', SECTION_LABEL)}>
          {t('memo.memos')}
          {memos.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {tn('memo.count', memos.length)}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={create}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          <Plus className="size-3" /> {t('memo.new')}
        </button>
      </div>

      {memos.length === 0 ? (
        <button
          type="button"
          onClick={create}
          className="flex w-full flex-col items-start gap-1 rounded-lg border border-dashed border-line px-3 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft/40"
        >
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-soft">
            <NotebookPen className="size-3.5 text-muted" /> {t('memo.empty')}
          </span>
          <span className="text-[11px] text-muted">{t('memo.emptyHint')}</span>
        </button>
      ) : (
        <div className="space-y-1">
          {memos.map((memo) => {
            const excerpt = markdown.plain(memo.body, 88)
            return (
              <button
                key={memo.id}
                type="button"
                onClick={() => dispatch(uiActions.openMemo(memo.id))}
                className="group flex w-full items-start gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-line hover:bg-hover"
              >
                <NotebookPen className="mt-[2px] size-3.5 shrink-0 text-muted/70 group-hover:text-accent" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[12.5px] font-medium text-fg">
                      {memo.title.trim() || t('memo.untitled')}
                    </span>
                    {memo.pinned ? <Pin className="size-2.5 shrink-0 text-accent" /> : null}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-[1.45] text-muted">
                    {excerpt || t('memo.noContent')}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-muted/70">
                    {formatDateTime(memo.updatedAt, lang)}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * The to-do's conversation with an agent. Messages are persisted in the shared
 * library (so every device sees one thread); an @mention asks the built-in
 * agents to reply through `/api/chat/send`, and an agent may attach an action
 * the user can apply in one click.
 */
export type ChatScope =
  | { kind: 'task'; taskId: string; projectId: string | null }
  | { kind: 'project'; projectId: string }

export function ChatThread({ scope, tall = false }: { scope: ChatScope; tall?: boolean }) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const task = useAppSelector((state) =>
    scope.kind === 'task' ? selectTaskById(state, scope.taskId) : null,
  )
  const project = useAppSelector((state) => selectProjectById(state, scope.projectId))
  const messages = useAppSelector((state) =>
    scope.kind === 'task'
      ? selectChatMessagesForTask(state, scope.taskId)
      : selectChatMessagesForProject(state, scope.projectId),
  )
  const agents = useAppSelector(selectAgents)
  const scopeKey = scope.kind === 'task' ? scope.taskId : scope.projectId
  const enabledAgents = useMemo(() => agents.filter((agent) => agent.enabled), [agents])
  const [draft, setDraft] = useState('')
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null)
  const [thinking, setThinking] = useState(false)
  const [applied, setApplied] = useState<Set<string>>(new Set())
  const [newIds, setNewIds] = useState<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const knownCount = useRef(0)
  const readMarked = useRef('')

  useEffect(() => {
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages.length])

  // Stage 3: remember what was already read per thread; show a "new" dot once.
  useEffect(() => {
    if (messages.length === 0 || readMarked.current === scopeKey) return
    readMarked.current = scopeKey
    const key = `todo.chat.read.${scope.kind}.${scopeKey}`
    const lastRead = Number(localStorage.getItem(key) ?? 0)
    setNewIds(
      new Set(
        messages
          .filter((message) => message.sender === 'agent' && Date.parse(message.createdAt) > lastRead)
          .map((message) => message.id),
      ),
    )
    localStorage.setItem(key, String(Date.now()))
  }, [scope.kind, scopeKey, messages])

  useEffect(() => {
    knownCount.current = 0
  }, [scopeKey])

  // A reply that arrives while the dialog is open gets a toast, like any push.
  useEffect(() => {
    if (messages.length > knownCount.current && knownCount.current > 0) {
      const last = messages[messages.length - 1]
      if (last.sender === 'agent' && !last.meta?.errorCode) {
        dispatch(
          uiActions.showToast({
            message: t('chat.newReply', { name: last.agentName || t('chat.agent') }),
          }),
        )
      }
    }
    knownCount.current = messages.length
  }, [dispatch, messages, t])

  // Web: listen for chat changes instead of waiting for the 4s poll.
  useEffect(() => {
    if (isDesktop || typeof EventSource === 'undefined') return
    let source: EventSource | null = null
    try {
      source = new EventSource('/api/chat/events')
      const onChat = (event: Event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as {
            taskId?: string | null
            projectId?: string | null
          }
          const sameScope =
            scope.kind === 'task'
              ? !data.taskId || data.taskId === scope.taskId
              : data.projectId === scope.projectId
          if (sameScope) void refreshFromServer()
        } catch {
          // ignore malformed events
        }
      }
      source.addEventListener('chat', onChat)
      return () => {
        source?.removeEventListener('chat', onChat)
        source?.close()
      }
    } catch {
      return undefined
    }
  }, [scope.kind, scope.projectId, scopeKey])

  const mentionOptions = useMemo(() => {
    if (!mention) return []
    const query = mention.query.toLowerCase()
    return enabledAgents
      .filter((agent) => agent.name.toLowerCase().includes(query) || agent.id.toLowerCase().includes(query))
      .slice(0, 6)
  }, [enabledAgents, mention])

  const pickAgentIds = (text: string): string[] => {
    const mentions = [...text.matchAll(/@([^\s@]+)/g)].map((match) => match[1].toLowerCase())
    if (mentions.length === 0) return []
    const ids = new Set<string>()
    for (const name of mentions) {
      if (name === 'all' || name === 'agents') {
        for (const agent of enabledAgents) ids.add(agent.id)
        continue
      }
      if (name === 'agent') {
        if (enabledAgents[0]) ids.add(enabledAgents[0].id)
        continue
      }
      const hit = enabledAgents.find(
        (agent) => agent.name.toLowerCase() === name || agent.id.toLowerCase() === name,
      )
      if (hit) ids.add(hit.id)
    }
    // An @ we could not resolve still means "ask someone": use the default.
    if (ids.size === 0 && enabledAgents[0]) ids.add(enabledAgents[0].id)
    return [...ids]
  }

  const ask = async (text: string, agentIds: string[]) => {
    setThinking(true)
    try {
      await sendChat({
        taskId: task?.id,
        projectId: scope.projectId ?? undefined,
        text,
        agentIds,
      })
      await refreshFromServer()
    } catch (error) {
      dispatch(
        uiActions.showToast({
          message: t('chat.sendFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        }),
      )
    } finally {
      setThinking(false)
    }
  }

  const send = () => {
    const content = draft.trim()
    if (!content) return
    dispatch(
      entitiesActions.chatMessageCreated(
        makeChatMessage({
          taskId: task?.id ?? null,
          projectId: scope.projectId,
          content,
        }),
      ),
    )
    setDraft('')
    setMention(null)
    if (!/@[^\s@]+/.test(content)) return
    if (enabledAgents.length === 0) {
      dispatch(uiActions.showToast({ message: t('chat.noAgent') }))
      return
    }
    const ids = pickAgentIds(content)
    if (ids.length === 0) return
    void ask(content, ids)
  }

  const retry = (message: ChatMessage) => {
    const index = messages.findIndex((item) => item.id === message.id)
    const previous = [...messages.slice(0, index)].reverse().find((item) => item.sender === 'user')
    if (!previous) return
    const ids = message.agentId ? [message.agentId] : enabledAgents.map((agent) => agent.id)
    if (ids.length === 0) return
    void ask(previous.content, ids)
  }

  const applyMention = (name: string) => {
    if (!mention) return
    const next = `${draft.slice(0, mention.start)}@${name} ${draft.slice(mention.end)}`
    setDraft(next)
    setMention(null)
    requestAnimationFrame(() => {
      const element = inputRef.current
      if (!element) return
      element.focus()
      const caret = mention.start + name.length + 2
      element.setSelectionRange(caret, caret)
    })
  }

  const actionLabel = (action: ChatAction): string => {
    switch (action.type) {
      case 'complete_task':
        return t('chat.action.complete')
      case 'update_status':
        return t('chat.action.status', { stage: String(action.payload.stage ?? '') })
      case 'add_memo':
        return t('chat.action.memo', { title: String(action.payload.title ?? '') })
      case 'create_subtask':
        return t('chat.action.subtask', { title: String(action.payload.title ?? '') })
      default:
        return ''
    }
  }

  const canApply = (action: ChatAction): boolean =>
    action.type === 'create_subtask' || Boolean(task)

  const applyAction = (message: ChatMessage) => {
    const action = message.action
    if (!action || !canApply(action)) return
    if (action.type === 'complete_task' && task) {
      if (task.status === 'open') dispatch(entitiesActions.taskCompletionToggled(task.id))
    } else if (action.type === 'update_status' && task) {
      const stage = action.payload.stage
      if (stage === 'inbox' || stage === 'todo' || stage === 'doing' || stage === 'done') {
        dispatch(entitiesActions.taskStageChanged({ id: task.id, stage }))
      }
    } else if (action.type === 'add_memo' && task) {
      dispatch(
        entitiesActions.memoCreated(
          makeMemo({
            taskId: task.id,
            title: String(action.payload.title ?? ''),
            body: String(action.payload.body ?? ''),
          }),
        ),
      )
    } else if (action.type === 'create_subtask') {
      dispatch(
        entitiesActions.taskCreated(
          makeTask({
            title: String(action.payload.title ?? '') || task?.title || project?.title || 'New to-do',
            projectId: task?.projectId ?? scope.projectId,
            notes: task ? `来自「${task.title}」` : '来自项目对话',
          }),
        ),
      )
    }
    setApplied((previous) => new Set(previous).add(message.id))
  }

  const copyPrompt = () => {
    const uri = task ? taskUri(project, task.id) : project ? projectUri(project) : ''
    if (!uri) return
    const prompt = `@agent complete ${uri}`
    void navigator.clipboard?.writeText(prompt).then(() => {
      dispatch(uiActions.showToast({ message: t('chat.promptCopied', { prompt }) }))
    })
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className={cn('flex items-center gap-2', SECTION_LABEL)}>
          <Bot className="size-3.5" />
          {t('chat.title')}
          {messages.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {messages.length}
            </span>
          ) : null}
          {newIds.size > 0 ? (
            <span className="rounded-full bg-accent-soft px-1.5 text-[10px] font-medium text-accent">
              {newIds.size} {t('chat.new')}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={copyPrompt}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          <AtSign className="size-3" /> {t('chat.copyPrompt')}
        </button>
      </div>

      <div
        ref={listRef}
        className={cn(
          'space-y-2 overflow-y-auto rounded-lg border border-line bg-panel/50 p-2.5',
          tall ? 'max-h-[min(60vh,560px)]' : 'max-h-64',
        )}
      >
        {messages.length === 0 ? (
          <div className="rounded-md border border-dashed border-line px-3 py-3 text-center">
            <div className="text-[12px] font-medium text-soft">{t('chat.empty')}</div>
            <div className="mt-0.5 text-[11px] text-muted">{t('chat.emptyHint')}</div>
          </div>
        ) : (
          messages.map((message) => {
            const mine = message.sender === 'user'
            const failed = Boolean(message.meta?.errorCode)
            return (
              <div key={message.id} className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
                <div className="mb-0.5 flex items-center gap-1.5 px-0.5 text-[10px] text-muted/80">
                  <span>{mine ? t('chat.you') : message.agentName || t('chat.agent')}</span>
                  <span>{formatDateTime(message.createdAt, lang)}</span>
                  {newIds.has(message.id) ? <span className="size-1 rounded-full bg-accent" /> : null}
                </div>
                <div
                  className={cn(
                    'max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5 text-[12.5px] leading-[1.55]',
                    mine
                      ? 'bg-accent text-accent-fg'
                      : failed
                        ? 'border border-danger/30 bg-danger/5 text-danger'
                        : 'border border-line bg-hover/60 text-fg',
                  )}
                >
                  {message.content}
                </div>
                {failed ? (
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="text-[10px] text-danger/80">
                      {t('chat.error', { code: message.meta?.errorCode ?? '' })}
                    </span>
                    <button
                      type="button"
                      onClick={() => retry(message)}
                      className="flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-accent transition-colors hover:bg-accent-soft"
                    >
                      <RotateCcw className="size-2.5" /> {t('chat.retry')}
                    </button>
                  </div>
                ) : null}
                {message.action ? (
                  <div className="mt-1 flex max-w-[85%] items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-1.5">
                    <Sparkles className="size-3 shrink-0 text-accent" />
                    <span className="min-w-0 flex-1 truncate text-[11px] text-soft">
                      {actionLabel(message.action)}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={applied.has(message.id) || !canApply(message.action)}
                      onClick={() => applyAction(message)}
                    >
                      {applied.has(message.id) ? t('chat.action.applied') : t('chat.action.apply')}
                    </Button>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
        {thinking ? (
          <div className="flex items-center gap-1.5 px-1 text-[11px] text-muted">
            <Loader2 className="size-3 animate-spin" /> {t('chat.agentThinking')}
          </div>
        ) : null}
      </div>

      <div className="relative mt-2 flex items-end gap-1.5">
        {mention && mentionOptions.length > 0 ? (
          <div className="absolute bottom-full left-0 z-20 mb-1 w-56 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-[0_10px_30px_hsl(var(--shadow-color)/0.18)]">
            {mentionOptions.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault()
                  applyMention(agent.name)
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] text-soft transition-colors hover:bg-hover"
              >
                <Bot className="size-3.5 text-muted" />
                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                <span className="text-[10px] text-muted">{agent.role}</span>
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          ref={inputRef}
          value={draft}
          rows={2}
          onChange={(event) => {
            const value = event.target.value
            setDraft(value)
            const caret = event.target.selectionStart ?? value.length
            const match = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))
            setMention(
              match
                ? { query: match[1], start: caret - match[1].length - 1, end: caret }
                : null,
            )
          }}
          onKeyDown={(event) => {
            if (mention) {
              if (event.key === 'Escape') {
                event.preventDefault()
                setMention(null)
                return
              }
              if (event.key === 'Enter' && mentionOptions[0]) {
                event.preventDefault()
                applyMention(mentionOptions[0].name)
                return
              }
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }}
          placeholder={t('chat.placeholder')}
          className="min-h-[38px] min-w-0 flex-1 resize-none rounded-md border border-transparent bg-hover/45 px-2.5 py-2 text-[12.5px] leading-[1.5] outline-none transition-colors placeholder:text-muted/60 focus:border-accent/25 focus:bg-panel"
        />
        <Button
          variant="secondary"
          size="icon-sm"
          onClick={send}
          disabled={!draft.trim() || thinking}
          title={t('chat.send')}
        >
          <SendHorizontal className="size-3.5" />
        </Button>
      </div>
      <div className="mt-1 px-1 text-[10px] text-muted/70">{t('chat.mentionHint')}</div>
    </div>
  )
}

export function TaskDetail() {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const taskId = useAppSelector((state) => state.ui.selectedTaskId)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const task = useAppSelector((state) => selectTaskById(state, taskId))
  const memos = useAppSelector((state) => selectMemosForTask(state, taskId))
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const titleRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const element = titleRef.current
    if (!element) return
    element.style.height = '0px'
    element.style.height = `${element.scrollHeight}px`
  }, [task?.id, task?.title])

  const patch = (changes: Partial<Task>) => {
    if (!task) return
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: changes }))
  }

  const duplicate = () => {
    if (!task) return
    const copy = makeTask({
      title: `${task.title} ${t('detail.copySuffix')}`,
      notes: task.notes,
      projectId: task.projectId,
      tagIds: task.tagIds,
      when: task.when,
      deadline: task.deadline,
      priority: task.priority,
      checklist: task.checklist.map((item) => ({ ...item, id: `check_${Math.random().toString(36).slice(2, 10)}`, done: false })),
      repeat: task.repeat,
    })
    dispatch(entitiesActions.taskCreated(copy))
    for (const memo of memos) {
      dispatch(
        entitiesActions.memoCreated(
          makeMemo({ taskId: copy.id, title: memo.title, body: memo.body }),
        ),
      )
    }
    dispatch(uiActions.selectTask(copy.id))
  }

  const remove = () => {
    if (!task) return
    dispatch(entitiesActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: t('task.deleted', { title: task.title }), taskId: task.id }))
    dispatch(uiActions.selectTask(null))
  }

  return (
    <Dialog
      open={detailOpen && Boolean(task)}
      onOpenChange={(next) => {
        if (!next) dispatch(uiActions.setDetailOpen(false))
      }}
    >
      <DialogContent
        showClose={false}
        className="flex max-h-[86vh] w-[min(94vw,560px)] flex-col overflow-hidden p-0"
      >
        {task ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-[62px] shrink-0 items-center gap-2 border-b border-line px-5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">{t('detail.todo')}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" className="text-muted" onClick={duplicate} title={t('detail.duplicate')}>
                  <Copy className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="text-muted" onClick={remove} title={t('detail.delete')}>
                  <Trash2 className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted"
                  onClick={() => dispatch(uiActions.setDetailOpen(false))}
                  title={t('detail.closeDetails')}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-12 pt-5">
              <div className="flex items-start gap-2.5">
                <TodoCheckbox
                  checked={task.status !== 'open'}
                  priority={task.priority}
                  onToggle={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}
                  className="mt-[3px]"
                />
                <textarea
                  ref={titleRef}
                  value={task.title}
                  rows={1}
                  onChange={(event) => patch({ title: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  className={cn(
                    'min-h-[26px] w-full resize-none bg-transparent text-[18px] font-bold leading-[25px] tracking-[-0.028em] outline-none',
                    task.status !== 'open' && 'text-muted line-through',
                  )}
                />
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                <DatePicker
                  value={task.when}
                  onChange={(value) => patch({ when: value })}
                  label={t('detail.when')}
                  allowSomeday
                />
                <DatePicker
                  value={task.deadline}
                  onChange={(value) => patch({ deadline: value })}
                  label={t('detail.deadline')}
                  tone="danger"
                />
                <RepeatPicker task={task} />
                <PriorityPicker value={task.priority} onChange={(value) => patch({ priority: value })} />
                <TagPicker task={task} />
              </div>

              <div className="mt-4 space-y-1.5">
                <div className={SECTION_LABEL}>{t('detail.project')}</div>
                <Select
                  value={task.projectId ?? 'none'}
                  onValueChange={(value) => patch({ projectId: value === 'none' ? null : value })}
                >
                  <SelectTrigger className="h-9 rounded-md bg-panel/80 shadow-[0_1px_2px_hsl(var(--shadow-color)/0.04)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('detail.inbox')}</SelectItem>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        <span className="flex items-center gap-2">
                          <span className="size-2 rounded-full" style={{ backgroundColor: project.color }} />
                          {project.title}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {task.tagIds.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {task.tagIds.map((tagId) => {
                    const tag = tags.find((item) => item.id === tagId)
                    if (!tag) return null
                    return (
                      <TagChip
                        key={tag.id}
                        tag={tag}
                        onRemove={() => patch({ tagIds: task.tagIds.filter((id) => id !== tag.id) })}
                      />
                    )
                  })}
                </div>
              ) : null}

              <div className="mt-4">
                <div className={cn('mb-1.5', SECTION_LABEL)}>{t('detail.notes')}</div>
                <Textarea
                  value={task.notes}
                  onChange={(event) => patch({ notes: event.target.value })}
                  placeholder={t('detail.notesPlaceholder')}
                  rows={4}
                  className="rounded-md border-transparent bg-hover/45 px-3 py-2.5 text-[13px] leading-[1.65] shadow-none focus:border-accent/25 focus:bg-panel focus:ring-[3px] focus:ring-accent/[0.08]"
                />
              </div>

              <WorkSection task={task} patch={patch} />

              <div className="mt-5 border-t border-line pt-4">
                <MemoSection task={task} />
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <ChatThread
                  scope={{ kind: 'task', taskId: task.id, projectId: task.projectId }}
                />
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <Checklist task={task} />
              </div>

              <div className="mt-6 space-y-1 border-t border-line pt-3 text-[10.5px] text-muted/80">
                <div>{t('detail.created', { date: formatDateTime(task.createdAt, lang) })}</div>
                <div>{t('detail.updated', { date: formatDateTime(task.updatedAt, lang) })}</div>
                {task.completedAt ? <div>{t('detail.completedAt', { date: formatDateTime(task.completedAt, lang) })}</div> : null}
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
