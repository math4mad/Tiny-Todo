// Tag helpers shared by the page and the pure rules.
//
// Kept out of `lib/tagPresets` because that module imports i18n (it renders
// localized labels), and `shared/` must stay free of UI concerns.
import type { Tag } from './types'
import { translate } from '@/i18n/translations'

/** `💻 Research` → `research`: what “already have this tag?” compares. */
export function tagKey(title: string): string {
  return title
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .trim()
    .toLowerCase()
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

/** Belt and braces: the preset lookup and the i18n table must agree. */
export const RESEARCH_LABELS = ['en', 'zh'].map((lang) =>
  tagKey(translate(lang as 'en' | 'zh', 'tag.preset.research')),
)
