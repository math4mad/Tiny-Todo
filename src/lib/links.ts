/**
 * Web-link helpers for the dock's link shelf (Stage 6).
 *
 * A link is a plain URL plus metadata; nothing is fetched to render a card, so
 * the shelf works offline. Favicons come from the site itself when the platform
 * will show them, with the host's first letter as the fallback.
 */
import { createId, type LinkCategory, type WebLink } from '@/shared/types'
import { nowIso } from './utils'

/** `example.com/docs` → `https://example.com/docs`; garbage → ''. */
export function normalizeUrl(input: string): string {
  const text = input.trim()
  if (!text) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.toString()
  } catch {
    return ''
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Title guess for a pasted URL: the last meaningful path segment, else the host. */
export function titleForUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = segments.at(-1)?.replace(/\.(html?|php|md)$/i, '').replace(/[-_]+/g, ' ')
    const host = parsed.host.replace(/^www\./, '')
    if (last && last.length > 2 && !/^\d+$/.test(last)) {
      return `${last[0].toUpperCase()}${last.slice(1)} · ${host}`
    }
    return host
  } catch {
    return url
  }
}

export function makeLink(fields: Partial<WebLink> & Pick<WebLink, 'url'>): WebLink {
  const stamp = nowIso()
  const url = normalizeUrl(fields.url) || fields.url
  return {
    id: createId('link'),
    categoryId: null,
    notes: '',
    accessMode: 'mcp-proxy',
    pinned: false,
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    url,
    title: (fields.title ?? '').trim() || titleForUrl(url),
  }
}

export function makeLinkCategory(fields: Partial<LinkCategory> & Pick<LinkCategory, 'title'>): LinkCategory {
  const stamp = nowIso()
  return {
    id: createId('linkcat'),
    color: '#6d5efc',
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    ...fields,
    title: fields.title.trim() || 'Category',
  }
}

/** Case-insensitive match over title, url, notes and the category name. */
export function matchesLink(
  link: WebLink,
  categoryTitle: string,
  query: string,
): boolean {
  const text = query.trim().toLowerCase()
  if (!text) return true
  return [link.title, link.url, link.notes, hostOf(link.url), categoryTitle]
    .join(' ')
    .toLowerCase()
    .includes(text)
}

/** DuckDuckGo's icon endpoint needs no key and 404s gracefully. */
export function faviconUrl(url: string): string {
  const host = hostOf(url)
  return `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`
}
