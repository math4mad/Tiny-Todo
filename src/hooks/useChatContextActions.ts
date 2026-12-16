/** P0 — one entry point for "reference this entity in a chat". */
import { useCallback } from 'react'
import type { AppDispatch } from '@/store'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import type { ChatContextRef } from '@/shared/types'
import { useT } from '@/i18n'

export function referenceToChat(
  dispatch: AppDispatch,
  ref: ChatContextRef,
  target: { projectId?: string | null; taskId?: string | null },
  toastMessage: string,
): void {
  if (target.taskId) {
    dispatch(uiActions.selectTask(target.taskId))
    dispatch(uiActions.setDetailOpen(true))
    dispatch(
      uiActions.queueChatPrelude({
        key: `task:${target.taskId}`,
        text: '',
        contextRefs: [ref],
      }),
    )
  } else if (target.projectId) {
    dispatch(
      uiActions.openProjectChat({
        projectId: target.projectId,
        text: '',
        contextRefs: [ref],
      }),
    )
  } else {
    return
  }
  dispatch(uiActions.showToast({ message: toastMessage }))
}

export function useReferenceToChat(): (
  ref: ChatContextRef,
  target: { projectId?: string | null; taskId?: string | null },
) => void {
  const dispatch = useAppDispatch()
  const { t } = useT()
  return useCallback(
    (ref, target) => referenceToChat(dispatch, ref, target, t('chat.contextAdded')),
    [dispatch, t],
  )
}
