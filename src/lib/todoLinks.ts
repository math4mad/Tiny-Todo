/**
 * Stage 48 / Stage 60 — one navigator for `tiny-todo://` links.
 *
 * Every entry point (OS `open:uri`, notes / memos / chat anchors, proposal
 * source links, command palette, hash restore) goes through `parseTodoRoute`
 * → `applyTodoRoute`, so a link lands on the same screen regardless of where
 * it came from. `parseTodoUri` + `routeTodoLink` stay as legacy aliases.
 */
import type { AppDispatch } from '@/store'
import { uiActions } from '@/store/uiSlice'
import {
  linkifyTodoUris,
  parseTodoRoute,
  parseTodoUri,
  type TodoLink,
  type TodoRoute,
} from '@/shared/uri'
import type { Memo, Project, Proposal, Task } from '@/shared/types'

export interface TodoLinkContext {
  dispatch: AppDispatch
  projects: Project[]
  memos: Memo[]
  tasks: Task[]
  proposals: Proposal[]
}

const UNKNOWN_LINK = (raw: string) => `Unknown link “${raw}”`

/**
 * Route a link. Returns false when the href is not a todo link at all (the
 * caller then treats it as a plain URL); true when it was handled, including
 * the "link is stale" / "unknown route" case, which shows a toast instead of
 * opening a browser.
 */
export function navigateTodoLink(href: string, ctx: TodoLinkContext): boolean {
  const route = parseTodoRoute(href)
  if (!route) return false
  applyTodoRoute(route, ctx)
  return true
}

export interface ApplyTodoRouteOptions {
  /** reset search / filter / tabs / settings from the route query, even if empty (URL navigation) */
  resetQuery?: boolean
}

