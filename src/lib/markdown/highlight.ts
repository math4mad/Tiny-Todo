/**
 * Small self-written highlighter (Nib-2).
 *
 * The memo preview owns its renderer, and a highlighter is part of that: no
 * Shiki, no Prism, no bundle-sized grammar. Five token families are enough for
 * the languages the app stores (code blocks in memos and project docs).
 */
import { escapeHtml } from './inline'

type Lang = 'js' | 'py' | 'sh' | 'sql' | 'yaml' | 'json' | 'css' | 'other'

const KEYWORDS: Record<Lang, string[]> = {
  js: `break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return super switch this throw try typeof var void while yield async await type interface enum implements declare as readonly namespace public private protected static get set true false null undefined`.split(' '),
  py: `and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return self True False try while with yield match case`.split(' '),
  sh: `case do done elif else esac fi for function if in local return then until while export set unset echo cd exit source`.split(' '),
  sql: `select from where insert into values update set delete create table alter drop index join left right inner outer on group by order limit offset as and or not null primary key foreign references`.split(' '),
  yaml: 'true false null yes no on off'.split(' '),
  json: 'true false null'.split(' '),
  css: `important media import supports keyframes`.split(' '),
  other: 'true false null'.split(' '),
}

const ALIASES: Record<string, Lang> = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', typescript: 'js', javascript: 'js',
  py: 'py', python: 'py',
  sh: 'sh', bash: 'sh', zsh: 'sh', shell: 'sh', console: 'sh',
  sql: 'sql',
  yaml: 'yaml', yml: 'yaml',
  json: 'json', jsonc: 'json',
  css: 'css', scss: 'css', less: 'css',
}

function languageOf(lang?: string): Lang {
  if (!lang) return 'other'
  return ALIASES[lang.toLowerCase()] ?? 'other'
}

// Anchored to the current cursor: `rest` starts at `i`, so an unanchored
// match would skip whitespace and advance `i` by the wrong amount, duplicating
// tokens and eating spaces/newlines.
const IDENT = /^[A-Za-z_$][\w$]*/
const NUMBER = /^\d[\d_.]*(?:e[+-]?\d+)?/i
const PUNCT = /[{}()[\];,.:=+\-*/%<>!&|?^~@#]/

function commentPrefix(lang: Lang): string[] {
  if (lang === 'py' || lang === 'sh' || lang === 'yaml') return ['#']
  if (lang === 'sql') return ['--']
  if (lang === 'json') return []
  return ['//']
}

export function highlight(code: string, lang?: string): string {
  const kind = languageOf(lang)
  if (kind === 'other' || kind === 'json') return escapeHtml(code)

  const out: string[] = []
  const keywords = new Set(KEYWORDS[kind])
  const comments = commentPrefix(kind)
  let i = 0

  const span = (cls: string, text: string) => `<span class="tok-${cls}">${escapeHtml(text)}</span>`

  while (i < code.length) {
    const rest = code.slice(i)

    const comment = comments.find((prefix) => rest.startsWith(prefix))
    if (comment) {
      const end = code.indexOf('\n', i)
      const stop = end === -1 ? code.length : end
      out.push(span('comment', code.slice(i, stop)))
      i = stop
      continue
    }
    if (kind !== 'sql' && rest.startsWith('/*')) {
      const end = code.indexOf('*/', i + 2)
      const stop = end === -1 ? code.length : end + 2
      out.push(span('comment', code.slice(i, stop)))
      i = stop
      continue
    }

    const ch = code[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1
      while (j < code.length) {
        if (code[j] === '\\') {
          j += 2
          continue
        }
        if (code[j] === ch) {
          j += 1
          break
        }
        if (code[j] === '\n' && ch !== '`') break
        j += 1
      }
      out.push(span('string', code.slice(i, j)))
      i = j
      continue
    }

    const number = NUMBER.exec(rest)
    if (number && /\d/.test(ch)) {
      out.push(span('number', number[0]))
      i += number[0].length
      continue
    }

    const ident = IDENT.exec(rest)
    if (ident) {
      const word = ident[0]
      out.push(keywords.has(word) ? span('keyword', word) : escapeHtml(word))
      i += word.length
      continue
    }

    if (PUNCT.test(ch)) {
      out.push(span('punct', ch))
      i += 1
      continue
    }

    out.push(escapeHtml(ch))
    i += 1
  }

  return out.join('')
}
