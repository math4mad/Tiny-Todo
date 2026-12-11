/** tiny API handlers: the library itself — load, pull, save, locale, tray counts. */
import { mergeLibraries, normalizeLibrary } from '../../src/shared/library'
import type { Library } from '../../src/shared/types'
import {
  currentLibrary,
  database,
  enqueue,
  readExport,
  setLastKnown,
  storageInfo,
  writeToStore,
} from '../storage'
import { detectLanguage, language, setLanguage, setSummary, updateTray, type Summary } from '../tray'

export const libraryApi: Record<string, TinyApiHandler> = {
  load: async () => {
    const { path, db, mode } = storageInfo()
    const disk = await readExport()
    const library = await currentLibrary()
    setLastKnown(library)
    return { library, path, db, mode, found: Boolean(disk.library || library) }
  },

  pull: async () => {
    const { path, db, mode } = storageInfo()
    const disk = await readExport()
    const library = await currentLibrary()
    if (disk.library) database()?.writeLibrary(library)
    setLastKnown(library)
    return { library, path, db, mode, found: Boolean(disk.library || library) }
  },

  save: async ({ library }: { library: Library }) =>
    enqueue(async () => {
      const { path, db, mode } = storageInfo()
      const disk = await readExport()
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
      return {
        library: merged,
        path,
        db,
        mode,
        savedAt: new Date().toISOString(),
      }
    }),

  /** Stage 13 — what the database holds, for the settings panel and for tests. */
  'db:info': async () => {
    const db = database()
    return db ? await db.info() : null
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
