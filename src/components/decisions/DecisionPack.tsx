// Stage 78 — M1 readiness pack embedded in the decisions queue.
import { useMemo, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { navigateTodoLink } from '@/lib/todoLinks'
import type { DecisionItem } from '@/shared/decisions'
import { buildProposalPack, buildTaskPack } from '@/shared/readiness'
import { TaskPackView } from '../readiness/TaskPackView'
import { ProposalPackView } from '../readiness/ProposalPackView'
import { TaskDiffDialog } from '../code/TaskDiffDialog'

export function DecisionPack({ item }: { item: DecisionItem }) {
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const [diffOpen, setDiffOpen] = useState(false)

  const openLink = (uri: string) => {
    navigateTodoLink(uri, {
      dispatch,
      projects: library.projects,
      memos: library.memos,
      tasks: library.tasks,
      proposals: library.proposals,
    })
  }

  const taskPack = useMemo(
    () =>
      item.kind === 'proposal-ready' || !item.taskId
        ? null
        : buildTaskPack(library, item.taskId, { requireEvidence: item.requireEvidence }),
    [library, item],
  )
  const proposalPack = useMemo(
    () =>
      item.kind !== 'proposal-ready' || !item.proposalId
        ? null
        : buildProposalPack(library, item.proposalId),
    [library, item],
  )

  if (item.kind === 'proposal-ready') {
    return proposalPack ? <ProposalPackView pack={proposalPack} onOpenLink={openLink} /> : null
  }
  if (!taskPack) return null

  return (
    <>
      <TaskPackView
        pack={taskPack}
        onOpenDiff={
          taskPack.links.diffCommit ? () => setDiffOpen(true) : undefined
        }
        onOpenLink={openLink}
      />
      <TaskDiffDialog
        taskId={taskPack.taskId}
        commit={taskPack.links.diffCommit ?? ''}
        projectId={taskPack.projectId}
        open={diffOpen}
        onOpenChange={setDiffOpen}
      />
    </>
  )
}
