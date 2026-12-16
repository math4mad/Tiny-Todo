import { useCallback, useMemo, useState, type KeyboardEvent, type RefObject } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectAgents, selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import {
  applyMention,
  buildMentionGroups,
  findMentionContext,
  mentionLabel,
  type MentionContext,
  type MentionGroup,
  type MentionItem,
} from '@/lib/mentions'
import { taskUri } from '@/shared/uri'
import type { Task } from '@/shared/types'

export interface MentionCreateOption {
  key: 'create'
  kind: 'create'
  title: string
  query: string
}

export type MentionOption = MentionItem | MentionCreateOption

export interface MentionMenuView {
  /** groups after filtering by the typed query */
  groups: MentionGroup[]
  /** "new task and mention" tail entry; null when no creator or empty query */
  create: MentionCreateOption | null
  /** flattened in display order, for ↑↓ / Enter */
  options: MentionOption[]
  activeIndex: number
}

export interface UseMentionMenuOptions {
  /** current field value, needed when splicing the picked mention in */
  value: string
  onChange: (value: string) => void
  /** caret goes back right after the inserted mention */
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  /** creates a task from the query; returned task gets mentioned in place */
  onCreateTask?: (query: string) => Task | null
}

/**
 * Shared `@` mention behaviour for chat, task notes and the memo editor:
 * track the `@query` under the caret, filter the four provider groups, and
 * splice the picked entity in as `[title](tiny-todo://…)`.
 */
export function useMentionMenu({
  value,
  onChange,
  textareaRef,
  onCreateTask,
}: UseMentionMenuOptions) {
  const tasks = useAppSelector(selectTasks)
  const memos = useAppSelector(selectMemos)
  const projects = useAppSelector(selectProjects)
  const proposals = useAppSelector(selectProposals)
  const agents = useAppSelector(selectAgents)
  const [context, setContext] = useState<MentionContext | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)

  const query = context?.query ?? ''
  const groups = useMemo(
    () =>
      context
        ? buildMentionGroups({ tasks, proposals, memos, projects, agents }, query)
        : [],
    [context, query, tasks, proposals, memos, projects, agents],
  )

  const trimmed = query.trim()
  const create = useMemo<MentionCreateOption | null>(
    () =>
      context && onCreateTask && trimmed
        ? { key: 'create', kind: 'create', title: trimmed, query: trimmed }
        : null,
    [context, onCreateTask, trimmed],
  )

  const options = useMemo<MentionOption[]>(() => {
    const list: MentionOption[] = groups.flatMap((group) => group.items)
    if (create) list.push(create)
    return list
  }, [groups, create])

  const close = useCallback(() => {
    setContext(null)
    setActiveIndex(0)
  }, [])

  const track = useCallback((next: string, caret: number) => {
    setContext(findMentionContext(next, caret))
    setActiveIndex(0)
  }, [])

  const pick = useCallback(
    (option: MentionOption) => {
      if (!context) return
      let insert: string
      if (option.kind === 'create') {
        if (!onCreateTask) return
        const task = onCreateTask(option.query)
        if (!task) {
          close()
          return
        }
        const project = projects.find((item) => item.id === task.projectId) ?? null
        const label = mentionLabel(task.title).replace(/[[\]]/g, '\\$&')
        insert = `[${label}](${taskUri(project, task.id)})`
      } else {
        insert = option.insert
      }
      const next = applyMention(value, context, insert)
      onChange(next.text)
      close()
      const element = textareaRef?.current
      if (element) {
        requestAnimationFrame(() => {
          element.focus()
          element.setSelectionRange(next.caret, next.caret)
        })
      }
    },
    [close, context, onChange, onCreateTask, projects, textareaRef, value],
  )

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (!context || event.nativeEvent.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (options.length === 0) return
      const current = Math.min(activeIndex, options.length - 1)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((current + 1) % options.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((current - 1 + options.length) % options.length)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault()
        pick(options[current])
      }
    },
    [activeIndex, close, context, options, pick],
  )

  const menu: MentionMenuView | null =
    context && options.length > 0
      ? { groups, create, options, activeIndex: Math.min(activeIndex, options.length - 1) }
      : null

  return { menu, track, close, handleKeyDown, pick, setActiveIndex }
}
