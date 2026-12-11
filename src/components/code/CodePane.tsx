import { useEffect, useRef } from 'react'
import { EditorView } from '@codemirror/view'
import { languageExtension, readOnlyState } from './cm'

/**
 * Stage 42 — a read-only CodeMirror view of one file, loaded on demand.
 *
 * This module is the lazy half of the code view: importing it pulls CodeMirror
 * in, which is why `CodeView` renders it through `React.lazy` — the ~190 KB only
 * downloads when someone actually opens a file.
 */
export default function CodePane({
  text,
  language,
  className,
}: {
  text: string
  language: string
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)

  useEffect(() => {
    const element = host.current
    if (!element) return
    let live = true
    let created: EditorView | null = null
    void (async () => {
      const { isDark } = await import('./cm')
      const extension = await languageExtension(language)
      if (!live) return
      created = new EditorView({
        state: readOnlyState(text, extension, isDark()),
        parent: element,
      })
      view.current = created
    })()
    return () => {
      live = false
      created?.destroy()
      view.current = null
    }
  }, [text, language])

  return <div ref={host} className={className} />
}
