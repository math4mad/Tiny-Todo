// Stage 38 — the board's 待验收 half.
//
// A finished agent run does not jump to Done: the card stays in the Doing column
// and the lower part of that column becomes the review queue. The state is one
// nullable timestamp on the task (`reviewAt`), so nothing about stages, selectors
// or the board's columns changes — and a task created before this field simply
// has `null`, which is why old cards need no migration.
import type { ChecklistItem, Task } from './types'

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
