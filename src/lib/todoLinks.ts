/**
 * Stage 48 — one navigator for `tiny-todo://` links.
 *
 * The same link can arrive from outside the app (the OS handing it over, an
 * agent pasting it in chat) or from inside it (a memo, a task's notes). Both
 * must land on the same screen, so the routing lives here instead of in the
 * `open:uri` effect only.
 */
import type { AppDispatch } from '@/store'
import { uiActions } from '@/store/uiSlice'
import { linkifyTodoUris, parseTodoUri, type TodoLink } from '@/shared/uri'
import type { Memo, Project, Task } from '@/shared/types'

export interface TodoLinkContext {
  dispatch: AppDispatch
  projects: Project[]
  memos: Memo[]
  tasks: Task[]
}

/**
 * Route a link. Returns false when the href is not a todo link at all (the
 * caller then treats it as a plain URL); true when it was handled, including
 * the "link is stale" case, which shows a toast instead of opening a browser.
 */
export function navigateTodoLink(href: string, ctx: TodoLinkContext): boolean {
  const link = parseTodoUri(href)
  if (!link) return false
  routeTodoLink(link, ctx)
  return true
}

/** The routing itself, for callers that already parsed the link. */
export function routeTodoLink(link: TodoLink, ctx: TodoLinkContext): void {
  const { dispatch, projects, memos, tasks } = ctx
  if (link.skillId) {
    dispatch(uiActions.setView({ kind: 'skills' }))
    dispatch(uiActions.selectSkill(link.skillId))
    return
  }

  const project = link.project
    ? (projects.find((item) => item.key === link.project || item.id === link.project) ?? null)
    : null
  if (link.project && !project) {
    dispatch(uiActions.showToast({ message: `Unknown project “${link.project}”` }))
    return
  }
  /** Show the project once, whichever part of the link named it. */
  const showProject = (projectId: string | null | undefined): void => {
    if (projectId) dispatch(uiActions.setView({ kind: 'project', id: projectId }))
  }

  if (link.memoId) {
    const memo = memos.find((item) => item.id === link.memoId && !item.deletedAt)
    if (!memo) {
      dispatch(uiActions.showToast({ message: `Unknown memo “${link.memoId}”` }))
      return
    }
    const memoTask = memo.taskId
      ? tasks.find((item) => item.id === memo.taskId && !item.deletedAt)
      : null
    // The task card is the context, the memo is what opens on top of it.
    showProject(project?.id ?? memoTask?.projectId)
    if (memo.taskId) {
      dispatch(uiActions.selectTask(memo.taskId))
      dispatch(uiActions.setDetailOpen(true))
    }
    dispatch(uiActions.openMemo(memo.id))
    return
  }

  if (link.taskId) {
    const task = tasks.find((item) => item.id === link.taskId && !item.deletedAt)
    if (!task) {
      dispatch(uiActions.showToast({ message: `Unknown to-do “${link.taskId}”` }))
      return
    }
    showProject(project?.id ?? task.projectId)
    dispatch(uiActions.selectTask(task.id))
    dispatch(uiActions.setDetailOpen(true))
    return
  }

  if (project) showProject(project.id)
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
