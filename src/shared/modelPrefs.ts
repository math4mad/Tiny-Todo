/**
 * T3Code P0-2 — device-level model picker preferences.
 *
 * Favourites and hidden models are a taste of this machine, not a fact about
 * the library, so they live in the app store next to the theme, never in the
 * synced Library. Both lists are plain arrays of model ids.
 */
export interface ModelPrefs {
  favoriteModelIds: string[]
  hiddenModelIds: string[]
}

/** Drops non-strings, blanks and duplicates from a stored list. */
export function normalizeModelIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== 'string') continue
    const id = entry.trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

export function normalizeModelPrefs(value: unknown): ModelPrefs {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    favoriteModelIds: normalizeModelIds(source.favoriteModelIds),
    hiddenModelIds: normalizeModelIds(source.hiddenModelIds),
  }
}
