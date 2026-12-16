// Stage 26 — the page's side of the distributed project store.
//
// The backend walks the folders and returns what it found; this module turns
// that into store dispatches, so a scan behaves exactly like a run of the
// board's own reducers (one save, normal merge, exported to every device).
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { selectLibrary } from '@/store/selectors'
import { planScan, type ScanResult } from '@/shared/projectScan'
import { applyProjectBoard, type ProjectBoardFile } from '@/shared/projectBoard'
import { call, isDesktop } from './bridge'

export interface ScanSummary {
  result: ScanResult | null
  created: number
  updated: number
  conflicts: number
  /** folders with `.git` but no `.ProjectTask/project.json` */
  candidates: number
  /** Stage 67 — history tasks imported from newly adopted `.ProjectTask/board.json` */
  imported: number
  error: string | null
}

const EMPTY: ScanSummary = {
  result: null,
  created: 0,
  updated: 0,
  conflicts: 0,
  candidates: 0,
  imported: 0,
  error: null,
}

export async function projectRoots(): Promise<string[]> {
  if (!isDesktop) return []
  try {
    const result = await call<{ roots: string[] }>('project:roots')
    return result?.roots ?? []
  } catch {
    return []
  }
}

export async function setProjectRoots(roots: string[]): Promise<string[]> {
  if (!isDesktop) return []
  const result = await call<{ roots: string[] }>('project:setRoots', { roots })
  return result?.roots ?? roots
}

/**
 * Scan, then adopt.
 *
 * `planScan` is shared with the MCP `scan_projects` tool, so a human pressing
 * “Scan now” and an agent calling the tool land on the same board.
 */
export async function scanAndAdopt(roots?: string[]): Promise<ScanSummary> {
  if (!isDesktop) return EMPTY
  try {
    const result = await call<ScanResult>('project:scan', roots?.length ? { roots } : {})
    const plan = planScan(selectLibrary(store.getState()), result?.folders ?? [])
    for (const project of plan.creates) {
      store.dispatch(entitiesActions.projectCreated(project))
    }
    for (const update of plan.updates) {
      store.dispatch(entitiesActions.projectUpdated({ id: update.id, patch: update.patch }))
    }
    // Stage 67 — only a just-created project gets seeded from its folder's
    // board.json. An existing project (already open in this library) is never
    // overwritten by the file, so later local work stays authoritative.
    let imported = 0
    for (const project of plan.creates) {
      if (project.repo?.kind !== 'local') continue
      let board: ProjectBoardFile | null = null
      try {
        board = await call<ProjectBoardFile | null>('project:board', { path: project.repo.target })
      } catch {
        board = null
      }
      if (!board) continue
      const resultBoard = applyProjectBoard(selectLibrary(store.getState()), board, project.id)
      const added = resultBoard.imported.tasks
      if (added === 0 && resultBoard.imported.memos === 0 && resultBoard.imported.proposals === 0) {
        continue
      }
      store.dispatch(entitiesActions.remoteMerged(resultBoard.library))
      imported += added
    }
    return {
      result,
      created: plan.creates.length,
      updated: plan.updates.length,
      conflicts: plan.conflicts.length,
      candidates: (result?.folders ?? []).filter((folder) => !folder.hasFile && folder.hasGit).length,
      imported,
      error: null,
    }
  } catch (error) {
    return { ...EMPTY, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Write `.ProjectTask/project.json` for one folder (a scan candidate). */
export async function writeProjectFile(path: string, key?: string): Promise<boolean> {
  if (!isDesktop) return false
  try {
    const result = await call<{ ok?: boolean }>('project:writeFile', { path, project: key ? { key } : undefined })
    return result?.ok === true
  } catch {
    return false
  }
}

/** Write the file for every project that has a local folder. */
export async function adoptAllProjects(): Promise<{ written: number; failed: number }> {
  if (!isDesktop) return { written: 0, failed: 0 }
  try {
    const result = await call<{ written?: number; failed?: unknown[] }>('project:adopt')
    return { written: result?.written ?? 0, failed: result?.failed?.length ?? 0 }
  } catch {
    return { written: 0, failed: 1 }
  }
}

/** Pick a folder with the native panel, then add it to the scan roots. */
export async function addRootFromPicker(): Promise<string | null> {
  if (!isDesktop) return null
  const picked = await tiny.dialog.pickFolder()
  if (!picked) return null
  const roots = await projectRoots()
  if (!roots.includes(picked)) await setProjectRoots([...roots, picked])
  return picked
}
