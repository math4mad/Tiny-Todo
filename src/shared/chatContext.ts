/**
 * P0 — structured chat context references.
 *
 * A message can point at Tiny-Todo entities (task / proposal / memo / project)
 * as chips instead of pasting a dead `tiny-todo://` string. The same pure
 * helpers are used by the composer (paste / drag), the message renderer and the
 * backend prompt builder so the reference means the same thing everywhere.
 */
import {
  buildTodoRouteUri,
  linkifyTodoUris,
  memoUri,
  parseTodoRoute,
  projectRef,
  proposalUri,
  taskUri,
  type TodoRoute,
} from './uri'
import type {
  ChatContextKind,
  ChatContextRef,
  Memo,
  Project,
  Proposal,
  Task,
} from './types'

export const CHAT_CONTEXT_KINDS = ['task', 'proposal', 'memo', 'project'] as const
export const MAX_CHAT_CONTEXT_REFS = 8
export const MAX_CHAT_CONTEXT_LABEL = 120
export const MAX_CHAT_CONTEXT_URI = 500
export const MAX_CHAT_CONTEXT_PROMPT_CHARS = 8000

/** HTML5 drag payload shared by task rows / proposal cards and the composer. */
export const CHAT_CONTEXT_DRAG_MIME = 'application/x-tiny-todo-context'

export interface ChatContextSources {
  tasks?: readonly Task[]
  proposals?: readonly Proposal[]
  memos?: readonly Memo[]
  projects?: readonly Project[]
}

export type ChatContextLookup = ChatContextSources

export function isChatContextKind(value: unknown): value is ChatContextKind {
  return typeof value === 'string' && (CHAT_CONTEXT_KINDS as readonly string[]).includes(value)
}

export function chatContextRefKey(ref: Pick<ChatContextRef, 'kind' | 'id'>): string {
  return `${ref.kind}:${ref.id}`
}

/** Clean a single reference coming from storage, clipboard or drag data. */
export function normalizeChatContextRef(raw: unknown): ChatContextRef | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  if (!isChatContextKind(value.kind)) return null
  const id = typeof value.id === 'string' ? value.id.trim().slice(0, 200) : ''
  if (!id) return null
  const ref: ChatContextRef = { kind: value.kind, id }
  if (typeof value.label === 'string' && value.label.trim()) {
    ref.label = value.label.trim().slice(0, MAX_CHAT_CONTEXT_LABEL)
  }
  if (
    typeof value.uri === 'string' &&
    value.uri.trim().startsWith('tiny-todo://') &&
    value.uri.trim().length <= MAX_CHAT_CONTEXT_URI
  ) {
    ref.uri = value.uri.trim()
  }
  return ref
}

export function normalizeChatContextRefs(raw: unknown): ChatContextRef[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out = mergeChatContextRefs([], raw as ChatContextRef[])
  return out.length > 0 ? out : undefined
}

/** Merge + dedupe + cap. Keeps the first (already present) ref for a key. */
export function mergeChatContextRefs(
  ...lists: ReadonlyArray<readonly ChatContextRef[] | undefined>
): ChatContextRef[] {
  const out: ChatContextRef[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const item of list ?? []) {
      if (out.length >= MAX_CHAT_CONTEXT_REFS) return out
      const ref = normalizeChatContextRef(item)
      if (!ref) continue
      const key = chatContextRefKey(ref)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(ref)
    }
  }
  return out
}

function findProject(
  projects: readonly Project[] | undefined,
  ref: string | null | undefined,
): Project | null {
  if (!projects || !ref) return null
  return (
    projects.find((project) => !project.deletedAt && project.id === ref) ??
    projects.find((project) => !project.deletedAt && project.key === ref) ??
    null
  )
}

function liveTask(sources: ChatContextSources, id: string): Task | null {
  return sources.tasks?.find((task) => !task.deletedAt && task.id === id) ?? null
}

function liveProposal(sources: ChatContextSources, id: string): Proposal | null {
  return sources.proposals?.find((item) => !item.deletedAt && item.id === id) ?? null
}

function liveMemo(sources: ChatContextSources, id: string): Memo | null {
  return sources.memos?.find((item) => !item.deletedAt && item.id === id) ?? null
}

function memoLabel(memo: Memo): string {
  return (
    memo.title.trim() ||
    memo.excerpt.trim().slice(0, 80) ||
    memo.id
  )
}

export function taskChatContextRef(task: Task, project?: Project | null): ChatContextRef {
  return normalizeChatContextRef({
    kind: 'task',
    id: task.id,
    label: task.title,
    uri: taskUri(project ?? null, task.id),
  })!
}

export function proposalChatContextRef(proposal: Proposal, project?: Project | null): ChatContextRef {
  return normalizeChatContextRef({
    kind: 'proposal',
    id: proposal.id,
    label: proposal.title,
    uri: proposalUri(project ?? proposal.projectId, proposal.id),
  })!
}

export function memoChatContextRef(memo: Memo): ChatContextRef {
  return normalizeChatContextRef({
    kind: 'memo',
    id: memo.id,
    label: memoLabel(memo),
    uri: memoUri(memo.id),
  })!
}

