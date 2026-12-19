// Stage 81 — M7 traceable direct intervention helpers (hash + target).
import type { Task } from './types'

export const INTERVENTION_LIMIT = 500

export type InterventionTarget = 'title' | 'notes' | 'checklist' | 'commit'

export function interventionTarget(
  changes: Partial<Pick<Task, 'title' | 'notes' | 'checklist' | 'commit'>>,
): InterventionTarget | null {
  if (changes.checklist !== undefined) return 'checklist'
  if (changes.notes !== undefined) return 'notes'
  if (changes.title !== undefined) return 'title'
  if (changes.commit !== undefined) return 'commit'
  return null
}

export function interventionValue(
  task: Pick<Task, 'title' | 'notes' | 'checklist' | 'commit'>,
  target: InterventionTarget,
): unknown {
  switch (target) {
    case 'title':
      return task.title
    case 'notes':
      return task.notes
    case 'commit':
      return task.commit
    case 'checklist':
      return task.checklist.map((item) => ({
        id: item.id,
        title: item.title,
        done: item.done,
        required: item.required === true,
      }))
  }
}

/** Stable short hash for before/after intervention snapshots (no content stored). */
export function hashIntervention(value: unknown): string {
  const raw = JSON.stringify(value ?? null)
  let hash = 2166136261 >>> 0
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}
