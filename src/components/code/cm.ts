/**
 * Stage 42 — CodeMirror wiring for the read-only viewer and the review diff.
 *
 * Everything here is imported lazily by `CodePane` / `CodeDiffPane`, so the
 * ~190 KB (gzip) editor only lands when the Code page or a diff is opened.
 *
 * The theme is built from the app's CSS variables instead of shipping two
 * palettes: the editor then follows the same light/dark switch as the rest of
 * the UI (`document.documentElement.classList` carries `.dark`).
 */
import { EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  lineNumbers,
} from '@codemirror/view'
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language'
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { keymap } from '@codemirror/view'

/** The app's palette, read from CSS so light/dark needs no second theme. */
function appTheme(dark: boolean): Extension {
  const c = (name: string, fallback: string) => `var(${name}, ${fallback})`
  return EditorView.theme(
    {
      '&': {
        color: c('--fg', dark ? '#e6e6e9' : '#1d1d1f'),
        backgroundColor: 'transparent',
        fontSize: '12px',
        height: '100%',
      },
      '.cm-content': {
        fontFamily:
          'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
        padding: '8px 0',
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        color: c('--muted', dark ? '#8e8e93' : '#8a8a8e'),
        border: 'none',
        paddingRight: '6px',
      },
      '.cm-activeLineGutter': { backgroundColor: 'transparent' },
      '.cm-activeLine': { backgroundColor: 'transparent' },
      '.cm-scroller': { overflow: 'auto', lineHeight: '1.6' },
      '.cm-content ::selection, .cm-selectionBackground': {
        backgroundColor: c('--accent-soft', dark ? '#2c2c34' : '#e8e6ff'),
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: c('--accent-soft', dark ? '#2c2c34' : '#e8e6ff'),
      },
      '.cm-cursor': { display: 'none' },
      '.cm-foldPlaceholder': {
        backgroundColor: c('--hover', 'transparent'),
        border: 'none',
        color: c('--muted', '#8a8a8e'),
      },
    },
    { dark },
  )
}

/**
 * Syntax highlighting that works with the app palette: `defaultHighlightStyle`
 * leaves colors to the theme above and only adds structure (keywords, strings,
 * comments) — no separate syntax theme package, no second palette to maintain.
 */
function highlight(dark: boolean): Extension {
  return [
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    EditorView.theme({
      '.tok-keyword, .tok-operatorKeyword, .tok-controlKeyword': {
        color: dark ? '#c792ea' : '#8b2fb5',
      },
      '.tok-string, .tok-string2': { color: dark ? '#a5d6a7' : '#1f7a45' },
      '.tok-comment': { color: dark ? '#6b7280' : '#8a8a8e', fontStyle: 'italic' },
      '.tok-number, .tok-bool, .tok-null': { color: dark ? '#ffb86c' : '#b45309' },
      '.tok-variableName, .tok-propertyName': { color: dark ? '#e6e6e9' : '#1d1d1f' },
      '.tok-definition': { color: dark ? '#82aaff' : '#1d4ed8' },
      '.tok-typeName, .tok-className': { color: dark ? '#ffcb6b' : '#8a5a00' },
      '.tok-heading': { fontWeight: '600' },
      '.tok-link': { color: dark ? '#82aaff' : '#1d4ed8' },
    }),
  ]
}

export type Language = 'ts' | 'tsx' | 'js' | 'jsx' | 'md' | 'json' | 'css' | 'html' | 'python' | 'yaml' | 'text'

/**
 * Load the grammar for one language on demand. Unknown extensions (and plain
 * text) get no grammar: the viewer still shows the file, just uncoloured.
 */
export async function languageExtension(language: string): Promise<Extension> {
  switch (language) {
    case 'ts':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true })
    case 'tsx':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })
    case 'jsx':
      return (await import('@codemirror/lang-javascript')).javascript({ jsx: true })
    case 'js':
      return (await import('@codemirror/lang-javascript')).javascript()
    case 'md':
      return (await import('@codemirror/lang-markdown')).markdown()
    case 'json':
      return (await import('@codemirror/lang-json')).json()
    case 'css':
      return (await import('@codemirror/lang-css')).css()
    case 'html':
      return (await import('@codemirror/lang-html')).html()
    case 'python':
      return (await import('@codemirror/lang-python')).python()
    case 'yaml':
      return (await import('@codemirror/lang-yaml')).yaml()
    default:
      return []
  }
}

export function isDark(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
}

/** The chrome both views share: line numbers, folding, search. */
export function baseExtensions(dark: boolean): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    foldGutter(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    keymap.of([...defaultKeymap, ...searchKeymap, ...foldKeymap, ...historyKeymap, indentWithTab]),
    appTheme(dark),
    highlight(dark),
    EditorView.lineWrapping,
  ]
}

/** A read-only editor state holding `doc` with `language` (loaded by the caller). */
export function readOnlyState(doc: string, language: Extension, dark: boolean): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      ...baseExtensions(dark),
      language,
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
    ],
  })
}
