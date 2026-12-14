import { useMemo } from 'react'
import { Circle, CircleCheck, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { proposalProgress, proposalReadyToClose, proposalTasks, implementTask } from '@/shared/proposals'
import type { Library, Proposal, ProposalStatus, Task } from '@/shared/types'
import { navigateTodoLink } from '@/lib/todoLinks'
import { openExternal } from '@/lib/bridge'
import { useT } from '@/i18n'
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
 * 一张提案卡：目标、来源、完成度，以及归属到它名下的卡片。
 *
 * 提案层级 — 子提案不再并进父卡，所以这个卡也用于右列的独立子提案；两列里的
 * 外观完全一致，唯一的差别是父卡会把自己的 ③ 行登记出去画连接线。
 */
export function ProposalCard({
  proposal,
  library,
  sectionRef,
  registerTask,
  aggregate,
}: {
  proposal: Proposal
  library: Library
  sectionRef?: (element: HTMLElement | null) => void
  /** 把某张卡的元素交给外层量位置（只有父卡的 ③ /to-tickets 行需要） */
  registerTask?: (task: Task, element: HTMLButtonElement | null) => void
  /**
   * 子提案聚合：挂在父卡 ④ /implement 行右侧的徽标。
   * 只做展示与定位，不改 ④ 的完成语义——它仍走待验收门禁。
   */
  aggregate?: { done: number; total: number; onLocate: () => void }
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const progress = proposalProgress(library, proposal.id)
  const tasks = useMemo(() => proposalTasks(library, proposal.id), [library, proposal.id])
  const ready = proposalReadyToClose(proposal, progress)
  const ordered = useMemo(
    () => [
      ...tasks.filter((task) => task.status === 'open'),
      ...tasks.filter((task) => task.status !== 'open'),
    ],
    [tasks],
  )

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

  // 子提案的归属：父卡在同一页里，点击就滚回去（窄屏折叠成单列时同样成立）。
  const parent = proposal.parentProposalId
    ? library.proposals.find(
        (item) => item.id === proposal.parentProposalId && !item.deletedAt,
      )
    : undefined
  const jumpToParent = () => {
    if (!parent) return
    document
      .getElementById(`proposal-${parent.id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  // ④ /implement 行：父层聚合子提案的完成数。只展示，不改完成语义。
  const implement = implementTask(tasks)
  const childBadge = aggregate
    ? {
        label: t('proposal.childBadge', {
          done: String(aggregate.done),
          total: String(aggregate.total),
        }),
        title:
          aggregate.total > 0 && aggregate.done === aggregate.total
            ? t('proposal.childBadgeReady')
            : t('proposal.childBadgeBlocked'),
        ready: aggregate.total > 0 && aggregate.done === aggregate.total,
        onClick: aggregate.onLocate,
      }
    : null

  return (
    <section
      ref={sectionRef}
      id={`proposal-${proposal.id}`}
      className="scroll-mt-4 rounded-xl border border-line bg-panel p-4"
    >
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
          {parent ? (
            <div className="mt-1 text-[10.5px] leading-relaxed text-muted/75">
              <span aria-hidden>↳ </span>
              {t('proposal.parentOf')}
              <button
                type="button"
                onClick={jumpToParent}
                title={t('proposal.jumpToParent')}
                className="rounded underline-offset-2 transition-colors hover:text-accent hover:underline focus-visible:text-accent focus-visible:underline"
              >
                {parent.title}
              </button>
            </div>
          ) : null}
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
        <div className={cn(SECTION_LABEL, 'mb-1 flex items-center gap-1.5 text-muted/70')}>
          {t('proposal.cards')}
          <span className="tabular-nums text-muted/55">{tasks.length}</span>
        </div>
        {tasks.length === 0 ? (
          <p className="text-[11px] text-muted/80">{t('proposal.noTasks')}</p>
        ) : (
          <ul className="space-y-0.5">
            {ordered.map((task) => (
              <ProposalTaskRow
                key={task.id}
                task={task}
                onOpen={() => selectTask(task.id)}
                register={
                  registerTask ? (element) => registerTask(task, element) : undefined
                }
                badge={implement?.id === task.id ? childBadge : null}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function ProposalTaskRow({
  task,
  onOpen,
  register,
  badge,
}: {
  task: Task
  onOpen: () => void
  register?: (element: HTMLButtonElement | null) => void
  /** ④ 行右侧的 `↳ 子层 n/m`：点击定位到右列子提案 */
  badge?: { label: string; title: string; ready: boolean; onClick: () => void } | null
}) {
  const { t } = useT()
  const completed = task.status !== 'open'
  return (
    <li className="flex items-center gap-1">
      <button
        ref={register}
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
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
      {badge ? (
        <button
          type="button"
          onClick={badge.onClick}
          title={badge.title}
          className={cn(
            'shrink-0 rounded-md border px-1.5 py-px text-[9.5px] font-medium tabular-nums transition-colors',
            badge.ready
              ? 'border-accent/30 bg-accent-soft text-accent hover:bg-accent/15'
              : 'border-line-strong bg-hover/50 text-muted hover:bg-hover hover:text-fg',
          )}
        >
          ↳ {badge.label}
        </button>
      ) : null}
    </li>
  )
}
