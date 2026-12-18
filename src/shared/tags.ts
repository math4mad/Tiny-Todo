// Tag helpers shared by the page and the pure rules.
//
// Kept out of `lib/tagPresets` because that module imports i18n (it renders
// localized labels), and `shared/` must stay free of UI concerns.
import type { Tag } from './types'

/** `💻 Research` → `research`: what “already have this tag?” compares. */
export function tagKey(title: string): string {
  return title
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .trim()
    .toLowerCase()
}

/** Pinned tags sort above the rest; within each group keep manual order then title. */
export function byTagOrder(
  a: Pick<Tag, 'pinned' | 'order' | 'title'>,
  b: Pick<Tag, 'pinned' | 'order' | 'title'>,
): number {
  return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || a.order - b.order || a.title.localeCompare(b.title)
}

/**
 * Filter tags by a human query (case / emoji-insensitive). The input order is
 * preserved so callers can pass `selectTags` (already pinned-first).
 */
export function searchTags<T extends Pick<Tag, 'title'>>(tags: T[], query: string): T[] {
  const raw = query.trim()
  if (!raw) return tags
  const needle = raw.toLowerCase()
  const key = tagKey(raw)
  return tags.filter(
    (tag) =>
      tag.title.toLowerCase().includes(needle) ||
      (key.length > 0 && tagKey(tag.title).includes(key)),
  )
}

/** The research label in either language, emoji-free and lowercased. */
const RESEARCH_KEYS = new Set(['research', '调研'])

/**
 * Does this tag mark research? True for the preset and for a hand-made tag with
 * the same name (the library predates presets, so `Research` still counts).
 */
export function isResearchTag(tag: Tag): boolean {
  if (tag.deletedAt) return false
  if (tag.preset === 'research') return true
  return RESEARCH_KEYS.has(tagKey(tag.title))
}
