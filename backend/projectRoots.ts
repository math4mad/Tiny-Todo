/**
 * Stage 26 — the folders scanned for `.ProjectTask/project.json`.
 *
 * Kept in the app store, not in the library: an absolute path belongs to the
 * machine it was typed on, and syncing ~/Programming from a Mac to a Windows
 * box would only produce a dead root.
 */
const SCAN_ROOTS_KEY = 'project.scanRoots'
let scanRoots: string[] = []

export function currentScanRoots(): string[] {
  return scanRoots
}

export async function resolveScanRoots(app: TinyApp): Promise<void> {
  let saved: unknown = null
  try {
    saved = await app.store.get(SCAN_ROOTS_KEY)
  } catch {
    // first run
  }
  if (Array.isArray(saved)) {
    scanRoots = saved.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  }
  if (!scanRoots.length) {
    const paths = await app.paths()
    scanRoots = [`${paths.home}/Programming`]
  }
}


export async function saveScanRoots(app: TinyApp, roots: string[]): Promise<string[]> {
  const clean = [
    ...new Set(
      roots
        .map((root) => String(root ?? '').trim().replace(/\/+$/, ''))
        .filter((root) => root.length > 0),
    ),
  ]
  scanRoots = clean
  try {
    await app.store.set(SCAN_ROOTS_KEY, clean)
  } catch {
    // a failing store must not lose the in-memory roots
  }
  return scanRoots
}
