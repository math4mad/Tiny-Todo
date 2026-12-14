import { useState } from 'react'
import { motion } from 'motion/react'
import { Check, Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { type Task } from '@/shared/types'
import { useT } from '@/i18n'

/** The checklist: one line each, with an inline "add an item" row. */
export function Checklist({ task }: { task: Task }) {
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
            {/* Stage 53 — 验收标准：必须满足的条目在验收面板里会被点名 */}
            <button
              type="button"
              onClick={() =>
                update(
                  task.checklist.map((entry) =>
                    entry.id === item.id
                      ? { ...entry, ...(entry.required === true ? { required: false } : { required: true }) }
                      : entry,
                  ),
                )
              }
              aria-pressed={item.required === true}
              title={item.required === true ? t('detail.markSuggested') : t('detail.markRequired')}
              className={cn(
                'shrink-0 rounded px-1 text-[9.5px] font-semibold uppercase tracking-[0.06em] transition-opacity',
                item.required === true
                  ? 'bg-warning/15 text-warning'
                  : 'text-muted/60 opacity-0 hover:text-fg group-hover:opacity-100',
              )}
            >
              {item.required === true ? t('detail.required') : t('detail.suggested')}
            </button>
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

