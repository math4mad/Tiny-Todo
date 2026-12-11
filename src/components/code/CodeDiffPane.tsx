import { useEffect, useRef } from 'react'
import { MergeView } from '@codemirror/merge'
import { EditorView } from '@codemirror/view'
import { baseExtensions, isDark, languageExtension } from './cm'

/**
 * Stage 42 — the review diff: the file before and after one commit, side by
 * side, with unchanged stretches collapsed.
 *
 * Lazy like `CodePane` (it pulls `@codemirror/merge`). A binary side, or one the
 * backend refused, is reported by the caller — this component only renders two
 * texts.
 */
export default function CodeDiffPane({
  before,
  after,
  language,
  missingBefore,
  missingAfter,
}: {
  before: string
  after: string
  language: string
  /** the file did not exist before / after the commit */
  missingBefore?: boolean
  missingAfter?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = host.current
    if (!element) return
    let live = true
    let view: MergeView | null = null
    void (async () => {
      const extension = await languageExtension(language)
      if (!live) return
      const dark = isDark()
      view = new MergeView({
        parent: element,
        a: {
          doc: before,
          extensions: [...baseExtensions(dark), extension, EditorView.editable.of(false)],
        },
        b: {
          doc: after,
          extensions: [...baseExtensions(dark), extension, EditorView.editable.of(false)],
        },
        // The review question is "what changed": hide the untouched stretches.
        collapseUnchanged: { margin: 3, minSize: 6 },
        highlightChanges: true,
        gutter: true,
      })
    })()
    return () => {
      live = false
      view?.destroy()
    }
  }, [before, after, language])

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-line/60 px-3 py-1 text-[10.5px] text-muted">
        <span className={missingBefore ? 'opacity-50' : undefined}>before</span>
        <span className="opacity-40">→</span>
        <span className={missingAfter ? 'opacity-50' : undefined}>after</span>
        <span className="ml-auto opacity-70">
          {missingBefore ? 'added in this commit' : missingAfter ? 'deleted in this commit' : ''}
        </span>
      </div>
      <div ref={host} className="min-h-0 flex-1 overflow-auto" />
    </div>
  )
}
