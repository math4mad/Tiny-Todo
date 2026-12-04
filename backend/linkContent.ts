/**
 * Fetch a shelf link's page and hand an agent clean text instead of raw HTML.
 *
 * Why in the backend: the network request and the parsing happen in local code
 * the agent cannot influence, so what reaches a model is bounded, tag-free and
 * reproducible. The page never fetches a link just to render its card.
 *
 * This is deliberately dependency-free (no readability/jsdom): strip the parts
 * that never carry prose, keep headings / paragraphs / lists / code / links as
 * markdown, collapse whitespace. Good enough for docs pages, which is what the
 * shelf is for.
 */

const MAX_HTML_BYTES = 512 * 1024
const MAX_TEXT_CHARS = 40_000
const TIMEOUT_MS = 10_000

export interface FetchedContent {
  url: string
  /** final URL after redirects */
  finalUrl: string
  status: number
  contentType: string
  title: string
  /** markdown for HTML pages, verbatim text for plain/JSON */
  text: string
  /** bytes of the body actually read (capped) */
  bytes: number
  truncated: boolean
}

function decodeEntities(input: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
    copy: '©',
    middot: '·',
  }
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match)
}

/** HTML → markdown-ish text. Bounded by the caller, ordered for readability. */
export function htmlToText(html: string): string {
  let body = html
    // drop everything that is never prose
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg|canvas|iframe|form|select)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(head|nav|footer|aside)\b[\s\S]*?<\/\1>/gi, '')
    // block-level → blank lines
    .replace(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, tag: string, inner: string) => {
      const level = Number(tag[1])
      const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '\n\n'
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
      const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      return text ? `\n- ${text}` : ''
    })
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
      // Keep entities escaped here: tags are stripped first, decoded last, so a
      // decoded `<` inside code can never be mistaken for markup.
      const text = inner.replace(/<[^>]+>/g, '').trim()
      return text ? `\n\n\`\`\`\n${text}\n\`\`\`\n\n` : '\n\n'
    })
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => `\`${inner.replace(/<[^>]+>/g, '').trim()}\``)
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
      const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      if (!text) return ''
      return /^https?:/i.test(href) ? `[${text}](${href})` : text
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|tr|table|blockquote)>/gi, '\n\n')
    .replace(/<(p|div|section|article|tr|table|blockquote)\b[^>]*>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
  body = decodeEntities(body)
  return body
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function titleOf(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? decodeEntities(match[1]).replace(/\s+/g, ' ').trim() : ''
}

/**
 * GET a URL and return cleaned text. `mode` decides how much trust to give the
 * body: `api-endpoint` keeps it verbatim, everything else goes through the
 * HTML stripper (plain text passes through unchanged).
 */
export async function fetchLinkContent(url: string, mode: 'mcp-proxy' | 'api-endpoint'): Promise<FetchedContent> {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: {
      // Some docs sites 403 a bare fetch; identify honestly.
      'user-agent': 'Todo-LinkShelf/1.0 (+local agent reading a saved link)',
      accept: 'text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.5',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  const contentType = response.headers.get('content-type') ?? ''
  const buffer = await response.arrayBuffer()
  const bytes = Math.min(buffer.byteLength, MAX_HTML_BYTES)
  const body = new TextDecoder().decode(buffer.slice(0, bytes))
  const isHtml = /html/i.test(contentType) || /^\s*<(!doctype|html)/i.test(body)

  const cleaned = isHtml && mode !== 'api-endpoint' ? htmlToText(body) : body.trim()
  const text = cleaned.length > MAX_TEXT_CHARS ? `${cleaned.slice(0, MAX_TEXT_CHARS)}\n\n…[truncated]` : cleaned

  return {
    url,
    finalUrl: response.url || url,
    status: response.status,
    contentType,
    title: isHtml ? titleOf(body) : '',
    text,
    bytes,
    truncated: buffer.byteLength > bytes || cleaned.length > MAX_TEXT_CHARS,
  }
}
