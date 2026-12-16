import { motion } from 'motion/react'
import { Columns3, FileCode2, FlaskConical, GitBranch, House, Image, List, MessagesSquare, Plug, ScrollText, Sparkles, Waypoints, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type ProjectTab } from '@/store/uiSlice'
import { selectView } from '@/store/selectors'
import { useT, type MessageKey } from '@/i18n'
import { GitTree } from './GitTree'
import { KanbanBoard } from './KanbanBoard'
import { ProjectMcpPanel, ProjectSkillsPanel } from './ProjectCapabilityPanels'
import { ProjectSnapshotsPanel } from './ProjectDocPanels'
import { ProjectStagesPanel } from './StagesPanel'
import { CodeView } from './CodeView'
import { ProjectOverview } from './ProjectOverview'
import { ResearchPanel } from './ResearchPanel'
import { ProposalsPanel } from './ProposalsPanel'
import { TaskListBody } from './TaskList'
import { ChatThread } from './chat/ChatThread'

/**
 * Stage 12 — a project is a workspace, so its page is a small shell with
 * feature tabs instead of one long scroll. The git history and the board used
 * to compete for the same column (the tree sat inline above the list, a board
 * would have to replace it); as tabs they each get the full height.
 *
 * Adding a page: append to `PROJECT_TABS` in `store/uiSlice.ts`, one row to
 * `TABS` below, and one branch in `content`. The bar scrolls horizontally, so
 * it stays usable as the list grows. The chosen tab is stored per project
 * (`ui.projectTabs`), so leaving and coming back shows the same page.
 */
const TABS: { id: ProjectTab; icon: LucideIcon; label: MessageKey }[] = [
  // Stage 49 — the board leads: a project is mostly read as “what is in flight”,
  // so opening one lands there (Overview is now the second tab).
  { id: 'board', icon: Columns3, label: 'project.tab.board' },
  { id: 'home', icon: House, label: 'project.tab.home' },
  { id: 'list', icon: List, label: 'project.tab.list' },
  // Stage 30 — research gets its own page: it ends in a finding, not a column.
  { id: 'research', icon: FlaskConical, label: 'research.tab' },
  // P0-6 — 同源聚合：一次调研拆出的卡片挂在一个提案下，完成度一眼可见。
  { id: 'proposals', icon: Waypoints, label: 'project.tab.proposals' },
  { id: 'chat', icon: MessagesSquare, label: 'project.tab.chat' },
  { id: 'git', icon: GitBranch, label: 'project.tab.git' },
  // Stage 16 — the folder's story, each part a page of its own instead of an
  // accordion at the bottom of Overview.
  { id: 'stages', icon: ScrollText, label: 'project.tab.stages' },
  { id: 'skills', icon: Sparkles, label: 'project.tab.skills' },
  { id: 'mcp', icon: Plug, label: 'project.tab.mcp' },
  // Stage 42 — the read-only code view: review what an executor changed without
  // leaving the app (the card's workflow ends here instead of in a terminal).
  { id: 'code', icon: FileCode2, label: 'project.tab.code' },
  { id: 'snapshots', icon: Image, label: 'project.tab.snapshots' },
]

export function ProjectView({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const view = useAppSelector(selectView)
  const tab = useAppSelector((state) => state.ui.projectTabs[projectId] ?? 'board')

  const select = (next: ProjectTab) => {
    if (next === tab) return
    dispatch(uiActions.setProjectTab({ projectId, tab: next }))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="tablist"
        aria-label={t('project.tabs')}
        className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line/60 px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TABS.map(({ id, icon: Icon, label }) => {
          const active = id === tab
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => select(id)}
              className={cn(
                'relative flex h-10 shrink-0 items-center gap-1.5 px-3 text-[12.5px] transition-colors',
                active ? 'text-fg' : 'text-muted hover:text-fg/85',
              )}
            >
              <Icon className={cn('size-3.5', active ? 'text-accent' : 'text-muted/70')} />
              {t(label)}
              {active ? (
                <motion.span
                  layoutId="project-tab-underline"
                  className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent"
                  transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                />
              ) : null}
            </button>
          )
        })}
      </div>

      {tab === 'home' ? (
        // Keyed per project: which sections are collapsed belongs to one
        // project's documents, not to whichever project was open last.
        <ProjectOverview key={projectId} projectId={projectId} />
      ) : tab === 'board' ? (
        <KanbanBoard projectId={projectId} />
      ) : tab === 'research' ? (
        <ResearchPanel projectId={projectId} />
      ) : tab === 'proposals' ? (
        <ProposalsPanel projectId={projectId} />
      ) : tab === 'chat' ? (
        <div className="min-h-0 flex-1 overflow-y-auto" data-route-scroll="main">
          <div className="mx-auto w-full max-w-[760px] px-7 pb-24 pt-4">
            <ChatThread scope={{ kind: 'project', projectId }} tall />
          </div>
        </div>
      ) : tab === 'git' ? (
        <div className="min-h-0 flex-1 overflow-y-auto" data-route-scroll="main">
          <div className="mx-auto w-full max-w-[760px] px-7 pb-24 pt-4">
            <GitTree projectId={projectId} variant="page" />
          </div>
        </div>
      ) : tab === 'code' ? (
        <CodeView projectId={projectId} />
      ) : tab === 'stages' ? (
        <ProjectStagesPanel projectId={projectId} />
      ) : tab === 'skills' ? (
        <ProjectSkillsPanel projectId={projectId} />
      ) : tab === 'mcp' ? (
        <ProjectMcpPanel />
      ) : tab === 'snapshots' ? (
        <ProjectSnapshotsPanel projectId={projectId} />
      ) : (
        <TaskListBody view={view} />
      )}
    </div>
  )
}
