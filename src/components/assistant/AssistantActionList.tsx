import { Check, Undo2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { useT } from '@/i18n'
import type { AssistantAction } from '@/shared/assistant'
import type { Task } from '@/shared/types'
import {
  applyAssistantPending,
  dismissAssistantActions,
  undoAssistantActions,
} from '@/lib/assistant'

function summarize(
  action: AssistantAction,
  tasks: Record<string, Task | undefined>,
  t: ReturnType<typeof useT>['t'],
): string {
  if (action.kind === 'create_task') {
    return `${t('assistant.action.create_task')}: ${action.title}`
  }
  if (action.kind === 'update_task') {
    const title = tasks[action.id]?.title ?? action.id
    const fields = Object.entries(action.patch)
      .map(([key, value]) => `${key}=${value === null ? 'null' : String(value)}`)
      .join(', ')
    return `${t('assistant.action.update_task')}: ${title} (${fields})`
  }
  if (action.kind === 'complete_task') {
    const title = tasks[action.id]?.title ?? action.id
    return `${t(action.completed ? 'assistant.action.complete_task' : 'assistant.action.reopen_task')}: ${title}`
  }
  if (action.kind === 'create_memo') {
    return `${t('assistant.action.create_memo')}: ${action.title}`
  }
  return `${t('assistant.action.open_uri')}: ${action.uri}`
}

/** Pending action cards + confirm / dismiss / undo controls. */
export function AssistantActionList() {
  const { t } = useT()
  const assistant = useAppSelector((state) => state.ui.assistant)
  const tasks = useAppSelector((state) => state.entities.tasks.entities)
  if (assistant.actions.length === 0 && !assistant.applied && !assistant.canUndo) return null

  return (
    <div className="mt-2 space-y-1.5 border-t border-line/70 pt-2">
      {assistant.actions.length > 0 ? (
        <div className="space-y-1">
          {assistant.actions.map((action, index) => (
            <div
              key={`${action.kind}-${index}`}
              className="rounded-lg border border-line bg-hover/45 px-2 py-1.5 text-[10.5px] leading-[15px] text-soft"
            >
              {summarize(action, tasks, t)}
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void applyAssistantPending()}
              className={cn(
                'rounded-md px-2 py-[3px] text-[10.5px] font-medium transition-colors',
                assistant.needsConfirm
                  ? 'bg-accent text-accent-fg hover:opacity-90'
                  : 'bg-hover text-fg hover:bg-active',
              )}
            >
              {t('assistant.apply')}
            </button>
            <button
              type="button"
              onClick={dismissAssistantActions}
              className="flex items-center gap-1 rounded-md bg-hover px-2 py-[3px] text-[10.5px] text-soft transition-colors hover:bg-active"
            >
              <X className="size-2.5" /> {t('assistant.dismiss')}
            </button>
          </div>
        </div>
      ) : null}
      {assistant.applied && !assistant.canUndo ? (
        <div className="flex items-center gap-1 text-[10px] text-success">
          <Check className="size-2.5" /> {t('assistant.appliedDone')}
        </div>
      ) : null}
      {assistant.canUndo ? (
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-[10px] text-success">
            <Check className="size-2.5" /> {t('assistant.appliedDone')}
          </span>
          <button
            type="button"
            onClick={() => void undoAssistantActions()}
            className="flex items-center gap-1 rounded-md bg-hover px-2 py-[3px] text-[10.5px] text-fg transition-colors hover:bg-active"
          >
            <Undo2 className="size-2.5" /> {t('assistant.undo')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
