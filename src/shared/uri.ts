/**
 * `tiny-todo://` links — the two-way handle between a code project and the
 * todo project that tracks it.
 *
 *   tiny-todo://projects/<project-key>/tasks
 *   tiny-todo://projects/<project-key>/tasks/<task-id>
 *   tiny-todo://memos/<memo-id>
 *   tiny-todo://projects/<project-key>/tasks/<task-id>/memos/<memo-id>
 *   tiny-todo://skills/<skill-id>
 *
 * `<project-key>` is the project's stable `key` (a slug), falling back to its
 * internal id for libraries written before keys existed.
 */

export const TODO_SCHEME = 'tiny-todo'

export interface TodoLink {
  /** project key or id, when the link names one */
  project: string | null
  /** task id, when the link points at a single to-do */
  taskId: string | null
  /** memo id, when the link opens a markdown memo */
  memoId: string | null
  /** catalog skill id, when the link opens a skill in the Skill browser */
  skillId: string | null
}

/** Lowercase ASCII slug; falls back to the id for non-Latin titles. */
export function slugify(input: string, fallback = ''): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
  return slug || fallback
}

export function projectRef(project: { id: string; key?: string | null }): string {
  return project.key && project.key.length > 0 ? project.key : project.id
}

export function projectUri(project: { id: string; key?: string | null }): string {
  return `${TODO_SCHEME}://projects/${encodeURIComponent(projectRef(project))}/tasks`
}

export function taskUri(
  project: { id: string; key?: string | null } | null,
  taskId: string,
): string {
  if (!project) return `${TODO_SCHEME}://tasks/${encodeURIComponent(taskId)}`
  return `${projectUri(project)}/${encodeURIComponent(taskId)}`
}

export function memoUri(memoId: string): string {
  return `${TODO_SCHEME}://memos/${encodeURIComponent(memoId)}`
}

/** Parse a `tiny-todo://` link; null when it isn't one. */
export function parseTodoUri(input: string): TodoLink | null {
  const text = input.trim()
  if (!text.toLowerCase().startsWith(`${TODO_SCHEME}://`)) return null
  const rest = text.slice(TODO_SCHEME.length + 3)
  const path = rest.split(/[?#]/)[0]
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)

  if (parts[0] === 'projects' && parts[1]) {
    if (parts[2] === 'tasks') {
      return {
        project: parts[1],
        taskId: parts[3] ?? null,
        memoId: parts[4] === 'memos' && parts[5] ? parts[5] : null,
        skillId: null,
      }
    }
    return { project: parts[1], taskId: null, memoId: null, skillId: null }
  }
  if (parts[0] === 'tasks' && parts[1]) {
    return {
      project: null,
      taskId: parts[1],
      memoId: parts[2] === 'memos' && parts[3] ? parts[3] : null,
      skillId: null,
    }
  }
  if (parts[0] === 'memos' && parts[1]) {
    return { project: null, taskId: null, memoId: parts[1], skillId: null }
  }
  if (parts[0] === 'skills' && parts[1]) {
    return { project: null, taskId: null, memoId: null, skillId: parts[1] }
  }
  return { project: null, taskId: null, memoId: null, skillId: null }
}

/** One run of chat text: plain text, or a todo link that should be clickable. */
export interface TodoUriSegment {
  /** Exact source characters — concatenating every `text` rebuilds the input. */
  text: string
  /** Set when the segment is a todo link the UI may click. */
  href?: string
  /** The source already was markdown `[label](uri)`; markdown renderers leave it as is. */
  markdown?: boolean
}

/**
 * Find `tiny-todo://…` links in plain text, either bare or as markdown
 * `[label](tiny-todo://…)`. Chat bubbles render the result segment by
 * segment, so the original characters (and therefore copy/paste) are kept.
 *
 * The bare form stops at whitespace, quotes, brackets and CJK punctuation;
 * a trailing ASCII full stop/comma/colon/semicolon belongs to the sentence.
 */
const TODO_LINK_RE =
  /\[[^\]\n]+\]\(tiny-todo:\/\/[^)\s]+\)|tiny-todo:\/\/[^\s<>"'()[\]{}，。；：！？、]+/g

export function linkifyTodoUris(text: string): TodoUriSegment[] {
  const segments: TodoUriSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(TODO_LINK_RE)) {
    const raw = match[0]
    const start = match.index ?? 0
    const isMarkdown = !raw.startsWith(`${TODO_SCHEME}://`)
    // A markdown link keeps its brackets; a bare URI drops trailing sentence punctuation.
    const segmentText = isMarkdown ? raw : raw.replace(/[.,;:!?]+$/, '')
    const href = isMarkdown
      ? segmentText.slice(segmentText.indexOf('](') + 2, -1)
      : segmentText
    if (start > cursor) segments.push({ text: text.slice(cursor, start) })
    segments.push(
      isMarkdown
        ? { text: segmentText, href, markdown: true }
        : { text: segmentText, href },
    )
    cursor = start + segmentText.length
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) })
  return segments
}
