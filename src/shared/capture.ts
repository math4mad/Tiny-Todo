/** 轻量捕获拆题：长文本折叠为短标题并在 notes 保留全文。 */

/** 标题最大长度（含省略号）。 */
export const CAPTURE_TITLE_LIMIT = 80
/** 超过该长度的单行输入也会触发拆题。 */
export const CAPTURE_TRIGGER_LIMIT = 80

export interface CaptureSplit {
  /** 交给 parseQuickAdd 的短标题；短单行时为规范化原文。 */
  title: string
  /** 需拆题时为规范化后的完整原文；短单行时为空串。 */
  notes: string
  /** 是否发生了拆题。 */
  split: boolean
}

/**
 * 纯函数：规范化换行与首尾空白后，若存在非空后续行或压缩长度超过
 * 80 字符，则返回首行短标题 + 全文 notes；否则保持短单行旧行为。
 */
export function splitCaptureInput(raw: string): CaptureSplit {
  const normalized = String(raw ?? '').replace(/\r\n?/g, '\n').trim()
  if (!normalized) return { title: '', notes: '', split: false }

  const lines = normalized.split('\n')
  const firstIndex = lines.findIndex((line) => line.trim().length > 0)
  const firstLine = firstIndex >= 0 ? lines[firstIndex] : ''
  const hasFollowingLine = lines.slice(firstIndex + 1).some((line) => line.trim().length > 0)
  const collapsedLength = normalized.replace(/\s+/g, ' ').trim().length

  if (!hasFollowingLine && collapsedLength <= CAPTURE_TRIGGER_LIMIT) {
    return { title: normalized, notes: '', split: false }
  }

  const collapsedTitle = firstLine.replace(/\s+/g, ' ').trim()
  const title =
    collapsedTitle.length > CAPTURE_TITLE_LIMIT
      ? `${collapsedTitle.slice(0, CAPTURE_TITLE_LIMIT - 1).trimEnd()}…`
      : collapsedTitle

  return { title, notes: normalized, split: true }
}