export function projectChatContextRef(project: Project): ChatContextRef {
  return normalizeChatContextRef({
    kind: 'project',
    id: project.id,
    label: project.title,
    uri: buildTodoRouteUri({ kind: 'project', project: projectRef(project) }),
  })!
}

/** Convert a parsed Tiny-Todo route to a context ref (view/area/tag/skill are not contexts). */
export function chatContextRefFromRoute(
  route: TodoRoute,
  sources: ChatContextSources = {},
): ChatContextRef | null {
  if (route.kind === 'task') {
    const task = liveTask(sources, route.taskId)
    const project = task
      ? findProject(sources.projects, task.projectId)
      : findProject(sources.projects, route.project)
    return normalizeChatContextRef({
      kind: 'task',
      id: route.taskId,
      label: task?.title,
      uri: task
        ? taskUri(project, task.id)
        : route.project
          ? taskUri({ id: route.project, key: route.project }, route.taskId)
          : taskUri(null, route.taskId),
    })
  }
  if (route.kind === 'proposal') {
    const proposal = liveProposal(sources, route.proposalId)
    const project = findProject(sources.projects, proposal?.projectId ?? route.project)
    return normalizeChatContextRef({
      kind: 'proposal',
      id: route.proposalId,
      label: proposal?.title,
      uri: proposalUri(
        project ?? { id: route.project, key: route.project },
        route.proposalId,
      ),
    })
  }
  if (route.kind === 'memo') {
    const memo = liveMemo(sources, route.memoId)
    return normalizeChatContextRef({
      kind: 'memo',
      id: route.memoId,
      label: memo ? memoLabel(memo) : undefined,
      uri: memoUri(route.memoId),
    })
  }
  if (route.kind === 'project') {
    const project = findProject(sources.projects, route.project)
    return normalizeChatContextRef({
      kind: 'project',
      id: project?.id ?? route.project,
      label: project?.title,
      uri: buildTodoRouteUri({ kind: 'project', project: route.project }),
    })
  }
  return null
}

/** Convert one URI into a context ref; null for non-todo / non-context links. */
export function chatContextRefFromUri(
  uri: string,
  sources: ChatContextSources = {},
): ChatContextRef | null {
  const route = parseTodoRoute(uri)
  return route ? chatContextRefFromRoute(route, sources) : null
}

/**
 * Pull task/proposal/memo/project links out of pasted text into chips, returning
 * what remains as plain text. Other todo links (today, tags, skills) stay text.
 */
export function consumeChatContextLinks(
  text: string,
  sources: ChatContextSources = {},
): { refs: ChatContextRef[]; text: string } {
  const refs: ChatContextRef[] = []
  let consumed = false
  const kept: string[] = []
  for (const segment of linkifyTodoUris(text)) {
    if (!segment.href) {
      kept.push(segment.text)
      continue
    }
    const ref = chatContextRefFromUri(segment.href, sources)
    if (!ref) {
      kept.push(segment.text)
      continue
    }
    consumed = true
    refs.push(ref)
  }
  if (!consumed) return { refs: [], text }
  const remaining = kept
    .join('')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { refs: mergeChatContextRefs(refs), text: remaining }
}

export function chatContextLabel(
  ref: ChatContextRef,
  sources: ChatContextSources = {},
): string {
  if (ref.label?.trim()) return ref.label.trim()
  if (ref.kind === 'task') return liveTask(sources, ref.id)?.title ?? ref.id
  if (ref.kind === 'proposal') return liveProposal(sources, ref.id)?.title ?? ref.id
  if (ref.kind === 'memo') {
    const memo = liveMemo(sources, ref.id)
    return memo ? memoLabel(memo) : ref.id
  }
  const project = findProject(sources.projects, ref.id)
  return project?.title ?? ref.id
}

export function chatContextUri(
  ref: ChatContextRef,
  sources: ChatContextSources = {},
): string | null {
  if (ref.uri) return ref.uri
  if (ref.kind === 'task') {
    const task = liveTask(sources, ref.id)
    if (!task) return taskUri(null, ref.id)
    const project = findProject(sources.projects, task.projectId)
    return taskUri(project, task.id)
  }
  if (ref.kind === 'proposal') {
    const proposal = liveProposal(sources, ref.id)
    if (!proposal) return null
    const project = findProject(sources.projects, proposal.projectId)
    if (!project) return null
    return proposalUri(project, proposal.id)
  }
  if (ref.kind === 'memo') return memoUri(ref.id)
  const project = findProject(sources.projects, ref.id)
  return project
    ? buildTodoRouteUri({ kind: 'project', project: projectRef(project) })
    : buildTodoRouteUri({ kind: 'project', project: ref.id })
}

function clip(value: string, max: number): string {
  const trimmed = value.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed
}

