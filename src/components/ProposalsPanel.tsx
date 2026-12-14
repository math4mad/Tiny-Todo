import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Waypoints } from 'lucide-react'
import { useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import {
  handoffTask,
  proposalProgress,
  proposalRows,
  proposalTasks,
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
  const library = useAppSelector(selectLibrary)
  const rows = useMemo(() => proposalRows(library, projectId), [library, projectId])

  if (rows.length === 0) {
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
      <div className="mx-auto w-full max-w-[1120px] space-y-4 px-7 pb-24 pt-5">
        {rows.map((row) =>
          row.children.length > 0 ? (
            <NestedRow key={row.proposal.id} row={row} />
          ) : (
            <div key={row.proposal.id} className="max-w-[760px]">
              <ProposalCard proposal={row.proposal} library={library} />
            </div>
          ),
        )}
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
function NestedRow({ row }: { row: ProposalRowView }) {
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

  return (
    <div
      ref={rowRef}
      className="grid grid-cols-[minmax(320px,420px)_56px_minmax(0,1fr)] max-lg:grid-cols-1"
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
          <ProposalCard
            key={child.id}
            proposal={child}
            library={library}
            sectionRef={(element) => {
              if (element) childRefs.current.set(child.id, element)
              else childRefs.current.delete(child.id)
            }}
          />
        ))}
      </div>
    </div>
  )
}
