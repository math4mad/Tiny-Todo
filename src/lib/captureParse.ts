import type { Project, Tag, When } from '@/shared/types'
import { CAPTURE_TITLE_LIMIT, splitCaptureInput, type CaptureSplit } from '@/shared/capture'
import { parseQuickAdd, type QuickAddResult } from './tasks'

export interface CaptureParseContext {
  projects: Project[]
  tags: Tag[]
  defaultProjectId?: string | null
  defaultWhen?: When
}

export interface ParsedCapture {
  split: CaptureSplit
  parsed: QuickAddResult
}

function shortenCaptureTitle(title: string): string {
  if (title.length <= CAPTURE_TITLE_LIMIT) return title
  return `${title.slice(0, CAPTURE_TITLE_LIMIT - 1).trimEnd()}…`
}

/**
 * 轻量捕获入口共用的解析：先按 splitCaptureInput 拆短标题与全文 notes，
 * 再把短标题交给 parseQuickAdd。若多行输入的首行只有元数据（如“明天”），
 * parseQuickAdd 会清空标题：此时沿 notes 行序把前序纯元数据行与首个有正文
 * 的行合并解析，保留 project / when / priority / tag 元数据，并把标题收在
 * CAPTURE_TITLE_LIMIT 内；split.notes 始终保留完整原文。
 */
export function parseCaptureInput(raw: string, context: CaptureParseContext): ParsedCapture {
  const split = splitCaptureInput(raw)
  const parsed = parseQuickAdd(split.title, context)
  if (!split.split || parsed.title.trim()) return { split, parsed }

  const lines = split.notes
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const prefixes: string[] = []
  for (const line of lines) {
    const candidate = [...prefixes, line].join(' ')
    const next = parseQuickAdd(candidate, context)
    if (next.title.trim()) {
      return { split, parsed: { ...next, title: shortenCaptureTitle(next.title) } }
    }
    prefixes.push(line)
  }
  return { split, parsed }
}
