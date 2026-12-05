/**
 * Thin, typed bridge to the tinyjs native layer.
 *
 * Running the page in a plain browser (`npm run dev`) is supported for
 * development: storage falls back to localStorage and native calls no-op.
 */
import type { Library } from '@/shared/types'

export interface SaveResult {
  library: Library
  path: string | null
  /** Stage 13 — the SQLite file this went through (null when unusable). */
  db?: string | null
  mode: 'icloud' | 'local' | 'browser'
  savedAt: string
}

export interface LoadResult {
  library: Library | null
  path: string | null
  /** Stage 13 — the SQLite file behind this read (null in a plain browser). */
  db?: string | null
  mode: 'icloud' | 'local' | 'browser'
  found: boolean
}

export const isDesktop = typeof window !== 'undefined' && Boolean(window.tiny)

const BROWSER_KEY = 'todo.library.v1'

export async function call<T>(method: string, params?: unknown): Promise<T> {
  if (isDesktop) return (await tiny.api.call(method, params)) as T

  switch (method) {
    case 'load': {
      const raw = localStorage.getItem(BROWSER_KEY)
      return {
        library: raw ? (JSON.parse(raw) as Library) : null,
        path: null,
        mode: 'browser',
        found: Boolean(raw),
      } as T
    }
    case 'save': {
      const { library } = params as { library: Library }
      localStorage.setItem(BROWSER_KEY, JSON.stringify(library))
      return { library, path: null, mode: 'browser', savedAt: new Date().toISOString() } as T
    }
    default:
      return undefined as T
  }
}

export function on(event: string, handler: (data: unknown) => void): () => void {
  if (!isDesktop) return () => {}
  return tiny.api.on(event, handler)
}

export function openExternal(url: string) {
  if (isDesktop) void tiny.app.shell.open(url)
  else window.open(url, '_blank', 'noopener')
}

/**
 * Open a URL inside the app: a real tinyjs window on the desktop, a tab in a
 * plain browser. Re-opening the same id focuses the window that is already
 * there instead of stacking duplicates.
 */
export function openInWindow(id: string, url: string, title?: string) {
  if (isDesktop) {
    void tiny.win.open(id, { page: url, title, size: '1120x820' }).catch(() => openExternal(url))
    return
  }
  window.open(url, '_blank', 'noopener')
}
