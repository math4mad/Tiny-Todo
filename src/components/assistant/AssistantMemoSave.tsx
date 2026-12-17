import { useState } from 'react'
import { Save, X } from 'lucide-react'
import { useT } from '@/i18n'
import { saveAssistantReplyAsMemo } from '@/lib/assistant'
import type { Task } from '@/shared/types'

/** Explicit “save reply as memo” control; nothing is persisted until clicked. */
export function AssistantMemoSave({
  selectedTaskId,
  tasks,
}: {
  selectedTaskId: string | null
  tasks: Task[]
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [taskId, setTaskId] = useState('')

  return (
    <div className="mt-1.5 space-y-1">
      {!open ? (
        <button
          type="button"
          onClick={() => {
            setTaskId(selectedTaskId ?? tasks[0]?.id ?? '')
            setOpen(true)
          }}
          className="flex items-center gap-1 text-caption text-muted transition-colors hover:text-fg"
        >
          <Save className="size-2.5" /> {t('assistant.saveMemo')}
        </button>
      ) : (
        <div className="flex items-center gap-1">
          <select
            value={taskId}
            onChange={(event) => setTaskId(event.target.value)}
            aria-label={t('assistant.pickTask')}
            className="h-6 min-w-0 flex-1 rounded-md border border-line bg-panel px-1.5 text-caption text-fg outline-none focus:border-accent/50"
          >
            <option value="">{t('assistant.pickTask')}</option>
            {tasks.slice(0, 80).map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!taskId}
            onClick={() => {
              if (saveAssistantReplyAsMemo(taskId)) setOpen(false)
            }}
            className="rounded-md bg-hover px-2 py-[3px] text-caption text-fg transition-colors hover:bg-active disabled:opacity-40"
          >
            {t('assistant.saveMemo')}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t('common.cancel')}
            className="grid size-5 place-items-center rounded-md text-muted hover:bg-hover hover:text-fg"
          >
            <X className="size-2.5" />
          </button>
        </div>
      )}
    </div>
  )
}
