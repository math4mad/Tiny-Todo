import { useEffect, useRef, useState } from 'react'
import { CornerDownLeft, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { useT } from '@/i18n'
import { selectView } from '@/store/selectors'
import { useCreateTask } from '@/hooks/useCreateTask'
import { Kbd } from './bits'

export function focusQuickAdd() {
  window.dispatchEvent(new CustomEvent('todo:focus-add'))
}

export function QuickAdd() {
  const createTask = useCreateTask()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    const handler = () => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('todo:focus-add', handler)
    return () => window.removeEventListener('todo:focus-add', handler)
  }, [])

  const placeholder =
    view.kind === 'today'
      ? t('quickAdd.today')
      : view.kind === 'inbox'
        ? t('quickAdd.inbox')
        : view.kind === 'upcoming'
          ? t('quickAdd.upcoming')
          : view.kind === 'someday'
            ? t('quickAdd.someday')
            : t('quickAdd.default')

  const submit = () => {
    const text = value.trim()
    if (!text) return
    createTask(text)
    setValue('')
    inputRef.current?.focus()
  }

  return (
    <div
      className={cn(
        'mb-1 mt-1 flex h-10 items-center gap-2.5 rounded-md px-2.5 transition-[background-color,box-shadow] duration-200',
        focused
          ? 'bg-panel shadow-[0_0_0_1px_color-mix(in_oklab,var(--accent)_30%,transparent),0_2px_10px_hsl(var(--shadow-color)/0.07)]'
          : 'hover:bg-hover/55',
      )}
    >
      <span
        className={cn(
          'flex size-[20px] shrink-0 items-center justify-center rounded-full border border-dashed transition-colors',
          focused ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line-strong text-muted/70',
        )}
      >
        <Plus className="size-3.5" strokeWidth={2.2} />
      </span>
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            submit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setValue('')
            inputRef.current?.blur()
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-fg outline-none placeholder:text-muted/65"
      />
      {focused || value ? (
        <span className="flex items-center gap-1 text-[10px] text-muted/80">
          <CornerDownLeft className="size-3" />
          <span>{t('quickAdd.hintAdd')}</span>
        </span>
      ) : (
        <span className="flex items-center gap-1">
          <Kbd>⌘</Kbd>
          <Kbd>N</Kbd>
        </span>
      )}
    </div>
  )
}
