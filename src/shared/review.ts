// Stage 38 — the board's 待验收 half.
//
// A finished agent run does not jump to Done: the card stays in the Doing column
// and the lower part of that column becomes the review queue. The state is one
// nullable timestamp on the task (`reviewAt`), so nothing about stages, selectors
// or the board's columns changes — and a task created before this field simply
// has `null`, which is why old cards need no migration.
import type { ChecklistItem, RunFailureEvidence, RunVerification, Task } from './types'

/** 无项目（Inbox）任务即个人提醒，不参与可执行任务的验收链路。 */
export function isPersonalTask(task: Pick<Task, 'projectId'>): boolean {
  return !task.projectId
}

/** 只有挂了项目的任务才可提交验收；历史无项目 reviewAt 仍按既有分支处理。 */
export function canHandInForReview(task: Pick<Task, 'projectId'>): boolean {
  return Boolean(task.projectId)
}

export interface DoingSplit {
  /** still being worked on */
  active: Task[]
  /** handed in, waiting for a human */
  review: Task[]
}

/** Split one column's tasks: `reviewAt` set = the lower half. */
export function splitDoing(tasks: Task[]): DoingSplit {
  const active: Task[] = []
  const review: Task[] = []
  for (const task of tasks) {
    if (task.reviewAt) review.push(task)
    else active.push(task)
  }
  // newest hand-in first: that is the one you are about to look at
  review.sort(
    (a, b) => (Date.parse(b.reviewAt ?? '') || 0) - (Date.parse(a.reviewAt ?? '') || 0),
  )
  return { active, review }
}

