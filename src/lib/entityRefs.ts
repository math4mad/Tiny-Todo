/**
 * Notion-style mention chips — the resolution half of "entity references show
 * their name". The markdown renderer stays pure (it only knows how to draw a
 * chip); this module maps a `tiny-todo://` href onto the library entities the
 * page holds, so a pasted bare ID or URI displays the target's title.
 */
import { useMemo } from 'react'
import { parseTodoRoute, parseTodoUri } from '@/shared/uri'
import type { Memo, Project, Task } from '@/shared/types'
import { useAppSelector } from '@/store/hooks'
import { selectMemos, selectProjects, selectTasks } from '@/store/selectors'
import type { EntityResolver, EntityRefStatus } from '@/lib/markdown'

export interface EntityRefSources {
  tasks: Task[]
  memos: Memo[]
  projects: Project[]
}

function taskStatus(task: Task): EntityRefStatus {
  if (task.status === 'completed') return 'done'
  if (task.stage === 'doing') return 'doing'
  return 'todo'
}

/** Pure builder — exported so tests and non-React callers can use it directly. */
export function buildEntityResolver({ tasks, memos, projects }: EntityRefSources): EntityResolver {
  const taskById = new Map<string, Task>()
  for (const task of tasks) if (!task.deletedAt) taskById.set(task.id, task)
  const memoById = new Map<string, Memo>()
  for (const memo of memos) if (!memo.deletedAt) memoById.set(memo.id, memo)
  const projectByRef = new Map<string, Project>()
  for (const project of projects) {
    if (project.deletedAt) continue
    projectByRef.set(project.key, project)
    projectByRef.set(project.id, project)
  }

  return (href) => {
    const route = parseTodoRoute(href)
    if (route?.kind === 'stage') {
      if (!projectByRef.has(route.project)) return null
      const name = route.stage.split('/').filter(Boolean).pop() ?? route.stage
      return { kind: 'stage', title: name }
    }
    if (route?.kind === 'research') {
      if (!projectByRef.has(route.project)) return null
      const name = route.research.split('/').filter(Boolean).pop() ?? route.research
      return { kind: 'research', title: name }
    }
    const link = parseTodoUri(href)
    if (!link) return null
    if (link.memoId) {
      const memo = memoById.get(link.memoId)
      return memo ? { kind: 'memo', title: memo.title || memo.excerpt || memo.id } : null
    }
    if (link.taskId) {
      const task = taskById.get(link.taskId)
      if (!task) return null
      return { kind: 'task', title: task.title || task.id, status: taskStatus(task) }
    }
    if (link.skillId) return null
    if (link.project) {
      const project = projectByRef.get(link.project)
      return project ? { kind: 'project', title: project.title || project.key } : null
    }
    return null
  }
}

/** Store-backed resolver for preview panes; stable until the library changes. */
export function useEntityResolver(): EntityResolver {
  const tasks = useAppSelector(selectTasks)
  const memos = useAppSelector(selectMemos)
  const projects = useAppSelector(selectProjects)
  return useMemo(
    () => buildEntityResolver({ tasks, memos, projects }),
    [tasks, memos, projects],
  )
}
