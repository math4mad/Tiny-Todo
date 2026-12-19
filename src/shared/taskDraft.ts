import { clipText } from './dispatch'

/** 「发给 pi」草稿的标题上限。 */
export const TASK_DRAFT_TITLE_LIMIT = 120
/** 「发给 pi」草稿的 notes 摘要上限。 */
export const TASK_DRAFT_NOTES_LIMIT = 300
/** 「发给 pi」草稿整体上限。 */
export const TASK_DRAFT_TOTAL_LIMIT = 800

export interface TaskAssistantDraftInput {
  uri: string
  title: string
  notes: string
  labels: { task: string; title: string; notes: string }
}

/**
 * A4 / Q5 require `Task:…` in English but `任务：…` in Chinese; §4.2 keeps the
 * label values themselves punctuation-free. Derive the separator from the
 * label script so the interface stays exactly as specified.
 */
function draftColon(label: string): string {
  return /[\u3400-\u9fff]/.test(label) ? '：' : ':'
}

/**
 * 纯函数：生成预填到 Dock 助理输入框的有界任务上下文草稿。
 * 只包含任务 URI、标题与 notes 摘要，不含 checklist / review / tags 等字段。
 */
export function buildTaskAssistantDraft(input: TaskAssistantDraftInput): string {
  const title = clipText(input.title, TASK_DRAFT_TITLE_LIMIT)
  const notes = clipText(input.notes, TASK_DRAFT_NOTES_LIMIT)
  const colon = draftColon(input.labels.task)
  const lines = [
    `${input.labels.task}${colon}${input.uri}`,
    `${input.labels.title}${colon}${title}`,
  ]
  if (notes) lines.push(`${input.labels.notes}${colon}${notes}`)
  return clipText(lines.join('\n'), TASK_DRAFT_TOTAL_LIMIT)
}
