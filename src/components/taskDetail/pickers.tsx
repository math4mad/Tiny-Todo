import { forwardRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown, Flag, Plus, Repeat2, Tag as TagIcon, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { POPOVER_ITEM } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectTags } from '@/store/selectors'
import { PRIORITY_COLORS, type Priority, type RepeatFreq, type Task } from '@/shared/types'
import { dayKey, formatDay } from '@/shared/dates'
import { makeTag } from '@/lib/tasks'
import { useT, type MessageKey } from '@/i18n'
import { PriorityFlag } from '../bits'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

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

export function DatePicker({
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
  // The offsets are resolved when the menu opens, not while rendering: a pick
  // from an hour-old render must not offer yesterday as "Tomorrow".
  const quick = [
    { label: t('date.today'), offset: 0 },
    { label: t('date.tomorrow'), offset: 86_400_000 },
    { label: t('date.inWeek'), offset: 7 * 86_400_000 },
  ]
  // Frozen at mount for the labels; the click resolves the real day.
  const [anchor] = useState(() => Date.now())
  const quickLabel = (offset: number) => dayKey(new Date(anchor + offset))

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
            onClick={() => choose(dayKey(new Date(Date.now() + option.offset)))}
            className={cn(POPOVER_ITEM, 'justify-between')}
          >
            {option.label}
            <span className="text-[11px] text-muted">{formatDay(quickLabel(option.offset), lang)}</span>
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

export function PriorityPicker({ value, onChange }: { value: Priority; onChange: (value: Priority) => void }) {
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

export function RepeatPicker({ task }: { task: Task }) {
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

export function TagPicker({ task }: { task: Task }) {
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
