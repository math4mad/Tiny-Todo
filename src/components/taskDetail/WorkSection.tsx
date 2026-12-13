import { Cpu, GitBranch, Monitor, Waypoints } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectProposalById } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { type Task } from '@/shared/types'
import { currentMachine } from '@/lib/env'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

/**
 * Stage 12 — where the work landed. Three free-text fields, not pickers: the
 * commit is whatever hash the tree shows, the model may be one this machine has
 * never configured, and the machine may be another Mac. `本机` fills this one.
 */
export function WorkSection({
  task,
  patch,
  onViewDiff,
}: {
  task: Task
  patch: (changes: Partial<Task>) => void
  /** Stage 42 — open the commit's diff for review */
  onViewDiff?: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const proposal = useAppSelector((state) => selectProposalById(state, task.proposalId))
  const field =
    'h-7 min-w-0 flex-1 rounded-md border border-transparent bg-hover/45 px-2 text-[12px] outline-none transition-colors placeholder:text-muted/50 focus:border-accent/30 focus:bg-panel'

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className={cn('mb-1.5', SECTION_LABEL)}>
        {t('detail.work')}
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <GitBranch className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.commit}
            onChange={(event) => patch({ commit: event.target.value.trim() })}
            placeholder={t('detail.commitPlaceholder')}
            spellCheck={false}
            className={cn(field, 'font-mono')}
          />
          {task.commit.trim() && onViewDiff ? (
            <Button variant="secondary" size="sm" onClick={onViewDiff}>
              {t('diff.open')}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <Cpu className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.model}
            onChange={(event) => patch({ model: event.target.value })}
            placeholder={t('detail.modelPlaceholder')}
            className={field}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Monitor className="size-3.5 shrink-0 text-muted/70" />
          <Input
            value={task.machine}
            onChange={(event) => patch({ machine: event.target.value })}
            placeholder={t('detail.machinePlaceholder')}
            className={field}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void currentMachine().then((name) => {
                if (!name) {
                  dispatch(uiActions.showToast({ message: t('detail.machineUnknown') }))
                  return
                }
                patch({ machine: name })
              })
            }}
          >
            {t('detail.thisMachine')}
          </Button>
        </div>
      </div>
      {proposal ? (
        // P0-6 — 这张卡属于哪个同源聚合节点，点一下回到提案页看整体进度
        <button
          type="button"
          onClick={() => {
            dispatch(uiActions.setView({ kind: 'project', id: proposal.projectId }))
            dispatch(uiActions.setProjectTab({ projectId: proposal.projectId, tab: 'proposals' }))
            dispatch(uiActions.setDetailOpen(false))
          }}
          className="mt-1.5 flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-accent"
        >
          <Waypoints className="size-3" />
          {t('detail.proposal')}: {proposal.title}
        </button>
      ) : null}
      {task.projectId ? (
        <button
          type="button"
          onClick={() => {
            dispatch(uiActions.setView({ kind: 'project', id: task.projectId ?? undefined }))
            dispatch(uiActions.setProjectTab({ projectId: task.projectId ?? '', tab: 'git' }))
            dispatch(uiActions.setDetailOpen(false))
          }}
          className="mt-1.5 flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-accent"
        >
          <GitBranch className="size-3" />
          {t('detail.openGit')}
        </button>
      ) : null}
    </div>
  )
}
