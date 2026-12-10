// Stage 30 — research is a first-class kind of work.
//
// A research to-do is not the same animal as a build to-do: it ends with a
// *finding* (a memo), and the finding is what has to be confirmed or turned
// into work. Two consequences, both handled here:
//
//   1. the project page lists research separately from the build work
//      (`selectProjectResearch`), grouped by “still digging” / “has a finding”;
//   2. a finished research task can spin out a follow-up feature to-do
//      (`followUpDraft`), which points back at the research it came from via
//      `Task.sourceTaskId`.
//
// Pure, so the grouping rules are unit-tested without a store.
import { isResearchTag } from './tags'
import { projectUri, taskUri } from './uri'
import type { Library, Memo, Project, Task } from './types'

/** Tags that count as research: the preset, or a hand-made equivalent. */

export function researchTagIds(library: Library): Set<string> {
  return new Set(library.tags.filter(isResearchTag).map((tag) => tag.id))
}

export interface ResearchItem {
  task: Task
  /** the finding(s): this task's memos, pinned first, newest first */
  memos: Memo[]
  /** follow-up to-dos that point back at this research */
  followUps: Task[]
}

export interface ResearchGroups {
  open: ResearchItem[]
  done: ResearchItem[]
}

function byOrder(a: Task, b: Task): number {
  return (
    Number(b.pinned) - Number(a.pinned) ||
    a.order - b.order ||
    a.createdAt.localeCompare(b.createdAt)
  )
}

/**
 * The research side of one project (or the whole library when `projectId` is
 * null): every task carrying a research tag, split into work in progress and
 * findings that are ready to act on.
 */
export function groupResearch(
  library: Library,
  projectId: string | null,
): ResearchGroups {
  const tagIds = researchTagIds(library)
  if (tagIds.size === 0) return { open: [], done: [] }

  const memosByTask = new Map<string, Memo[]>()
  for (const memo of library.memos) {
    if (memo.deletedAt || !memo.taskId) continue
    const list = memosByTask.get(memo.taskId) ?? []
    list.push(memo)
    memosByTask.set(memo.taskId, list)
  }
  const followUps = new Map<string, Task[]>()
  for (const task of library.tasks) {
    if (task.deletedAt || !task.sourceTaskId) continue
    const list = followUps.get(task.sourceTaskId) ?? []
    list.push(task)
    followUps.set(task.sourceTaskId, list)
  }

  const groups: ResearchGroups = { open: [], done: [] }
  for (const task of library.tasks) {
    if (task.deletedAt) continue
    if (projectId && task.projectId !== projectId) continue
    if (!task.tagIds.some((id) => tagIds.has(id))) continue
    const memos = (memosByTask.get(task.id) ?? []).sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )
    const item: ResearchItem = {
      task,
      memos,
      followUps: (followUps.get(task.id) ?? []).sort(byOrder),
    }
    if (task.status === 'open') groups.open.push(item)
    else groups.done.push(item)
  }
  groups.open.sort((a, b) => byOrder(a.task, b.task))
  groups.done.sort(
    (a, b) =>
      (Date.parse(b.task.completedAt ?? b.task.updatedAt) || 0) -
      (Date.parse(a.task.completedAt ?? a.task.updatedAt) || 0),
  )
  return groups
}

export interface FollowUpDraft {
  title: string
  notes: string
}

/** Long enough to carry the finding, short enough not to clone the memo. */
const NOTES_LIMIT = 4000

/**
 * A follow-up to-do, prefilled from the memo that carries the finding.
 *
 * The notes open with both links — the research to-do and the memo — so the
 * new task says where it came from even when it is read in another view, and
 * `sourceTaskId` makes the relation visible on the research side.
 */
export function followUpDraft(
  research: Task,
  memo: Memo,
  project: Project | null,
): FollowUpDraft {
  const heading = memo.title.trim() || research.title.trim() || 'research'
  const body = memo.body.trim()
  const prefix = [
    `来源调研：${taskUri(project, research.id)}`,
    `来源 memo：${memoUriOf(memo)}`,
  ].join('\n')
  const notes = body
    ? `${prefix}\n\n${body.slice(0, NOTES_LIMIT)}${body.length > NOTES_LIMIT ? '\n\n…（memo 更长，完整内容见原 memo）' : ''}`
    : prefix
  return { title: `落地：${heading}`, notes }
}

function memoUriOf(memo: Memo): string {
  return `tiny-todo://memos/${memo.id}`
}

/** Where a research task lives, for the “copy link” affordance. */
export function researchTaskUri(task: Task, project: Project | null): string {
  return taskUri(project, task.id)
}

/** The link a project page shows in its header (unused when project is null). */
export function researchProjectUri(project: Project): string {
  return projectUri(project)
}
