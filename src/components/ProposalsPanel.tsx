import { useMemo } from 'react'
import { Circle, CircleCheck, Link2, Waypoints } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { proposalProgress, proposalReadyToClose, proposalTasks } from '@/shared/proposals'
import type { Proposal, ProposalStatus } from '@/shared/types'
import { navigateTodoLink } from '@/lib/todoLinks'
import { openExternal } from '@/lib/bridge'
import { useT } from '@/i18n'
import { SECTION_LABEL } from '@/lib/styles'
import type { MessageKey } from '@/i18n'

/** 状态徽标的颜色，和看板的语气一致：草稿灰、进行中蓝、完成绿、归档淡。 */
const STATUS_CLASS: Record<ProposalStatus, string> = {
  drafting: 'bg-hover text-muted',
  active: 'bg-accent-soft text-accent',
  done: 'bg-[#30d158]/15 text-[#2aa84a]',
  archived: 'bg-hover text-muted/70',
}

const STATUS_KEY: Record<ProposalStatus, MessageKey> = {
  drafting: 'proposal.status.drafting',
  active: 'proposal.status.active',
  done: 'proposal.status.done',
  archived: 'proposal.status.archived',
}

/**
 * P0-6 — 一个项目的同源任务聚合页。
 *
 * 每个提案是一张中心卡片：目标、来源链接、推导出的完成度，以及归属到它名下
 * 的任务。任务的归属由 `proposalId` 决定（MCP 的 update_task 写入），所以这里
 * 只读——页面上的数字与 agent 看到的是同一份。
 */
export function ProposalsPanel({ projectId }: { projectId: string }) {
  const { t } = useT()
  const library = useAppSelector(selectLibrary)
  const proposals = useMemo(
    () =>
      library.proposals.filter(
        (proposal) => !proposal.deletedAt && proposal.projectId === projectId,
      ),
    [library.proposals, projectId],
  )

  if (proposals.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <div className="max-w-[420px] text-center">
          <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-xl bg-hover text-muted">
            <Waypoints className="size-5" />
          </div>
          <p className="text-[13px] font-medium">{t('proposal.empty')}</p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            {t('proposal.emptyHint')}
          </p>
          <code className="mt-3 block rounded-lg bg-hover/60 px-3 py-2 text-left text-[10.5px] leading-relaxed text-muted">
            create_proposal {'{'} title, goal, project {'}'}
            <br />
            update_task {'{'} id, proposalId {'}'}
          </code>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[820px] space-y-4 px-7 pb-24 pt-5">
        {proposals.map((proposal) => (
          <ProposalCard key={proposal.id} proposal={proposal} />
        ))}
      </div>
    </div>
  )
}

function ProposalCard({ proposal }: { proposal: Proposal }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const library = useAppSelector(selectLibrary)
  const progress = proposalProgress(library, proposal.id)
  const tasks = proposalTasks(library, proposal.id)
  const ready = proposalReadyToClose(proposal, progress)
  const open = tasks.filter((task) => task.status === 'open')
  const done = tasks.filter((task) => task.status !== 'open')

  const openLink = (href: string) => {
    if (
      navigateTodoLink(href, {
        dispatch,
        projects: library.projects,
        memos: library.memos,
        tasks: library.tasks,
      })
    )
      return
    if (/^https?:\/\//i.test(href)) openExternal(href)
  }

  const selectTask = (taskId: string) => {
    dispatch(uiActions.selectTask(taskId))
    dispatch(uiActions.setDetailOpen(true))
  }

  return (
    <section className="rounded-xl border border-line bg-panel p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-[13.5px] font-semibold tracking-tight">{proposal.title}</h3>
            <span
              className={cn(
                'rounded px-1.5 py-px text-[9.5px] font-medium uppercase tracking-wide',
                STATUS_CLASS[proposal.status],
              )}
            >
              {t(STATUS_KEY[proposal.status])}
            </span>
            {ready ? (
              <span className="rounded bg-[#30d158]/15 px-1.5 py-px text-[9.5px] text-[#2aa84a]">
                {t('proposal.readyToClose')}
              </span>
            ) : null}
          </div>
          {proposal.goal ? (
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{proposal.goal}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[15px] font-semibold tabular-nums leading-tight">
            {progress.percent}%
          </div>
          <div className="text-[10px] text-muted">
            {t('proposal.progress', { done: progress.done, total: progress.total })}
          </div>
        </div>
      </div>

      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-hover">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${progress.percent}%` }}
        />
      </div>

      {proposal.sourceLinks.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className={cn(SECTION_LABEL, 'text-muted/70')}>{t('proposal.source')}</span>
          {proposal.sourceLinks.map((href) => {
            const clickable = /^(https?:|tiny-todo:)/i.test(href)
            return (
              <button
                key={href}
                type="button"
                disabled={!clickable}
                onClick={() => openLink(href)}
                title={href}
                className={cn(
                  'flex max-w-full items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[10px]',
                  clickable
                    ? 'text-muted transition-colors hover:bg-hover hover:text-fg'
                    : 'text-muted/70',
                )}
              >
                <Link2 className="size-2.5 shrink-0" />
                <span className="truncate">{href.replace(/^.*\//, '')}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="mt-3 border-t border-line/70 pt-2.5">
        <div className={cn(SECTION_LABEL, 'mb-1 text-muted/70')}>{t('proposal.cards')}</div>
        {tasks.length === 0 ? (
          <p className="text-[11px] text-muted/80">{t('proposal.noTasks')}</p>
        ) : (
          <ul className="space-y-0.5">
            {[...open, ...done].map((task) => {
              const completed = task.status !== 'open'
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => selectTask(task.id)}
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                  >
                    {completed ? (
                      <CircleCheck className="size-3.5 shrink-0 text-[#30d158]" />
                    ) : (
                      <Circle className="size-3.5 shrink-0 text-muted/60" />
                    )}
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate text-[12px]',
                        completed && 'text-muted line-through decoration-muted/40',
                      )}
                    >
                      {task.title}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted/70">
                      {t(`proposal.stage.${task.stage}` as MessageKey)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
