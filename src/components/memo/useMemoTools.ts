/**
 * The memo editor's text tools (Stage 52 / Nib-1 split).
 *
 * Everything here works on the textarea's current selection, so it lives beside
 * the editor rather than inside it: MemoEditor keeps the layout and the save
 * path, this hook keeps the `**bold**` style edits.
 */
import type { RefObject } from 'react'

export function lineBounds(value: string, start: number, end: number): [number, number] {
  const from = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const to = value.indexOf('\n', end)
  return [from, to === -1 ? value.length : to]
}

export interface MemoTools {
  wrap: (before: string, after?: string, placeholder?: string) => void
  prefix: (make: (index: number) => string, isPrefixed?: (line: string) => boolean) => void
  insert: (snippet: string) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void
}

export function useMemoTools({
  body,
  edit,
  textareaRef,
  onCycleMode,
}: {
  body: string
  edit: (mutate: (value: string) => string, select?: [number, number]) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  onCycleMode: () => void
}): MemoTools {
  const wrap = (before: string, after = before, placeholder = '') => {
    const element = textareaRef.current
    if (!element) return
    const start = element.selectionStart
    const end = element.selectionEnd
    const selected = body.slice(start, end) || placeholder
    edit(
      (value) => `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`,
      [start + before.length, start + before.length + selected.length],
    )
  }

  const prefix = (
    make: (index: number) => string,
    isPrefixed = (line: string) => line.startsWith(make(0)),
  ) => {
    const element = textareaRef.current
    if (!element) return
    const [from, to] = lineBounds(body, element.selectionStart, element.selectionEnd)
    const block = body.slice(from, to)
    const lines = block.split('\n')
    const already = lines.every(isPrefixed)
    const next = lines
      .map((line, index) => (already ? line.replace(make(index), '') : `${make(index)}${line}`))
      .join('\n')
    edit((value) => `${value.slice(0, from)}${next}${value.slice(to)}`, [from, from + next.length])
  }

  const insert = (snippet: string) => {
    const element = textareaRef.current
    const start = element?.selectionStart ?? body.length
    const end = element?.selectionEnd ?? body.length
    const lead = start === 0 || body[start - 1] === '\n' ? '' : '\n'
    edit((value) => `${value.slice(0, start)}${lead}${snippet}${value.slice(end)}`, [
      start + lead.length + snippet.length,
      start + lead.length + snippet.length,
    ])
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const meta = event.metaKey || event.ctrlKey
    if (event.key === 'Tab') {
      event.preventDefault()
      wrap('  ', '')
      return
    }
    if (!meta) return
    const key = event.key.toLowerCase()
    if (key === 'b') {
      event.preventDefault()
      wrap('**', '**', 'bold')
    } else if (key === 'i') {
      event.preventDefault()
      wrap('*', '*', 'italic')
    } else if (key === 'k') {
      event.preventDefault()
      wrap('[', '](https://)', 'link')
    } else if (key === 'e') {
      event.preventDefault()
      onCycleMode()
    }
  }

  return { wrap, prefix, insert, onKeyDown }
}
