/**
 * Stage 57 — 失败经验回流。
 *
 * 卡片被退回（reviewAt → null 且回到 Doing）时，把「日期 · 卡片 · 运行摘要 ·
 * 退回原因」追加到项目仓库的 `Stage/Lessons.md`。这样反复出现的失败会沉淀在
 * 项目文档里，下次派单和人工复盘都能查到，而不是散落在单张卡片的 reviewNote。
 *
 * 纯函数（detect / lessonLines / appendLessonLines）负责可测的文本逻辑；
 * `recordLessons` 只在项目是本地仓库时做 best-effort 落盘，失败不影响保存。
 */
import { decode, exists } from './fsutil'
import { clipText } from '../src/shared/dispatch'
import type { AgentRun, Library } from '../src/shared/types'

const LESSONS_DIR = 'Stage'
const LESSONS_FILE = 'Lessons.md'

const LESSONS_HEADER = [
  '# Lessons — 失败经验回流',
  '',
  '> 每次卡片被退回，这里自动追加一行：日期 · 卡片 · 运行摘要 · 退回原因（Stage/Lessons.md）。',
].join('\n')

export interface LessonEntry {
  projectId: string
  taskId: string
  title: string
  reason: string
  runLine: string
  at: string
}

function runSummary(run: AgentRun | null): string {
  if (!run) return ''
  const parts: string[] = []
  if (run.status !== 'ok') parts.push(`run ${run.status}`)
  const verification = run.verification
  if (verification) {
    const failed = verification.commands.filter((item) => item.exitCode !== 0)
    if (failed.length) {
      parts.push(`失败命令 ${failed.slice(0, 2).map((item) => item.command).join(', ')}`)
    }
    if (verification.tests && (verification.tests.failed ?? 0) > 0) {
      parts.push(`失败测试 ${verification.tests.failed}/${verification.tests.total}`)
    }
  }
  return parts.join('；')
}

/** 找出本次保存里被退回的卡片（reviewAt 从有到无，且回到 doing）。 */
export function rejectionEntries(before: Library, after: Library): LessonEntry[] {
  const beforeById = new Map(before.tasks.map((task) => [task.id, task]))
  const latestRuns = new Map<string, AgentRun>()
  for (const run of after.agentRuns ?? []) {
    if (run.deletedAt || !run.taskId) continue
    const current = latestRuns.get(run.taskId)
    if (!current || run.startedAt > current.startedAt) latestRuns.set(run.taskId, run)
  }
  const entries: LessonEntry[] = []
  for (const task of after.tasks) {
    const previous = beforeById.get(task.id)
    if (!previous || !task.projectId) continue
    const rejected = Boolean(previous.reviewAt) && !task.reviewAt && task.stage === 'doing'
    if (!rejected) continue
    const reason = clipText(task.reviewNote ?? '', 240)
    if (!reason) continue
    entries.push({
      projectId: task.projectId,
      taskId: task.id,
      title: task.title,
      reason,
      runLine: runSummary(latestRuns.get(task.id) ?? null),
      at: task.updatedAt,
    })
  }
  return entries
}

/** 一条经验变成一行 Markdown，日期取 updatedAt 的日期部分。 */
export function lessonLines(entries: LessonEntry[]): string[] {
  return entries.map((entry) => {
    const date = entry.at.slice(0, 10)
    const title = entry.title.replace(/\s+/g, ' ').trim() || entry.taskId
    const parts = [date, title]
    if (entry.runLine) parts.push(entry.runLine)
    parts.push(`退回原因：${entry.reason}`)
    return `- ${parts.join(' · ')}`
  })
}

/** 去重追加到已有文档末尾；新建文件时带上说明头。 */
export function appendLessonLines(
  existing: string,
  lines: string[],
): { content: string; appended: string[] } {
  const trimmed = existing.trimEnd()
  const appended = lines.filter((line) => line.trim() && !trimmed.includes(line))
  if (appended.length === 0) return { content: existing, appended: [] }
  const base = trimmed || LESSONS_HEADER
  return { content: `${base}\n${appended.join('\n')}\n`, appended }
}

function expandHome(target: string, home: string): string {
  if (target === '~') return home
  if (target.startsWith('~/')) return `${home}/${target.slice(2)}`
  return target
}

/**
 * 把本次被退回的卡片汇入各自项目的 `Stage/Lessons.md`。
 * 只处理 kind === 'local' 的项目；写盘失败只打日志，不阻塞库保存。
 */
export async function recordLessons(app: TinyApp, before: Library, after: Library): Promise<void> {
  const entries = rejectionEntries(before, after)
  if (entries.length === 0) return

  let home = ''
  try {
    home = (await app.paths()).home
  } catch {
    return
  }

  const byProject = new Map<string, LessonEntry[]>()
  for (const entry of entries) {
    const list = byProject.get(entry.projectId)
    if (list) list.push(entry)
    else byProject.set(entry.projectId, [entry])
  }

  for (const [projectId, list] of byProject) {
    const project = after.projects.find((item) => item.id === projectId)
    if (!project || project.deletedAt) continue
    if (project.repo?.kind !== 'local' || !project.repo.target.trim()) continue
    const dir = expandHome(project.repo.target.trim(), home)
    const path = `${dir}/${LESSONS_DIR}/${LESSONS_FILE}`
    try {
      const existing = (await exists(path)) ? decode(await tjs.readFile(path)) : ''
      const { content, appended } = appendLessonLines(existing, lessonLines(list))
      if (appended.length === 0) continue
      await tjs.makeDir(`${dir}/${LESSONS_DIR}`, { recursive: true })
      await tjs.writeFile(path, content)
    } catch (error) {
      console.error('todo lessons: write failed', error)
    }
  }
}
