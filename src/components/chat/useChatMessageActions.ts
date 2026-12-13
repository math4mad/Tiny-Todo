import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectProjectById, selectTaskById } from '@/store/selectors'
import type { ChatAction, ChatMessage } from '@/shared/types'
import { makeMemo, makeTask } from '@/lib/tasks'
import { useT } from '@/i18n'
import type { ChatScope } from './ChatThread'

export function useChatMessageActions(scope: ChatScope) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [applied, setApplied] = useState<Set<string>>(new Set())
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  const task = useAppSelector((state) =>
    scope.kind === 'task' ? selectTaskById(state, scope.taskId) : null,
  )
  const project = useAppSelector((state) => selectProjectById(state, scope.projectId))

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

  const dismissAction = (message: ChatMessage) => {
    setDismissed((previous) => new Set(previous).add(message.id))
  }

  return { applied, dismissed, actionLabel, canApply, applyAction, dismissAction }
}
