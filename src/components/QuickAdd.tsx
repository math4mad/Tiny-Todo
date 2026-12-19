import { useEffect, useRef, useState } from 'react'
import { CornerDownLeft, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { useT } from '@/i18n'
import { selectView } from '@/store/selectors'
import { useCreateTask } from '@/hooks/useCreateTask'
import { Kbd } from './bits'

export function QuickAdd() {
  const createTask = useCreateTask()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const inputRef = useRef<HTMLTextAreaElement>(null)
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

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [value])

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
        'mb-2 mt-1.5 flex min-h-[48px] items-center gap-3 rounded-xl border bg-panel px-3.5 transition-[background-color,border-color,box-shadow] duration-200 elev-card',
        focused
          ? 'border-accent/60 ring-[3px] ring-accent/15'
          : 'border-line hover:border-line-strong',
      )}
    >
      <span
        className={cn(
          'flex size-[22px] shrink-0 items-center justify-center rounded-full border border-dashed transition-colors',
          focused ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line-strong text-muted',
        )}
      >
        <Plus className="size-3.5" strokeWidth={2.3} />
      </span>
      <textarea
        ref={inputRef}
        rows={1}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            if (event.nativeEvent.isComposing) return
            event.preventDefault()
            submit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setValue('')
            inputRef.current?.blur()
          }
        }}
        className="max-h-40 min-h-[22px] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-1 text-body text-fg outline-none placeholder:text-muted"
      />
      {focused || value ? (
        <span className="flex items-center gap-1 text-caption text-muted">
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