/** "3 h" — how long it has been waiting in the queue. */
export function waitingLabel(reviewAt: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - (Date.parse(reviewAt) || now)) / 60_000))
  // 30 s ago rounds to 1 m; call anything under a minute "now"
  if (minutes <= 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

/* ── Stage 53 — 验收标准与证据 ─────────────────────────────────────────── */

export interface AcceptanceSplit {
  /** 必须满足：未勾选时验收面板要明确点名 */
  required: ChecklistItem[]
  /** 建议满足：不挡住验收 */
  suggested: ChecklistItem[]
  metRequired: number
  unmetRequired: number
}

/**
 * 把 checklist 拆成验收标准。旧卡片没有 `required` 标记，全部算「建议」——
 * 这样升级后不会突然多出一堆「必须未满足」。
 */
export function splitAcceptance(checklist: ChecklistItem[]): AcceptanceSplit {
  const required = checklist.filter((item) => item.required === true)
  const suggested = checklist.filter((item) => item.required !== true)
  const metRequired = required.filter((item) => item.done).length
  return { required, suggested, metRequired, unmetRequired: required.length - metRequired }
}

/**
 * Stage 53 — 派单时附在 prompt 后的卡片上下文。
 *
 * 以前 `defaultPrompt` 只有一句「推进这张卡片」，agent 看不到验收标准，也看不到
 * 上一次为什么被退回。这里把两者写进上下文，并明确要求用 `record_verification`
 * 回写证据，而不是在备注里自述。
 */
export function reviewPromptBlock(
  task: Pick<Task, 'checklist' | 'reviewNote'>,
): string {
  const { required, suggested } = splitAcceptance(task.checklist)
  const lines: string[] = []
  if (required.length > 0) {
    lines.push('验收标准（必须满足）：')
    for (const item of required) lines.push(`- [${item.done ? 'x' : ' '}] ${item.title}`)
  }
  if (suggested.length > 0) {
    lines.push('参考标准（建议满足）：')
    for (const item of suggested) lines.push(`- [${item.done ? 'x' : ' '}] ${item.title}`)
  }
  const note = task.reviewNote.trim()
  if (note) lines.push(`上次退回原因：${note}`)
  if (lines.length === 0) return ''
  lines.push('交付要求：跑过的命令、退出码和测试结果用 `record_verification` 回写到本次运行。')
  return lines.join('\n')
}


/* ── Stage 79 — 失败测试定位与返工模板 ──────────────────────────────────── */

export const REWORK_NOTE_LIMIT = 1200
export const REWORK_FAILURE_LIMIT = 10

export interface ReworkLabels {
  /** Localized introductory line, e.g. "Fix the failing tests below:" */
  intro: string
  /** Localized instruction that must survive truncation. */
  instruction: string
  /** Localized "+N more" line builder for omitted failures. */
  more: (n: number) => string
}

export interface FailureReworkInput {
  verification?: RunVerification | null
  failedCount?: number | null
  labels: ReworkLabels
  limit?: number
}

/** True when failure-test evidence exists (explicit failures or a failed test count). */
export function hasTestFailureEvidence(verification: RunVerification | null | undefined): boolean {
  if (!verification) return false
  return (verification.failures?.length ?? 0) > 0 || (verification.tests?.failed ?? 0) > 0
}

/** One compact line: `name (file:line): message` with missing parts omitted. */
export function formatFailureLine(failure: RunFailureEvidence): string {
  const name = (failure.name ?? '').trim()
  const file = (failure.file ?? '').trim()
  const lineValue = failure.line
  const line =
    typeof lineValue === 'number' && Number.isFinite(lineValue) && lineValue > 0
      ? Math.trunc(lineValue)
      : null
  const message = (failure.message ?? '').replace(/\s+/g, ' ').trim()
  if (!name) return message
  let head = name
  if (file) head += line !== null ? ` (${file}:${line})` : ` (${file})`
  else if (line !== null) head += ` (line ${line})`
  return message ? `${head}: ${message}` : head
}

/**
 * Build the editable rework draft for ReviewPanel. Returns an empty string
 * when there is no failed-test evidence. The localized instruction is always
 * preserved while failure lines/header are truncated to fit `limit`.
 */
export function buildFailureReworkNote(input: FailureReworkInput): string {
  const verification = input.verification
  const allFailures = verification?.failures ?? []
  const linesAll = allFailures
    .slice(0, REWORK_FAILURE_LIMIT)
    .map(formatFailureLine)
    .filter((line) => line.length > 0)
    .map((line) => `- ${line}`)
  const reported =
    typeof input.failedCount === 'number' && Number.isFinite(input.failedCount)
      ? Math.max(0, Math.trunc(input.failedCount))
      : (verification?.tests?.failed ?? 0)
  const totalFailed = Math.max(reported, allFailures.length)
  if (linesAll.length === 0 && totalFailed === 0) return ''

  const intro = input.labels.intro.trim()
  const instruction = input.labels.instruction.trim()
  const limit = Math.max(1, Math.trunc(input.limit ?? REWORK_NOTE_LIMIT))
  const clamp = (text: string) => {
    if (text.length <= limit) return text
    return limit <= 1 ? text.slice(0, limit) : `${text.slice(0, limit - 1)}…`
  }
  if (instruction.length + 2 >= limit) return clamp(instruction)

  const suffix = `\n\n${instruction}`
  const compose = (lines: string[]) => {
    const omitted = Math.max(0, totalFailed - lines.length)
    const parts = [intro, ...lines]
    if (omitted > 0) parts.push(input.labels.more(omitted))
    const body = parts.filter(Boolean).join('\n')
    return body ? `${body}${suffix}` : instruction
  }

  let lines = linesAll.slice()
  let text = compose(lines)
  while (text.length > limit && lines.length > 0) {
    lines = lines.slice(0, -1)
    text = compose(lines)
  }
  if (text.length > limit) {
    const maxBody = limit - suffix.length
    if (maxBody <= 0) return clamp(instruction)
    const body = compose(lines).slice(0, -suffix.length)
    const clipped = body.length > maxBody ? `${body.slice(0, Math.max(0, maxBody - 1))}…` : body
    text = `${clipped}${suffix}`
  }
  return text
}