/** Apply a parsed route to the UI state. Returns false when the target is invalid. */
export function applyTodoRoute(
  route: TodoRoute,
  ctx: TodoLinkContext,
  options?: ApplyTodoRouteOptions,
): boolean {
  const { dispatch, projects, memos, tasks, proposals } = ctx
  const finish = (ok: boolean): boolean => {
    if (ok && (options?.resetQuery || route.params)) {
      dispatch(uiActions.applyRouteQuery(route.params ?? {}))
    }
    return ok
  }

  if (route.kind === 'unknown') {
    dispatch(uiActions.showToast({ message: UNKNOWN_LINK(route.raw) }))
    return false
  }
  if (route.kind === 'view') {
    dispatch(uiActions.setView({ kind: route.view }))
    return finish(true)
  }
  if (route.kind === 'area') {
    dispatch(uiActions.setView({ kind: 'area', id: route.id }))
    return finish(true)
  }
  if (route.kind === 'tag') {
    dispatch(uiActions.setView({ kind: 'tag', id: route.id }))
    return finish(true)
  }
  if (route.kind === 'skill') {
    dispatch(uiActions.setView({ kind: 'skills' }))
    dispatch(uiActions.selectSkill(route.skillId))
    return finish(true)
  }

  const project = route.project
    ? (projects.find((item) => item.key === route.project || item.id === route.project) ?? null)
    : null
  if (route.project && !project) {
    dispatch(uiActions.showToast({ message: `Unknown project “${route.project}”` }))
    return false
  }

  if (route.kind === 'project') {
    // The URI builder only emits a tab when one was explicitly requested.
    const projectId = project!.id
    dispatch(uiActions.setView({ kind: 'project', id: projectId }))
    if (route.tab) dispatch(uiActions.setProjectTab({ projectId, tab: route.tab }))
    return finish(true)
  }

  if (route.kind === 'proposal') {
    const proposal = proposals.find(
      (item) => item.id === route.proposalId && !item.deletedAt,
    )
    // The path names a project: refuse a proposal that belongs to another one.
    if (!proposal || proposal.projectId !== project!.id) {
      dispatch(uiActions.showToast({ message: `Unknown proposal “${route.proposalId}”` }))
      return false
    }
    const projectId = project!.id
    dispatch(uiActions.setView({ kind: 'project', id: projectId }))
    dispatch(uiActions.setProjectTab({ projectId, tab: 'proposals' }))
    dispatch(uiActions.focusProposal(proposal.id))
    return finish(true)
  }

  if (route.kind === 'stage') {
    if (!route.stage.trim()) {
      dispatch(uiActions.showToast({ message: UNKNOWN_LINK(route.stage || 'stage') }))
      return false
    }
    const projectId = project!.id
    dispatch(uiActions.setView({ kind: 'project', id: projectId }))
    dispatch(uiActions.setProjectTab({ projectId, tab: 'stages' }))
    dispatch(uiActions.focusStage(route.stage))
    return finish(true)
  }

  if (route.kind === 'research') {
    if (!route.research.trim()) {
      dispatch(uiActions.showToast({ message: UNKNOWN_LINK(route.research || 'research') }))
      return false
    }
    const projectId = project!.id
    dispatch(uiActions.setView({ kind: 'project', id: projectId }))
    dispatch(uiActions.setProjectTab({ projectId, tab: 'research' }))
    dispatch(uiActions.focusResearch(route.research))
    return finish(true)
  }

  if (route.kind === 'memo') {
    const memo = memos.find((item) => item.id === route.memoId && !item.deletedAt)
    if (!memo) {
      dispatch(uiActions.showToast({ message: `Unknown memo “${route.memoId}”` }))
      return false
    }
    const memoTask = memo.taskId
      ? tasks.find((item) => item.id === memo.taskId && !item.deletedAt)
      : null
    // The task card is the context, the memo is what opens on top of it.
    const targetProject = project?.id ?? memoTask?.projectId
    if (targetProject) dispatch(uiActions.setView({ kind: 'project', id: targetProject }))
    if (memoTask) {
      dispatch(uiActions.selectTask(memoTask.id))
      dispatch(uiActions.setDetailOpen(true))
    }
    dispatch(uiActions.openMemo(memo.id))
    return finish(true)
  }

  // task
  const task = tasks.find((item) => item.id === route.taskId && !item.deletedAt)
  if (!task) {
    dispatch(uiActions.showToast({ message: `Unknown to-do “${route.taskId}”` }))
    return false
  }
  const targetProject = project?.id ?? task.projectId
  if (targetProject) dispatch(uiActions.setView({ kind: 'project', id: targetProject }))
  dispatch(uiActions.selectTask(task.id))
  dispatch(uiActions.setDetailOpen(true))
  return finish(true)
}

/** Legacy entry for callers that already hold a parsed `TodoLink`. */
export function routeTodoLink(link: TodoLink, ctx: TodoLinkContext): void {
  if (link.skillId) {
    applyTodoRoute({ kind: 'skill', skillId: link.skillId }, ctx)
    return
  }
  if (link.memoId) {
    applyTodoRoute(
      { kind: 'memo', memoId: link.memoId, project: link.project, taskId: link.taskId },
      ctx,
    )
    return
  }
  if (link.taskId) {
    applyTodoRoute({ kind: 'task', project: link.project, taskId: link.taskId }, ctx)
    return
  }
  if (link.project) {
    applyTodoRoute({ kind: 'project', project: link.project }, ctx)
  }
}

/** Fenced blocks and inline code: todo URIs inside them stay literal. */
const CODE_SPAN = /(```[\s\S]*?```|`[^`\n]*`)/

/**
 * Agent replies are markdown, but react-markdown does not linkify a bare
 * `tiny-todo://…`. Wrap those in `[uri](uri)` so the renderer makes an anchor
 * the chat can intercept; code spans and existing links are left untouched.
 */
export function markdownWithTodoLinks(content: string): string {
  return content
    .split(CODE_SPAN)
    .map((chunk, index) =>
      index % 2 === 1
        ? chunk
        : linkifyTodoUris(chunk)
            .map((segment) =>
              segment.href && !segment.markdown
                ? `[${segment.text}](${segment.href})`
                : segment.text,
            )
            .join(''),
    )
    .join('')
}

/** Re-exported for callers that only need to resolve a legacy todo link. */
export { parseTodoUri }
