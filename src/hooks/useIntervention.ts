// Stage 81 — M7: capture direct human edits on a card in Doing / review.
import { useState } from 'react'
import { useAppDispatch } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import {
  hashIntervention,
  interventionTarget,
  interventionValue,
  type InterventionTarget,
} from '@/shared/intervention'
import type { Task } from '@/shared/types'

export interface PendingIntervention {
  taskId: string
  projectId: string | null
  proposalId: string | null
  target: InterventionTarget
  beforeHash: string
  afterHash: string
}

export function useIntervention(task: Task | null) {
  const dispatch = useAppDispatch()
  const [pending, setPending] = useState<PendingIntervention | null>(null)
  const [intent, setIntent] = useState('')
  const [dismissedTaskId, setDismissedTaskId] = useState<string | null>(null)

  const visible = task && pending && pending.taskId === task.id && dismissedTaskId !== task.id ? pending : null

  const capture = (changes: Partial<Task>) => {
    if (!task) return
    if (dismissedTaskId === task.id) return
    if (!(task.reviewAt || (task.stage === 'doing' && task.status === 'open'))) return
    const target = interventionTarget(changes)
    if (!target) return
    const before = hashIntervention(interventionValue(task, target))
    const after = hashIntervention(interventionValue({ ...task, ...changes }, target))
    if (before === after) return
    setPending((current) =>
      current && current.taskId === task.id
        ? { ...current, afterHash: after }
        : {
            taskId: task.id,
            projectId: task.projectId,
            proposalId: task.proposalId,
            target,
            beforeHash: before,
            afterHash: after,
          },
    )
  }

  const save = () => {
    if (!visible) return
    dispatch(
      entitiesActions.humanInterventionRecorded({
        taskId: visible.taskId,
        projectId: visible.projectId,
        proposalId: visible.proposalId,
        intervention: {
          target: visible.target,
          beforeHash: visible.beforeHash,
          afterHash: visible.afterHash,
          intent: intent.trim(),
          linkedCommentId: null,
          updatesExecutedPlan: true,
        },
      }),
    )
    setPending(null)
    setIntent('')
  }

  const skip = () => {
    if (task) setDismissedTaskId(task.id)
    setPending(null)
    setIntent('')
  }

  return {
    pending: visible,
    intent,
    setIntent,
    capture,
    save,
    skip,
  }
}
