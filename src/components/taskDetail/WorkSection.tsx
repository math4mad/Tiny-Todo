import { useMemo } from 'react'
import { Cpu, GitBranch, Monitor, Waypoints } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectProposalById, selectProposals, selectProjectById, selectProjects } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { type Task } from '@/shared/types'
import { currentMachine } from '@/lib/env'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { CommitPicker } from './CommitPicker'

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
  const project = useAppSelector((state) => selectProjectById(state, task.projectId))
  const proposals = useAppSelector(selectProposals)
  const projects = useAppSelector(selectProjects)
  // P0-6 — “添加到提案”选择器：同项目的提案优先；任务还没有项目时放开全部。
  const choices = useMemo(() => {
    const list = proposals.filter(
      (item) => !task.projectId || item.projectId === task.projectId,
    )
    // 归属的提案被归档/换项目时，仍然把当前值留在列表里，避免下拉显示为空
    if (proposal && !list.some((item) => item.id === proposal.id)) list.unshift(proposal)
    return list
  }, [proposals, proposal, task.projectId])
  const projectTitle = useMemo(
    () => new Map(projects.map((project) => [project.id, project.title])),
    [projects],
  )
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
          {project?.repo ? (
            <CommitPicker repo={project.repo} onPick={(hash) => patch({ commit: hash })} />
          ) : null}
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
      {/* P0-6 — 页面内的“添加到提案”入口：选中即归属，选空即解除 */}
      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
        <Waypoints className="size-3 shrink-0" />
        <span className="shrink-0">{t('detail.proposal')}</span>
        <select
          value={task.proposalId ?? ''}
          onChange={(event) => patch({ proposalId: event.target.value || null })}
          aria-label={t('detail.addToProposal')}
          className="h-6 min-w-0 max-w-[240px] rounded-md border border-line bg-hover/45 px-1.5 text-[11px] text-fg outline-none transition-colors focus:border-accent/30"
        >
          <option value="">{t('detail.proposalNone')}</option>
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {task.projectId
                ? item.title
                : `${item.title} · ${projectTitle.get(item.projectId) ?? ''}`}
            </option>
          ))}
        </select>
        {proposal ? (
          <button
            type="button"
            onClick={() => {
              dispatch(uiActions.setView({ kind: 'project', id: proposal.projectId }))
              dispatch(uiActions.setProjectTab({ projectId: proposal.projectId, tab: 'proposals' }))
              dispatch(uiActions.setDetailOpen(false))
            }}
            className="shrink-0 transition-colors hover:text-accent"
          >
            {t('detail.openProposal')}
          </button>
        ) : null}
      </div>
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
