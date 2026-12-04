/**
 * Lane layout for the git tree (Stage 7).
 *
 * Commits arrive newest-first, which is exactly `git log --date-order`, so the
 * graph can be laid out in one pass: keep a row of "columns expecting a hash",
 * put each commit in the column waiting for it (or the first free one), then
 * hand that column to its first parent and give extra parents new columns.
 * Links are drawn later as curves between the two rows, which is all a merge
 * needs — no per-row stitching, so a long-lived branch stays one smooth line.
 */
import type { GitCommit } from '@/shared/git'

export interface GraphNode {
  commit: GitCommit
  row: number
  lane: number
}

export interface GraphLink {
  fromRow: number
  fromLane: number
  toRow: number
  toLane: number
}

export interface GitLayout {
  nodes: GraphNode[]
  links: GraphLink[]
  /** number of columns the graph needs */
  lanes: number
}

/** Lane colours, cycled. Kept in sync with the app's accent palette. */
export const LANE_COLORS = [
  '#6d5efc',
  '#0a84ff',
  '#30b0c7',
  '#30d158',
  '#ff9f0a',
  '#ff375f',
  '#bf5af2',
  '#8e8e93',
] as const

export function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length]
}

function firstFree(columns: (string | null)[]): number {
  return columns.indexOf(null)
}

export function layoutGitGraph(commits: GitCommit[]): GitLayout {
  const nodes: GraphNode[] = []
  const columns: (string | null)[] = []
  const seen = new Set<string>()

  for (const commit of commits) {
    if (seen.has(commit.hash)) continue
    seen.add(commit.hash)

    let lane = columns.indexOf(commit.hash)
    if (lane === -1) {
      lane = firstFree(columns)
      if (lane === -1) {
        lane = columns.length
        columns.push(null)
      }
    }

    nodes.push({ commit, row: nodes.length, lane })

    // Every column waiting for this commit is now satisfied.
    for (let i = 0; i < columns.length; i += 1) {
      if (columns[i] === commit.hash) columns[i] = null
    }

    commit.parents.forEach((parent, index) => {
      if (seen.has(parent)) return
      const waiting = columns.indexOf(parent)
      if (waiting !== -1) {
        // already tracked by another branch; just leave it
        return
      }
      if (index === 0 && columns[lane] === null) {
        columns[lane] = parent
        return
      }
      let free = firstFree(columns)
      if (free === -1) {
        free = columns.length
        columns.push(null)
      }
      columns[free] = parent
    })

    while (columns.length > 0 && columns[columns.length - 1] === null) columns.pop()
  }

  const index = new Map<string, GraphNode>()
  for (const node of nodes) index.set(node.commit.hash, node)

  const links: GraphLink[] = []
  for (const node of nodes) {
    for (const parent of node.commit.parents) {
      const target = index.get(parent)
      if (!target) continue
      links.push({
        fromRow: node.row,
        fromLane: node.lane,
        toRow: target.row,
        toLane: target.lane,
      })
    }
  }

  const lanes = nodes.reduce((max, node) => Math.max(max, node.lane + 1), 1)
  return { nodes, links, lanes }
}

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** “3m”, “5h”, “2d”, “6w”, then a date — the usual compact commit age. */
export function commitAge(time: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round(now / 1000 - time))
  if (seconds < MINUTE) return 'now'
  if (seconds < HOUR) return `${Math.floor(seconds / MINUTE)}m`
  if (seconds < DAY) return `${Math.floor(seconds / HOUR)}h`
  if (seconds < 7 * DAY) return `${Math.floor(seconds / DAY)}d`
  if (seconds < 30 * DAY) return `${Math.floor(seconds / (7 * DAY))}w`
  if (seconds < 365 * DAY) return `${Math.floor(seconds / (30 * DAY))}mo`
  return `${Math.floor(seconds / (365 * DAY))}y`
}
