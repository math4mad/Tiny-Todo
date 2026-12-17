import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Waypoints } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import {
  handoffTask,
  proposalProgress,
  proposalTasks,
  splitProposalRows,
  type ProposalRowView,
} from '@/shared/proposals'
import { useT } from '@/i18n'
import { ProposalCard } from './proposals/ProposalCard'

/** 父卡与子提案之间的连接带宽度；箭头只画在这条带子里。 */
const GUTTER = 56

interface Connector {
  id: string
  /** 贝塞尔路径，坐标以连接带左上角为原点 */
  d: string
  /** 终点纵坐标，用来在子提案左缘画一个小圆点 */
  y: number
  /** 起点横坐标（③ 行右缘），圆点画在这里 */
  startX: number
}

/**
 * P0-6 — 一个项目的同源任务聚合页。
 *
 * 版式（提案层级）：
 * - 顶层提案单列显示：目标、进度、名下卡片，不画任何连接线。
 * - 带子提案的顶层提案分两列：左边是父提案和它的六步卡，右边是独立的子提案；
 *   只有父卡里的 ③ /to-tickets 行向右发一支箭头，指向子提案，不从父卡往每张
 *   子卡画扇形线，也不把子提案并进父卡内部。
 */
export function ProposalsPanel({ projectId }: { projectId: string }) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const focused = useAppSelector((state) => state.ui.focusedProposalId)
  const { active, backlog, closing } = useMemo(
    () => splitProposalRows(library, projectId),
    [library, projectId],
  )
  const [backlogOpen, setBacklogOpen] = useState(false)
  const [closingOpen, setClosingOpen] = useState(false)
  const focusInClosing = Boolean(focused && closing.some((row) => row.proposal.id === focused))
  const showClosing = closingOpen || focusInClosing
  const rootRef = useRef<HTMLDivElement>(null)

  // Stage 60 — deep link: scroll the target proposal into view. The id stays
  // in the route/hash while on the Proposals tab, so a reload restores it.
  // rAF lets an auto-expanded closing section measure before scrolling.
  useEffect(() => {
    if (!focused) return
    const root = rootRef.current
    if (!root) return
    const frame = requestAnimationFrame(() => {
      const target = Array.from(root.querySelectorAll<HTMLElement>('[data-proposal-id]')).find(
        (element) => element.dataset.proposalId === focused,
      )
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focused, showClosing])

  if (active.length === 0 && backlog.length === 0 && closing.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <div className="max-w-[420px] text-center">
          <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-xl bg-hover text-muted">
            <Waypoints className="size-5" />
          </div>
          <p className="text-ui font-medium">{t('proposal.empty')}</p>
          <p className="mt-1.5 text-meta leading-relaxed text-muted">
            {t('proposal.emptyHint')}
          </p>
          <code className="mt-3 block rounded-lg bg-hover/60 px-3 py-2 text-left text-caption leading-relaxed text-muted">
            create_proposal {'{'} title, goal, project {'}'}
            <br />
            update_task {'{'} id, proposalId {'}'}
          </code>
        </div>
      </div>
    )
  }

  const highlight = (id: string) =>
    focused === id ? 'rounded-2xl ring-2 ring-accent/35 ring-offset-4 ring-offset-bg' : undefined

  const renderRow = (row: ProposalRowView) =>
    row.children.length > 0 ? (
      <NestedRow key={row.proposal.id} row={row} focused={focused} />
    ) : (
      <div
        key={row.proposal.id}
        data-proposal-id={row.proposal.id}
        className={cn('max-w-[760px] transition-shadow duration-300', highlight(row.proposal.id))}
      >
        <ProposalCard proposal={row.proposal} library={library} />
      </div>
    )

  return (
    <div ref={rootRef} className="min-h-0 flex-1 overflow-y-auto" data-route-scroll="main">
      <div className="mx-auto w-full max-w-[1120px] space-y-4 px-7 pb-24 pt-5">
        {active.map(renderRow)}
        {backlog.length > 0 ? (
          <div className={cn(active.length > 0 && 'pt-1')}>
            <button
              type="button"
              onClick={() => setBacklogOpen(!backlogOpen)}
              aria-expanded={backlogOpen}
              className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-left transition-colors hover:bg-hover"
            >
              <ChevronRight
                className={cn(
                  'size-3.5 text-muted transition-transform duration-200 ease-out',
                  backlogOpen && 'rotate-90',
                )}
              />
              <span className="text-meta font-medium">
                {t('proposal.backlog', { n: backlog.length })}
              </span>
              <span className="text-caption text-muted">{t('proposal.backlogHint')}</span>
            </button>
            <div
              className={cn(
                'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
                backlogOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
              )}
              aria-hidden={!backlogOpen}
            >
              <div
                className={cn(
                  'min-h-0 overflow-hidden transition-opacity duration-200 ease-out motion-reduce:transition-none',
                  backlogOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
                )}
                inert={!backlogOpen}
              >
                <div className="space-y-4 pt-3">{backlog.map(renderRow)}</div>
              </div>
            </div>
          </div>
        ) : null}
        {closing.length > 0 ? (
          <div className={cn(active.length > 0 && 'pt-1')}>
            <button
              type="button"
              onClick={() => {
                if (focusInClosing) dispatch(uiActions.focusProposal(null))
                setClosingOpen(!showClosing)
              }}
              aria-expanded={showClosing}
              className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-left transition-colors hover:bg-hover"
            >
              <ChevronRight
                className={cn(
                  'size-3.5 text-muted transition-transform duration-200 ease-out',
                  showClosing && 'rotate-90',
                )}
              />
              <span className="text-meta font-medium">
                {t('proposal.closing', { n: closing.length })}
              </span>
              <span className="text-caption text-muted">
                {t('proposal.closingHint')}
              </span>
            </button>
            {/* 展开/收起动画：grid 行高 0fr ↔ 1fr，内容始终挂载以便收起时也能过渡 */}
            <div
              className={cn(
                'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
                showClosing ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
              )}
              aria-hidden={!showClosing}
            >
              <div
                className={cn(
                  'min-h-0 overflow-hidden transition-opacity duration-200 ease-out motion-reduce:transition-none',
                  showClosing ? 'opacity-100' : 'pointer-events-none opacity-0',
                )}
                inert={!showClosing}
              >
                <div className="space-y-4 pt-3">{closing.map(renderRow)}</div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 父提案 + 子提案的一行。
 *
 * 连接线不是父卡对子卡的扇出：起点固定在父卡 ③ /to-tickets 那一行，终点是右侧
 * 子提案卡的标题区。父卡没有 ③（或没有子提案）时就不画线。
 */
function NestedRow({ row, focused }: { row: ProposalRowView; focused: string | null }) {
  const library = useAppSelector(selectLibrary)
  const tasks = useMemo(
    () => proposalTasks(library, row.proposal.id),
    [library, row.proposal.id],
  )
  const handoff = handoffTask(tasks)
  const taskKey = tasks.map((task) => task.id).join('|')
  const childKey = row.children.map((child) => child.id).join('|')

  // ④ 行徽标：父层聚合子提案的完成数（只展示，不改完成语义）
  const aggregate = useMemo(() => {
    let done = 0
    let total = 0
    for (const child of row.children) {
      const progress = proposalProgress(library, child.id)
      done += progress.done
      total += progress.total
    }
    return { done, total }
  }, [library, row.children])

  const rowRef = useRef<HTMLDivElement>(null)
  const handoffRef = useRef<HTMLButtonElement | null>(null)
  const childRefs = useRef(new Map<string, HTMLElement>())
  const [links, setLinks] = useState<Connector[]>([])
  const [originY, setOriginY] = useState<number | null>(null)
  const [originX, setOriginX] = useState<number>(-10)

  const measure = useCallback(() => {
    const rowElement = rowRef.current
    const origin = handoffRef.current
    if (!rowElement || !origin) {
      setOriginY(null)
      setLinks([])
      return
    }
    const rowBox = rowElement.getBoundingClientRect()
    if (rowBox.height === 0) return
    const originBox = origin.getBoundingClientRect()
    const startY = originBox.top - rowBox.top + originBox.height / 2
    // 起点精确到 ③ 行的右缘：用父卡右边界换算，卡片内边距变了也不会漂。
    const panelBox = rowElement.firstElementChild?.getBoundingClientRect()
    const startX = panelBox ? originBox.right - panelBox.right : -10
    const endX = GUTTER - 4
    const midX = endX / 2
    const next: Connector[] = []
    for (const [id, element] of childRefs.current) {
      const box = element.getBoundingClientRect()
      // 指向子提案卡的标题区，而不是卡片正中：一眼看出箭头落在哪张提案上
      const endY = box.top - rowBox.top + Math.min(28, box.height / 2)
      next.push({
        id,
        y: endY,
        startX,
        d: `M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`,
      })
    }
    setOriginY(startY)
    setOriginX(startX)
    setLinks(next)
  }, [])

  // 连接线依赖父子两列的实际位置：窗口缩放、卡片增删、完成状态重排都会改变。
  // 量位置放进 rAF，避免在 layout effect 里同步 setState 触发级联渲染。
  useLayoutEffect(() => {
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    schedule()
    const rowElement = rowRef.current
    const observer = new ResizeObserver(schedule)
    if (rowElement) observer.observe(rowElement)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [measure, taskKey, childKey])

  // `tickets` 标签落在第一条连线的中点；多条子提案时取第一张，避免互相压住。
  const firstLink = links.find((link) => link.id === row.children[0]?.id)
  const labelY = originY !== null && firstLink ? (originY + firstLink.y) / 2 : null

  const highlight = (id: string) =>
    focused === id ? 'rounded-2xl ring-2 ring-accent/35 ring-offset-4 ring-offset-bg' : undefined

  return (
    <div
      ref={rowRef}
      data-proposal-id={row.proposal.id}
      className={cn(
        'grid grid-cols-[minmax(320px,420px)_56px_minmax(0,1fr)] transition-shadow duration-300 max-lg:grid-cols-1',
        highlight(row.proposal.id),
      )}
    >
      <ProposalCard
        proposal={row.proposal}
        library={library}
        registerTask={(task, element) => {
          if (task.id === handoff?.id) handoffRef.current = element
        }}
        aggregate={{
          ...aggregate,
          onLocate: () => {
            const first = row.children[0]
            if (!first) return
            childRefs.current
              .get(first.id)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          },
        }}
      />

      <div className="relative max-lg:hidden" aria-hidden>
        <svg className="absolute inset-0 h-full w-full overflow-visible text-line-strong">
          {originY !== null && links.length > 0 ? (
            <circle cx={originX} cy={originY} r={2.5} fill="currentColor" />
          ) : null}
          {links.map((link) => (
            <g key={link.id}>
              <path d={link.d} fill="none" stroke="currentColor" strokeWidth={1} />
              <circle cx={GUTTER - 4} cy={link.y} r={2} fill="currentColor" />
            </g>
          ))}
          {labelY !== null ? (
            // artifact key：这条线传的是拆票结果，不是普通归属
            <g transform={`translate(${GUTTER / 2} ${labelY})`}>
              <rect
                x={-17}
                y={-7}
                width={34}
                height={14}
                rx={7}
                strokeWidth={1}
                className="fill-panel stroke-line-strong"
              />
              <text textAnchor="middle" y={3} fontSize={8} className="fill-muted">
                tickets
              </text>
            </g>
          ) : null}
        </svg>
      </div>

      <div className="min-w-0 space-y-3 max-lg:mt-3">
        {row.children.map((child) => (
          <div
            key={child.id}
            data-proposal-id={child.id}
            className={cn('transition-shadow duration-300', highlight(child.id))}
          >
            <ProposalCard
              proposal={child}
              library={library}
              sectionRef={(element) => {
                if (element) childRefs.current.set(child.id, element)
                else childRefs.current.delete(child.id)
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
