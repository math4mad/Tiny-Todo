import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import type { Project, Task } from '@/shared/types'
import { taskUri } from '@/shared/uri'
import { autopilotLabel, maybeStartAutopilot } from '@/lib/autopilot'
import { dayKey } from '@/shared/dates'
import { buildTaskAssistantDraft } from '@/shared/taskDraft'
import { requestAssistantDraft } from '@/lib/assistantDraft'
import { useT } from '@/i18n'

/** Row menu/quick actions shared by the context menu and the hover dropdown. */
export function useTaskRowActions(task: Task, project: Project | null, selected: boolean) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const autopilot = useAppSelector((state) =>
    task.projectId ? (state.ui.autopilotConfigs[task.projectId] ?? null) : null,
  )

  const select = () => {
    dispatch(uiActions.selectTask(task.id))
    dispatch(uiActions.setDetailOpen(true))
  }

  const remove = () => {
    dispatch(entitiesActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: t('task.deleted', { title: task.title }), taskId: task.id }))
    if (selected) dispatch(uiActions.selectTask(null))
  }

  const schedule = (when: string | null) => {
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { when } }))
  }
  const scheduleToday = () => schedule(dayKey())
  const scheduleTomorrow = () => schedule(dayKey(new Date(Date.now() + 86_400_000)))
  const scheduleSomeday = () => schedule('someday')
  const clearSchedule = () => schedule(null)

  const copyUri = () => {
    const uri = taskUri(project, task.id)
    void navigator.clipboard.writeText(uri)
    dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri }) }))
  }

  const copyMarkdownLink = () => {
    const label = task.title.replace(/\]/g, '\\]')
    const text = `[${label}](${taskUri(project, task.id)})`
    void navigator.clipboard.writeText(text)
    dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri: text }) }))
  }

  const toggleComplete = () => {
    dispatch(entitiesActions.taskCompletionToggled(task.id))
  }

  const togglePin = () => {
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { pinned: !task.pinned } }))
  }

  const acceptReview = () => {
    dispatch(entitiesActions.taskReviewResolved({ id: task.id, accept: true }))
  }

  const requestReview = () => {
    dispatch(entitiesActions.taskReviewRequested(task.id))
  }

  const startAutopilot = () => {
    dispatch(entitiesActions.taskStageChanged({ id: task.id, stage: 'doing' }))
    void maybeStartAutopilot(task.id)
  }

  /** Prefill only: never sends, dispatches or writes the task. */
  const sendToPi = () => {
    const draft = buildTaskAssistantDraft({
      uri: taskUri(project, task.id),
      title: task.title,
      notes: task.notes,
      labels: {
        task: t('assistant.draft.task'),
        title: t('assistant.draft.title'),
        notes: t('assistant.draft.notes'),
      },
    })
    requestAssistantDraft(draft)
  }

  return {
    done: task.status !== 'open',
    canStartAutopilot: Boolean(autopilot && !task.reviewAt && task.stage !== 'doing'),
    autopilotExecutor:
      task.projectId && autopilot ? (autopilotLabel(task.projectId) ?? 'pi') : 'pi',
    select,
    remove,
    scheduleToday,
    scheduleTomorrow,
    scheduleSomeday,
    clearSchedule,
    copyUri,
    copyMarkdownLink,
    toggleComplete,
    togglePin,
    acceptReview,
    requestReview,
    startAutopilot,
    sendToPi,
  }
}

export type TaskRowActions = ReturnType<typeof useTaskRowActions>
