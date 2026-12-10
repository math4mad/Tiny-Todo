// Stage 38 — the board's 待验收 half.
//
// A finished agent run does not jump to Done: the card stays in the Doing column
// and the lower part of that column becomes the review queue. The state is one
// nullable timestamp on the task (`reviewAt`), so nothing about stages, selectors
// or the board's columns changes — and a task created before this field simply
// has `null`, which is why old cards need no migration.
import type { Task } from './types'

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