function taskBlock(task: Task, project: Project | null, uri: string): string {
  const lines = [
    `### 待办：${task.title}`,
    `- 链接：${uri}`,
    `- 项目：${project?.title ?? '收件箱'}`,
    `- 状态：${task.status === 'open' ? task.stage : task.status} · 优先级：${task.priority}`,
  ]
  if (task.when) lines.push(`- 计划：${task.when}`)
  if (task.deadline) lines.push(`- 截止：${task.deadline}`)
  if (task.notes.trim()) lines.push(`- 备注：${clip(task.notes, 800)}`)
  if (task.checklist.length > 0) {
    const done = task.checklist.filter((item) => item.done).length
    const items = task.checklist
      .slice(0, 20)
      .map((item) => `${item.done ? '[x]' : '[ ]'} ${clip(item.title, 80)}`)
      .join('；')
    lines.push(`- 清单（${done}/${task.checklist.length}）：${items}`)
  }
  return lines.join('\n')
}

function proposalBlock(
  proposal: Proposal,
  project: Project | null,
  sources: ChatContextSources,
  uri: string,
): string {
  const linked = (sources.tasks ?? [])
    .filter((task) => !task.deletedAt && task.proposalId === proposal.id)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
  const done = linked.filter((task) => task.status !== 'open').length
  const percent = linked.length === 0 ? 0 : Math.floor((done / linked.length) * 100)
  const lines = [
    `### 提案：${proposal.title}`,
    `- 链接：${uri}`,
    `- 项目：${project?.title ?? proposal.projectId}`,
    `- 状态：${proposal.status}`,
    `- 目标：${proposal.goal.trim() || '（未填写）'}`,
    `- 进度：${done}/${linked.length} 完成（${percent}%）`,
  ]
  if (linked.length > 0) {
    lines.push(
      `- 关联任务（最多 20 条）：\n${linked
        .slice(0, 20)
        .map((task) => `  - [${task.status === 'open' ? task.stage : 'done'}] ${task.title}`)
        .join('\n')}`,
    )
  }
  return lines.join('\n')
}

function memoBlock(memo: Memo, sources: ChatContextSources, uri: string): string {
  const body = memo.bodyLoaded ? memo.body : memo.excerpt
  const task = memo.taskId ? liveTask(sources, memo.taskId) : null
  const lines = [
    `### 备忘录：${memoLabel(memo)}`,
    `- 链接：${uri}`,
    ...(task ? [`- 关联待办：${task.title}`] : []),
    `- 内容摘录：${clip(body, 1200) || '（空）'}`,
  ]
  return lines.join('\n')
}

function projectBlock(project: Project, sources: ChatContextSources, uri: string): string {
  const open = (sources.tasks ?? [])
    .filter((task) => !task.deletedAt && task.status === 'open' && task.projectId === project.id)
    .sort((a, b) => a.order - b.order)
  const lines = [
    `### 项目：${project.title}`,
    `- 链接：${uri}`,
    ...(project.notes.trim() ? [`- 备注：${clip(project.notes, 1000)}`] : []),
    `- 未完成待办：${open.length} 条`,
  ]
  if (open.length > 0) {
    lines.push(
      `- 待办列表（最多 20 条）：\n${open
        .slice(0, 20)
        .map((task) => `  - [${task.stage}] ${task.title}`)
        .join('\n')}`,
    )
  }
  return lines.join('\n')
}

/**
 * Format selected refs for the prompt sent to an agent. Missing/deleted refs
 * are skipped; total size is capped so a message cannot blow up the context.
 */
export function buildChatContextPromptBlock(
  refs: readonly ChatContextRef[] | undefined,
  sources: ChatContextSources,
): string {
  const normalized = mergeChatContextRefs(refs)
  if (normalized.length === 0) return ''
  const blocks: string[] = []
  for (const ref of normalized) {
    if (ref.kind === 'task') {
      const task = liveTask(sources, ref.id)
      if (!task) continue
      const project = findProject(sources.projects, task.projectId)
      blocks.push(
        taskBlock(
          task,
          project,
          chatContextUri(ref, sources) ?? taskUri(project, task.id),
        ),
      )
    } else if (ref.kind === 'proposal') {
      const proposal = liveProposal(sources, ref.id)
      if (!proposal) continue
      const project = findProject(sources.projects, proposal.projectId)
      const uri = chatContextUri(ref, sources)
      if (!uri) continue
      blocks.push(proposalBlock(proposal, project, sources, uri))
    } else if (ref.kind === 'memo') {
      const memo = liveMemo(sources, ref.id)
      if (!memo) continue
      blocks.push(memoBlock(memo, sources, chatContextUri(ref, sources) ?? memoUri(memo.id)))
    } else if (ref.kind === 'project') {
      const project = findProject(sources.projects, ref.id)
      if (!project) continue
      blocks.push(
        projectBlock(
          project,
          sources,
          chatContextUri(ref, sources) ??
            buildTodoRouteUri({ kind: 'project', project: projectRef(project) }),
        ),
      )
    }
  }
  if (blocks.length === 0) return ''
  const text = blocks.join('\n\n')
  return text.length > MAX_CHAT_CONTEXT_PROMPT_CHARS
    ? `${text.slice(0, MAX_CHAT_CONTEXT_PROMPT_CHARS)}…`
    : text
}
