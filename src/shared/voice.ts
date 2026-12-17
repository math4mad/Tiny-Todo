/** P2-2 — voice helpers kept pure so TTS copy / voice choice can be tested. */
import type { Lang } from '../i18n/translations'

export interface SpeechVoiceLike {
  id: string
  name: string
  lang: string
  quality: string
}

const QUALITY_RANK: Record<string, number> = {
  premium: 3,
  enhanced: 2,
  default: 1,
}

/** Web Speech / BCP-47 tag for the UI language. */
export function speechLangTag(lang: Lang): string {
  return lang === 'zh' ? 'zh-CN' : 'en-US'
}

/**
 * Best system voice for the UI language: prefer the same language family and
 * the highest quality; never pick a voice for a different language.
 */
export function pickVoice<T extends SpeechVoiceLike>(voices: readonly T[], lang: Lang): T | null {
  const prefix = (lang === 'zh' ? 'zh' : 'en').toLowerCase()
  const matches = voices.filter((voice) => voice.lang.toLowerCase().startsWith(prefix))
  if (matches.length === 0) return null
  return [...matches].sort(
    (a, b) =>
      (QUALITY_RANK[b.quality.toLowerCase()] ?? 0) - (QUALITY_RANK[a.quality.toLowerCase()] ?? 0) ||
      a.name.localeCompare(b.name),
  )[0]!
}

/**
 * Strip markdown / fenced action blocks so TTS reads prose instead of syntax.
 * Bounded so a long answer cannot monopolize the speaker.
 */
export function plainSpeechText(reply: string, limit = 900): string {
  const withoutActions = reply
    .replace(/```(?:assistant-actions|actions|json)?[\s\S]*?```/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
  const withoutMarkdown = withoutActions
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/(\*\*|__|~~|\*|_)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (withoutMarkdown.length <= limit) return withoutMarkdown
  const cut = withoutMarkdown.slice(0, limit)
  const lastStop = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('.'), cut.lastIndexOf('！'), cut.lastIndexOf('!'), cut.lastIndexOf('？'), cut.lastIndexOf('?'))
  if (lastStop > limit * 0.5) return cut.slice(0, lastStop + 1).trim()
  const lastSpace = cut.lastIndexOf(' ')
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : limit).trim()}…`
}
