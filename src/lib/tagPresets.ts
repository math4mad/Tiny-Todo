// Stage 29 — starter tags.
//
// A new library used to start with no tags at all, which means the tag menu is
// empty and every project ends up with one-off spellings. These are the few
// labels most work actually falls into, with an emoji so a board card or a row
// is readable at a glance.
//
// The label is localized: `Tag.preset` names the pair in i18n and the title is
// rewritten when the language changes (see `presetTagRelabels`), so a Chinese
// sidebar never shows “Research” and an English one never shows “调研”.
import type { MessageKey } from '@/i18n'
import { translate } from '@/i18n/translations'
import type { Lang } from '@/i18n/translations'
import type { Tag } from '@/shared/types'
import { makeTag } from './tasks'

export interface TagPreset {
  preset: string
  emoji: string
  color: string
  label: MessageKey
}

export const TAG_PRESETS: readonly TagPreset[] = [
  { preset: 'research', emoji: '💻', color: '#0a84ff', label: 'tag.preset.research' },
  { preset: 'fixbug', emoji: '🔥', color: '#ff453a', label: 'tag.preset.fixbug' },
  { preset: 'feature', emoji: '✨', color: '#bf5af2', label: 'tag.preset.feature' },
  { preset: 'refactor', emoji: '♻️', color: '#30d158', label: 'tag.preset.refactor' },
  { preset: 'docs', emoji: '📄', color: '#30b0c7', label: 'tag.preset.docs' },
  { preset: 'perf', emoji: '⚡', color: '#ff9f0a', label: 'tag.preset.perf' },
  { preset: 'test', emoji: '✅', color: '#6d5efc', label: 'tag.preset.test' },
  { preset: 'design', emoji: '🎨', color: '#ff375f', label: 'tag.preset.design' },
] as const

const LANGS: readonly Lang[] = ['en', 'zh']

export function presetOf(preset: string): TagPreset | undefined {
  return TAG_PRESETS.find((item) => item.preset === preset)
}

/** `💻 Research` — the title the tag carries. */
export function presetTitle(item: TagPreset, t: (key: MessageKey) => string): string {
  return `${item.emoji} ${t(item.label)}`
}

/** `💻 Research` → `research`: what “already have this tag?” compares. */
export function tagKey(title: string): string {
  return title
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .trim()
    .toLowerCase()
}

/** Every label a preset answers to, in every language — emoji and case aside. */
function presetKeys(item: TagPreset): Set<string> {
  return new Set(LANGS.map((lang) => tagKey(translate(lang, item.label))))
}

/**
 * The starter set for a fresh library, in the current language.
 *
 * A library that already tagged something `Research` (before presets existed)
 * must not end up with both `Research` and `💻 Research` — that tag is adopted
 * instead (see `presetTagAdoptions`), and a title that matches nothing here is
 * skipped rather than duplicated.
 */
export function makeStarterTags(
  t: (key: MessageKey) => string,
  existingTitles: readonly string[] = [],
): Tag[] {
  const stamp = Date.now()
  const taken = new Set(existingTitles.map(tagKey))
  return TAG_PRESETS.filter((item) => {
    for (const key of presetKeys(item)) if (taken.has(key)) return false
    return true
  }).map((item, index) =>
    makeTag({
      id: `tag_preset_${item.preset}`,
      title: presetTitle(item, t),
      color: item.color,
      order: stamp + index,
      preset: item.preset,
    }),
  )
}

/**
 * Tags that already carry a preset label but no `preset` key — the ones a user
 * made by hand before presets existed (`Research`, `♨️Fix-Bug`).
 *
 * Adopting them (instead of seeding a second, nearly identical tag) is what
 * makes an existing library localize: the title becomes `💻 Research` today and
 * `💻 调研` after a language switch, and the tag id — with every task that uses
 * it — stays put.
 */
export function presetTagAdoptions(tags: Tag[]): { id: string; preset: string }[] {
  const out: { id: string; preset: string }[] = []
  const claimed = new Set(
    tags.filter((tag) => tag.preset && !tag.deletedAt).map((tag) => tag.preset as string),
  )
  for (const tag of tags) {
    if (tag.preset || tag.deletedAt) continue
    const key = tagKey(tag.title)
    if (!key) continue
    const item = TAG_PRESETS.find((preset) => {
      if (claimed.has(preset.preset)) return false
      return presetKeys(preset).has(key)
    })
    if (!item) continue
    claimed.add(item.preset)
    out.push({ id: tag.id, preset: item.preset })
  }
  return out
}

/**
 * The relabels a language switch implies: preset tags whose stored title no
 * longer matches the localized one. User tags (`preset: null`) are untouched.
 */
export function presetTagRelabels(
  tags: Tag[],
  t: (key: MessageKey) => string,
): { id: string; title: string }[] {
  const out: { id: string; title: string }[] = []
  for (const tag of tags) {
    if (!tag.preset || tag.deletedAt) continue
    const item = presetOf(tag.preset)
    if (!item) continue
    const title = presetTitle(item, t)
    if (title !== tag.title) out.push({ id: tag.id, title })
  }
  return out
}
