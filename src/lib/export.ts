/**
 * Markdown export — one place that turns the library's own shapes (a to-do, a
 * memo, a chat message) into plain Markdown, plus the download that ships it.
 *
 * Every surface exports through this module on purpose: the list header, the
 * research page and the forward dialog all need the same rules, and the rules
 * that matter are the boring ones — a task's notes must survive verbatim, its
 * checklist must keep its ticks, and the `tiny-todo://` link must come along so
 * the exported file can jump back into the app.
 *
 * Pure string builders + a thin browser download: no store, no React, so the
 * format is testable and the UI only chooses *what* to export.
 */
import type { ChatMessage, Memo, Project, Tag, Task } from '@/shared/types'
import { formatDateTime, formatLongDay } from '@/shared/dates'
import { memoUri, slugify, taskUri } from '@/shared/uri'
import type { Lang } from '@/i18n/translations'
import { escapeHtml, markdown, type RenderOptions } from './markdown'

/** Maps the caller already has in hand — export never reaches into the store. */
export interface ExportLookup {
  projectById?: ReadonlyMap<string, Project>
  tagById?: ReadonlyMap<string, Tag>
}

export interface TaskExportTitle {
  /** heading above the rows, e.g. the page the user exported from */
  title: string
  lang?: Lang
  now?: Date
}

export interface TaskGroupExport extends ExportLookup {
  label: string
  tasks: Task[]
}

export interface MemoExportEntry extends ExportLookup {
  memo: Memo
  taskTitle?: string | null
}

type Labels = {
  status: string
  project: string
  tags: string
  scheduled: string
  deadline: string
  repeats: string
  priority: string
  completed: string
  link: string
  open: string
  completedStatus: string
  canceled: string
  someday: string
  exportedAt: string
  count: string
  source: string
  forward: string
  updated: string
  task: string
  memo: string
  colon: string
}

const LABELS: Record<Lang, Labels> = {
  en: {
    status: 'Status',
    project: 'Project',
    tags: 'Tags',
    scheduled: 'Scheduled',
    deadline: 'Due',
    repeats: 'Repeats',
    priority: 'Priority',
    completed: 'Completed at',
    link: 'Link',
    open: 'Open',
    completedStatus: 'Done',
    canceled: 'Canceled',
    someday: 'Someday',
    exportedAt: 'Exported',
    count: 'to-dos',
    source: 'Source',
    forward: 'Forwarded from',
    updated: 'Updated',
    task: 'to-do',
    memo: 'memo',
    colon: ': ',
  },
  zh: {
    status: '状态',
    project: '项目',
    tags: '标签',
    scheduled: '计划',
    deadline: '截止',
    repeats: '重复',
    priority: '优先级',
    completed: '完成于',
    link: '链接',
    open: '未完成',
    completedStatus: '已完成',
    canceled: '已取消',
    someday: '将来某天',
    exportedAt: '导出于',
    count: '条待办',
    source: '来源',
    forward: '转发自',
    updated: '更新于',
    task: '待办',
    memo: '备忘录',
    colon: '：',
  },
}

