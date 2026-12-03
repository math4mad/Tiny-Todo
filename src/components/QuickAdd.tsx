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
        'mt-1 flex h-9 items-center gap-2 rounded-lg px-2 transition-colors duration-200',
        focused ? 'bg-panel shadow-[0_0_0_1px_var(--line),0_1px_4px_rgba(0,0,0,0.04)]' : 'hover:bg-hover/60',
      )}
    >
      <Plus className={cn('size-4 shrink-0 transition-colors', focused ? 'text-accent' : 'text-muted/70')} />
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
        className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-muted/70"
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
