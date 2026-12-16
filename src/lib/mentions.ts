/**
 * `@` mention picker, shared by chat, task notes and the memo editor.
 *
 * Pure data layer: turns the library into five provider groups (tasks, proposals,
 * memos, projects, agents), filters them by the text typed after `@`, and splices the
 * chosen entity in as `[title](tiny-todo://…)` so the markdown renderer can
 * draw the same chip it draws for pasted IDs.
 */
import type { AgentProfile, Memo, Project, Proposal, Task } from '@/shared/types'
import { memoUri, projectUri, proposalUri, taskUri } from '@/shared/uri'

export type MentionKind = 'task' | 'proposal' | 'memo' | 'project' | 'agent'

export interface MentionItem {
  /** stable list key */
  key: string
  kind: MentionKind
  title: string
  subtitle?: string
  /** markdown / plain text written into the field */
  insert: string
  /** set for entities that preview as chips */
  href?: string
}

export interface MentionGroup {
  kind: MentionKind
  items: MentionItem[]
}

export interface MentionSources {
  tasks: Task[]
  proposals?: Proposal[]
  memos: Memo[]
  projects: Project[]
  agents: AgentProfile[]
}

export interface MentionContext {
  query: string
  /** index of the `@` that opened the picker */
  start: number
  end: number
}

/** One line, trimmed — titles end up inside a `[label](uri)`. */
export function mentionLabel(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function linkInsert(title: string, href: string): string {
  const label = mentionLabel(title).replace(/[[\]]/g, '\\$&')
  return `[${label || '…'}](${href})`
}

/**
 * The `@…` nearest before the caret, or null. Emails (`a@b`) don't trigger:
 * `@` must start the field or follow a non-word character.
 */
export function findMentionContext(value: string, caret: number): MentionContext | null {
  const upto = value.slice(0, caret)
  const match = /(?:^|[^A-Za-z0-9_@])@([^\s@]*)$/.exec(upto)
  if (!match) return null
  const query = match[1]
  return { query, start: caret - query.length - 1, end: caret }
}

function matches(query: string, item: { title: string; id: string }): boolean {
  if (!query) return true
  const needle = query.toLowerCase()
  return (
    item.title.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle)
  )
}

function newest<T extends { updatedAt?: string; createdAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const byTime = (b.updatedAt ?? b.createdAt ?? '').localeCompare(a.updatedAt ?? a.createdAt ?? '')
    return byTime !== 0 ? byTime : 0
  })
}

/** Five provider groups, ordered within each by most recently updated. */
export function buildMentionGroups(
  sources: MentionSources,
  query: string,
  limits: { empty?: number; query?: number } = {},
): MentionGroup[] {
  const perGroup = query ? (limits.query ?? 6) : (limits.empty ?? 4)
  const projectById = new Map<string, Project>()
  for (const project of sources.projects) {
    if (!project.deletedAt) projectById.set(project.id, project)
  }

  const taskItems = newest(
    sources.tasks.filter((task) => !task.deletedAt && matches(query, { title: task.title, id: task.id })),
  )
    .slice(0, perGroup)
    .map<MentionItem>((task) => {
      const project = task.projectId ? projectById.get(task.projectId) : undefined
      return {
        key: `task:${task.id}`,
        kind: 'task',
        title: mentionLabel(task.title) || task.id,
        subtitle: project?.title,
        insert: linkInsert(task.title || task.id, taskUri(project ?? null, task.id)),
        href: taskUri(project ?? null, task.id),
      }
    })

  const proposalItems = newest(
    (sources.proposals ?? []).filter(
      (proposal) =>
        !proposal.deletedAt &&
        matches(query, { title: proposal.title || proposal.goal, id: proposal.id }),
    ),
  )
    .slice(0, perGroup)
    .map<MentionItem>((proposal) => {
      const project = projectById.get(proposal.projectId)
      return {
        key: `proposal:${proposal.id}`,
        kind: 'proposal',
        title: mentionLabel(proposal.title || proposal.goal) || proposal.id,
        subtitle: project?.title,
        insert: linkInsert(proposal.title || proposal.goal || proposal.id, proposalUri(project ?? proposal.projectId, proposal.id)),
        href: proposalUri(project ?? proposal.projectId, proposal.id),
      }
    })

  const memoItems = newest(
    sources.memos.filter(
      (memo) => !memo.deletedAt && matches(query, { title: memo.title || memo.excerpt, id: memo.id }),
    ),
  )
    .slice(0, perGroup)
    .map<MentionItem>((memo) => ({
      key: `memo:${memo.id}`,
      kind: 'memo',
      title: mentionLabel(memo.title || memo.excerpt) || memo.id,
      insert: linkInsert(memo.title || memo.excerpt || memo.id, memoUri(memo.id)),
      href: memoUri(memo.id),
    }))

  const projectItems = newest(
    sources.projects.filter(
      (project) => !project.deletedAt && matches(query, { title: project.title, id: project.id }),
    ),
  )
    .slice(0, perGroup)
    .map<MentionItem>((project) => ({
      key: `project:${project.id}`,
      kind: 'project',
      title: mentionLabel(project.title) || project.key,
      insert: linkInsert(project.title || project.key, projectUri(project)),
      href: projectUri(project),
    }))

  const agentItems = newest(
    sources.agents.filter(
      (agent) => !agent.deletedAt && matches(query, { title: agent.name, id: agent.id }),
    ),
  )
    .slice(0, perGroup)
    .map<MentionItem>((agent) => ({
      key: `agent:${agent.id}`,
      kind: 'agent',
      title: agent.name,
      subtitle: agent.role,
      insert: `@${agent.name}`,
    }))

  const groups: MentionGroup[] = [
    { kind: 'task', items: taskItems },
    { kind: 'proposal', items: proposalItems },
    { kind: 'memo', items: memoItems },
    { kind: 'project', items: projectItems },
    { kind: 'agent', items: agentItems },
  ]
  return groups.filter((group) => group.items.length > 0)
}

/** Splice a mention in place of the `@query` span; returns the new caret too. */
export function applyMention(
  value: string,
  context: MentionContext,
  insert: string,
): { text: string; caret: number } {
  const before = value.slice(0, context.start)
  const after = value.slice(context.end)
  const hasSpace = /^\s/.test(after)
  const trailing = after.length === 0 || hasSpace ? '' : ' '
  const text = `${before}${insert}${trailing}${after}`
  const caret = before.length + insert.length + (hasSpace ? 1 : trailing.length)
  return { text, caret }
}
