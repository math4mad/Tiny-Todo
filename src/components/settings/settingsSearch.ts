/**
 * T3Code P0-4 — pure settings search.
 *
 * Matches a section's translated label first (exact → prefix → substring),
 * then its translated `keywords` (e.g. "dark" finds Appearance, "env" finds
 * Agents & MCP). Ties keep the registry order so the sidebar never jumps.
 */
import type { MessageKey } from '@/i18n'
import { SETTINGS_SECTIONS, type SettingsSectionDef } from './registry'

export type SettingsTranslate = (key: MessageKey) => string

export function searchSettings(
  query: string,
  sections: SettingsSectionDef[] = SETTINGS_SECTIONS,
  t: SettingsTranslate,
): SettingsSectionDef[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return sections
  const hits: { section: SettingsSectionDef; score: number; index: number }[] = []
  sections.forEach((section, index) => {
    const label = t(section.labelKey).toLowerCase()
    let score = -1
    if (label === needle) score = 0
    else if (label.startsWith(needle)) score = 1
    else if (label.includes(needle)) score = 2
    else if ((section.keywords ?? []).some((key) => t(key).toLowerCase().includes(needle))) score = 3
    if (score >= 0) hits.push({ section, score, index })
  })
  hits.sort((a, b) => a.score - b.score || a.index - b.index)
  return hits.map((hit) => hit.section)
}