const REPEAT_LABELS: Record<Lang, Record<string, string>> = {
  en: { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' },
  zh: { daily: '天', weekly: '周', monthly: '月', yearly: '年' },
}

const PRIORITY_LABELS: Record<Lang, string[]> = {
  en: ['none', 'low', 'medium', 'high'],
  zh: ['无', '低', '中', '高'],
}

function oneLine(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim()
}

function statusLabel(task: Task, lang: Lang): string {
  const labels = LABELS[lang]
  if (task.status === 'completed') return labels.completedStatus
  if (task.status === 'canceled') return labels.canceled
  return labels.open
}

function repeatLabel(task: Task, lang: Lang): string | null {
  if (!task.repeat) return null
  const unit = REPEAT_LABELS[lang][task.repeat.freq]
  if (lang === 'zh') return task.repeat.interval > 1 ? `每 ${task.repeat.interval} ${unit}` : `每${unit}`
  return task.repeat.interval > 1 ? `every ${task.repeat.interval} ${unit}s` : `every ${unit}`
}

/** One to-do as a Markdown block: metadata list, notes, then the checklist. */
export function taskToMarkdown(task: Task, lookup: ExportLookup = {}, lang: Lang = 'zh'): string {
  const labels = LABELS[lang]
  const project = task.projectId ? lookup.projectById?.get(task.projectId) : undefined
  const tags = task.tagIds
    .map((id) => lookup.tagById?.get(id))
    .filter((tag): tag is Tag => Boolean(tag))
    .map((tag) => `#${tag.title}`)
    .join(' ')

  const meta: string[] = [`- ${labels.status}${labels.colon}${statusLabel(task, lang)}`]
  if (project) meta.push(`- ${labels.project}${labels.colon}${oneLine(project.title)}`)
  if (tags) meta.push(`- ${labels.tags}${labels.colon}${tags}`)
  if (task.when)
    meta.push(
      `- ${labels.scheduled}${labels.colon}${
        task.when === 'someday' ? labels.someday : formatLongDay(task.when, lang)
      }`,
    )
  if (task.deadline) meta.push(`- ${labels.deadline}${labels.colon}${formatLongDay(task.deadline, lang)}`)
  if (task.priority > 0) {
    meta.push(`- ${labels.priority}${labels.colon}${PRIORITY_LABELS[lang][task.priority]}`)
  }
  const repeat = repeatLabel(task, lang)
  if (repeat) meta.push(`- ${labels.repeats}${labels.colon}${repeat}`)
  if (task.completedAt) {
    meta.push(`- ${labels.completed}${labels.colon}${formatDateTime(task.completedAt, lang)}`)
  }
  meta.push(`- ${labels.link}${labels.colon}${taskUri(project ?? null, task.id)}`)

  const blocks = [`### ${oneLine(task.title) || '—'}`, meta.join('\n')]
  if (task.notes.trim()) blocks.push(task.notes.trim())
  if (task.checklist.length > 0) {
    blocks.push(task.checklist.map((item) => `- [${item.done ? 'x' : ' '}] ${oneLine(item.title)}`).join('\n'))
  }
  return blocks.join('\n\n')
}

/**
 * A whole list: title, one exported-at line, then each group. Group headings
 * are kept because “今天 / 已完成 / 项目 A” is part of what the user saw.
 */
export function tasksToMarkdown(groups: TaskGroupExport[], options: TaskExportTitle): string {
  const lang = options.lang ?? 'zh'
  const labels = LABELS[lang]
  const now = options.now ?? new Date()
  const total = groups.reduce((sum, group) => sum + group.tasks.length, 0)
  const header = [
    `# ${oneLine(options.title)}`,
    `> ${labels.exportedAt} ${formatDateTime(now.toISOString(), lang)} · ${total} ${labels.count}`,
  ]
  const sections = groups
    .filter((group) => group.tasks.length > 0)
    .map((group) => {
      const body = group.tasks
        .map((task) => taskToMarkdown(task, group, lang))
        .join('\n\n')
      return group.label ? `## ${oneLine(group.label)}\n\n${body}` : body
    })
  return [...header, ...sections].join('\n\n')
}

function memoBlock(memo: Memo, lang: Lang, extraMeta: string[] = []): string {
  const labels = LABELS[lang]
  const heading = `### ${oneLine(memo.title) || '—'}`
  const meta = [
    ...extraMeta,
    `- ${labels.updated}${labels.colon}${formatDateTime(memo.updatedAt, lang)}`,
    `- ${labels.link}${labels.colon}${memoUri(memo.id)}`,
  ]
  const body = memo.body.trim()
  return body ? `${heading}\n\n${meta.join('\n')}\n\n${body}` : `${heading}\n\n${meta.join('\n')}`
}

/** One memo as Markdown; the body is whatever the caller already fetched. */
export function memoToMarkdown(memo: Memo, lang: Lang = 'zh'): string {
  return memoBlock(memo, lang)
}

/**
 * One memo as HTML (Nib-1): the *same* renderer the preview uses, so an export
 * and the screen cannot drift apart. The title is part of the document because
 * the preview shows it above the body.
 */
export function memoToHtml(
  memo: Pick<Memo, 'title' | 'body'>,
  options?: RenderOptions,
): string {
  const heading = memo.title.trim()
  const title = heading ? `<h1 class="memo-prose-title">${escapeHtml(heading)}</h1>\n` : ''
  return `${title}${markdown.render(memo.body, options)}`
}

/** A standalone `.html` file for one memo, styles inlined by the caller. */
export function memoHtmlDocument(
  memo: Pick<Memo, 'title' | 'body'>,
  css = '',
  options?: RenderOptions,
): string {
  const title = memo.title.trim() || 'Memo'
  return `<!doctype html>\n<html lang="zh">\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(title)}</title>\n<style>${css}</style>\n</head>\n<body>\n<article class="memo-prose">\n${memoToHtml(memo, options)}</article>\n</body>\n</html>\n`
}

/** The Research page's findings, in the same shape as a task list export. */
export function memosToMarkdown(entries: MemoExportEntry[], options: TaskExportTitle): string {
  const lang = options.lang ?? 'zh'
  const labels = LABELS[lang]
  const header = [
    `# ${oneLine(options.title)}`,
    `> ${labels.exportedAt} ${formatDateTime((options.now ?? new Date()).toISOString(), lang)} · ${entries.length} ${labels.memo}`,
  ]
  const sections = entries.map((entry) => {
    const extra = entry.taskTitle
      ? [`- ${labels.task}${labels.colon}${oneLine(entry.taskTitle)}`]
      : []
    return memoBlock(entry.memo, lang, extra)
  })
  return [...header, ...sections].join('\n\n')
}

export interface ForwardSource {
  taskTitle?: string | null
  projectTitle?: string | null
  sender: string
  /** ISO timestamp of the original message */
  at: string
  /** original message link, so the copy can point back */
  link?: string | null
}

/**
 * A forwarded message keeps its provenance and its links: the quote line names
 * the source project/to-do, sender and time, and the original body follows
 * verbatim so any attachment links (markdown or bare URLs) still work.
 */
export function messageToMarkdown(
  message: ChatMessage,
  source: ForwardSource,
  lang: Lang = 'zh',
): string {
  const labels = LABELS[lang]
  const from: string[] = []
  if (source.projectTitle) from.push(`${lang === 'zh' ? '项目' : 'project'}「${oneLine(source.projectTitle)}」`)
  if (source.taskTitle) from.push(`${lang === 'zh' ? '待办' : 'to-do'}「${oneLine(source.taskTitle)}」`)
  from.push(source.sender)
  from.push(formatDateTime(source.at, lang))
  if (source.link) from.push(source.link)
  return `> ${labels.forward} ${from.join(' · ')}\n\n${message.content.trim()}`
}

/** `已完成-20261213-1410.md`, with a Latin fallback slug for non-Latin titles. */
export function markdownFileName(prefix: string, now: Date = new Date()): string {
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('')
  const time = [String(now.getHours()).padStart(2, '0'), String(now.getMinutes()).padStart(2, '0')].join('')
  return `${slugify(prefix, 'todo')}-${stamp}-${time}.md`
}

/**
 * Hand the file to the platform. A blob URL plus `download` works in the
 * desktop webview and in a browser; the revoke is delayed because Safari drops
 * the download if the URL disappears in the same task.
 */
export function downloadMarkdown(fileName: string, markdown: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
