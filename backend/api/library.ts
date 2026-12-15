/** tiny API handlers: the library itself — load, pull, save, locale, tray counts. */
import { mergeLibraries, normalizeLibrary, withMemoSummaries } from '../../src/shared/library'
import type { Library } from '../../src/shared/types'
import {
  backupInfo,
  createSnapshot,
  currentLibrary,
  database,
  enqueue,
  readExport,
  recordAuditDiff,
  restoreFromSnapshot,
  setBackupRetention,
  setLastKnown,
  storageInfo,
  writeToStore,
} from '../storage'
import { detectLanguage, language, setLanguage, setSummary, updateTray, type Summary } from '../tray'
import { recordLessons } from '../lessons'

export const libraryApi: Record<string, TinyApiHandler> = {
  load: async () => {
    const { path, db, mode } = storageInfo()
    const disk = await readExport()
    const library = await currentLibrary()
    setLastKnown(library)
    // Stage 50 — the page gets memo summaries; bodies come from `memo:get`.
    return {
      library: withMemoSummaries(library),
      path,
      db,
      mode,
      found: Boolean(disk.library || library),
    }
  },

  pull: async () => {
    const { path, db, mode } = storageInfo()
    const disk = await readExport()
    const library = await currentLibrary()
    if (disk.library) database()?.writeLibrary(library)
    setLastKnown(library)
    return {
      library: withMemoSummaries(library),
      path,
      db,
      mode,
      found: Boolean(disk.library || library),
    }
  },

  save: async ({ library }: { library: Library }, app: TinyApp) =>
    enqueue(async () => {
      const { path, db, mode } = storageInfo()
      const disk = await readExport()
      const before = await currentLibrary(disk)
      if (disk.corrupt && path) {
        try {
          await tjs.rename(path, `${path}.corrupt-${Date.now()}`)
        } catch {
          // the corrupt file stays; the write below still replaces it
        }
      }
      const incoming = normalizeLibrary(library)
      const merged = disk.library ? mergeLibraries(disk.library, incoming) : incoming
      await writeToStore(merged)
      // P0-3 — the page only sends the library; deletions are inferred here so
      // every UI delete lands in the audit table without per-action plumbing.
      recordAuditDiff(before, merged, 'ui')
      // Stage 57 — 被退回的卡片把失败经验汇入项目 Stage/Lessons.md
      await recordLessons(app, before, merged)
      return {
        // Echo the bodies the page already had (and none it did not): a page
        // that sent `A` must read back `A`, or every save would look like a
        // remote change and merge itself back in.
        library: withMemoSummaries(merged, incoming),
        path,
        db,
        mode,
        savedAt: new Date().toISOString(),
      }
    }),

  /** Stage 50 — one memo's markdown, the thing a summary row leaves out. */
  'memo:get': async ({ id }: { id: string }) => {
    const library = await currentLibrary()
    const memo = library.memos.find((item) => item.id === id)
    if (!memo || memo.deletedAt) return null
    return { memo: { ...memo, bodyLoaded: true } }
  },

  /** Stage 13 — what the database holds, for the settings panel and for tests. */
  'db:info': async () => {
    const db = database()
    return db ? await db.info() : null
  },

  /* ── P0-2 — 快照列表、立即备份、保留天数、一键恢复 ─────────────────── */

  'backup:list': async (_params: unknown, app: TinyApp) => backupInfo(app),

  'backup:snapshot': async (_params: unknown, app: TinyApp) => createSnapshot(app),

  'backup:retention': async ({ days }: { days: number }, app: TinyApp) =>
    setBackupRetention(app, days),

  'backup:restore': async ({ name }: { name: string }, app: TinyApp) =>
    restoreFromSnapshot(app, name),

  /** P0-3 — 最近 50 条破坏性操作，设置页只读展示。 */
  'audit:list': async () => database()?.recentAudit(50) ?? [],

  /** Stage 55 — 一张卡片的时间线（新的在前）。 */
  'audit:task': async ({ taskId }: { taskId: string }) => {
    const id = typeof taskId === 'string' ? taskId.trim() : ''
    if (!id) return []
    return database()?.auditForTarget(id, 100) ?? []
  },

  setLocale: async ({ language: tag }: { language: string }, app: TinyApp) => {
    setLanguage(tag === 'zh' ? 'zh' : 'en', app)
    return language()
  },

  summary: async ({ today, overdue, inbox }: Summary, app: TinyApp) => {
    setSummary({ today, overdue, inbox })
    updateTray(app)
    return true
  },

  reveal: async ({ path }: { path: string }, app: TinyApp) => {
    const { dir } = storageInfo()
    if (!dir || !path || !path.startsWith(dir)) return false
    await app.shell.reveal(path)
    return true
  },
}

/** Re-exported for the locale hook in bootstrap.ts. */
export { detectLanguage }
