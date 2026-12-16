import type { ProjectDoc } from '@/shared/docs'

/** Default number of most-recent stage notes expanded on the project page. */
export const STAGE_VISIBLE_LIMIT = 10

export type StageSortMode = 'newest' | 'oldest'

/** `Stage65.md` → 65, `Stage10-add-agent.md` → 10; no number → null. */
export function stageOrdinal(name: string): number | null {
  const match = /(\d+)/.exec(name)
  return match ? Number(match[1]) : null
}

function compareStageNames(a: ProjectDoc, b: ProjectDoc, mode: StageSortMode): number {
  const aNum = stageOrdinal(a.name)
  const bNum = stageOrdinal(b.name)
  const left = aNum ?? Number.POSITIVE_INFINITY
  const right = bNum ?? Number.POSITIVE_INFINITY
  const diff = mode === 'newest' ? right - left : left - right
  if (diff !== 0) return diff
  return a.name.localeCompare(b.name)
}

/** Sort stage notes by modified time; equal times fall back to stage number. */
export function sortStagesByTime(
  stages: readonly ProjectDoc[],
  mode: StageSortMode,
): ProjectDoc[] {
  return [...stages].sort((a, b) => {
    const diff = mode === 'newest' ? b.mtime - a.mtime : a.mtime - b.mtime
    return diff !== 0 ? diff : compareStageNames(a, b, mode)
  })
}

/**
 * Default view expands the latest 10 notes and folds the rest; the chosen sort
 * mode orders whichever slice is visible. Expand-all shows every stage in the
 * same order.
 */
export function visibleStages(
  stages: readonly ProjectDoc[],
  options: { sort: StageSortMode; expanded: boolean; limit?: number },
): { visible: ProjectDoc[]; hidden: number } {
  const limit = options.limit ?? STAGE_VISIBLE_LIMIT
  const pool = options.expanded
    ? [...stages]
    : sortStagesByTime(stages, 'newest').slice(0, limit)
  const visible = sortStagesByTime(pool, options.sort)
  return { visible, hidden: Math.max(0, stages.length - visible.length) }
}
