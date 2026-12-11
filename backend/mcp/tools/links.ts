/** MCP tool domain: links. */
import { createId, type LinkCategory, type WebLink } from '../../../src/shared/types'
import { text, presentLink, findLink, findLinkCategory, normalizeLinkUrl } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'
import { fetchLinkContent } from '../../linkContent'

export const linksTools = [
  {
    name: 'list_links',
    title: 'List saved web links',
    description:
      'The dock’s link shelf (Stage 6): dev web links grouped by category. Filter by category or a text query; `url` is what opens in an app window.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Category title or id' },
        query: { type: 'string', description: 'Substring of title, URL, notes or host' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'add_link',
    title: 'Save a web link',
    description:
      'Add a link to the shelf. `url` is normalized to https:// when the scheme is missing; a missing title is derived from the URL. `category` takes a title or id (created when unknown).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        title: { type: 'string' },
        category: { type: 'string', description: 'Category title or id; omitted = uncategorized' },
        notes: { type: 'string' },
        pinned: { type: 'boolean' },
        accessMode: {
          type: 'string',
          enum: ['human-only', 'mcp-proxy', 'api-endpoint'],
          description: 'How agents may read it (default mcp-proxy)',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'delete_link',
    title: 'Delete a saved link',
    description: 'Soft-delete a shelf link by id, URL or title.',
    inputSchema: {
      type: 'object',
      properties: { link: { type: 'string', description: 'Link id, URL or title' } },
      required: ['link'],
    },
  },
  {
    name: 'fetch_link_content',
    title: 'Read a saved link',
    description:
      'Fetch a shelf link and return clean text instead of HTML: docs pages come back as markdown (headings, lists, code, links), `api-endpoint` links verbatim. Bounded to ~40k characters and 10s. Refuses `human-only` links — respect that.',
    inputSchema: {
      type: 'object',
      properties: {
        link: { type: 'string', description: 'Link id, URL or title' },
        maxChars: { type: 'number', description: 'Trim the text to this many characters (default/max 40000)' },
      },
      required: ['link'],
    },
  },
]

/** Dispatch the links tools; returns null when `name` belongs to another domain. */
export async function handleLinks(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
    case 'list_links': {
      const category = typeof args.category === 'string' ? args.category.trim() : ''
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
      let categoryId: string | null = null
      if (category) {
        const match = findLinkCategory(library, category)
        if (!match) throw new RpcToolError(`No link category matching “${category}”`)
        categoryId = match.id
      }
      const links = library.links
        .filter((link) => !link.deletedAt)
        .filter((link) => (categoryId ? link.categoryId === categoryId : true))
        .filter((link) =>
          query
            ? [link.title, link.url, link.notes].join(' ').toLowerCase().includes(query)
            : true,
        )
        .slice(0, limit)
        .map((link) => presentLink(library, link))
      return text({
        count: links.length,
        total: library.links.filter((link) => !link.deletedAt).length,
        categories: library.linkCategories
          .filter((item) => !item.deletedAt)
          .map((item) => ({
            id: item.id,
            title: item.title,
            count: library.links.filter((link) => !link.deletedAt && link.categoryId === item.id)
              .length,
          })),
        links,
      })
    }

    case 'add_link': {
      const url = normalizeLinkUrl(String(args.url ?? ''))
      if (!url) throw new RpcToolError('`url` must be an http(s) URL')
      const title = typeof args.title === 'string' ? args.title.trim() : ''
      const notes = typeof args.notes === 'string' ? args.notes : ''
      const pinned = Boolean(args.pinned)
      const modeArg = typeof args.accessMode === 'string' ? args.accessMode : ''
      const accessMode: WebLink['accessMode'] =
        modeArg === 'human-only' || modeArg === 'api-endpoint' ? modeArg : 'mcp-proxy'
      const categoryRef = typeof args.category === 'string' ? args.category.trim() : ''

      let created = false
      let linkId = ''
      const next = await store.write((lib) => {
        let categoryId: string | null = null
        if (categoryRef) {
          const existing = findLinkCategory(lib, categoryRef)
          if (existing) {
            categoryId = existing.id
          } else {
            categoryId = createId('linkcat')
            const category: LinkCategory = {
              id: categoryId,
              title: categoryRef,
              color: '#6d5efc',
              order: Date.now(),
              createdAt: stamp,
              updatedAt: stamp,
              deletedAt: null,
            }
            lib.linkCategories = [...lib.linkCategories, category]
          }
        }

        const sameUrl = lib.links.find(
          (link) => !link.deletedAt && link.url.toLowerCase() === url.toLowerCase(),
        )
        if (sameUrl) {
          linkId = sameUrl.id
          return lib
        }

        const link: WebLink = {
          id: createId('link'),
          categoryId,
          title: title || url.replace(/^https?:\/\//, '').replace(/\/$/, ''),
          url,
          notes,
          accessMode,
          pinned,
          order: Date.now(),
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
        }
        linkId = link.id
        created = true
        lib.links = [...lib.links, link]
        return lib
      })
      const saved = next.links.find((link) => link.id === linkId)
      options.onActivity?.({ tool: name, at: stamp })
      return text({
        ok: true,
        created,
        link: saved ? presentLink(next, saved) : null,
      })
    }

    case 'delete_link': {
      const ref = String(args.link ?? '')
      const target = findLink(library, ref)
      if (!target) throw new RpcToolError(`No link matching “${ref}”`)
      const next = await store.write((lib) => {
        lib.links = lib.links.map((link) =>
          link.id === target.id && !link.deletedAt
            ? { ...link, deletedAt: stamp, updatedAt: stamp }
            : link,
        )
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, deleted: true, link: presentLink(next, target) })
    }

    case 'fetch_link_content': {
      const ref = String(args.link ?? '')
      const target = findLink(library, ref)
      if (!target) throw new RpcToolError(`No link matching “${ref}”`)
      if (target.accessMode === 'human-only') {
        throw new RpcToolError(
          `“${target.title}” is marked human-only — open it yourself instead of reading it here`,
        )
      }
      let fetched
      try {
        fetched = await fetchLinkContent(target.url, target.accessMode)
      } catch (error) {
        throw new RpcToolError(
          `Could not fetch “${target.title}”: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      const limit = Math.min(Math.max(Number(args.maxChars) || 40_000, 500), 40_000)
      const body = fetched.text.slice(0, limit)
      options.onActivity?.({ tool: name, at: stamp })
      return text({
        ok: fetched.status >= 200 && fetched.status < 400,
        link: presentLink(library, target),
        status: fetched.status,
        contentType: fetched.contentType,
        pageTitle: fetched.title || null,
        finalUrl: fetched.finalUrl,
        bytes: fetched.bytes,
        chars: body.length,
        truncated: fetched.truncated || body.length < fetched.text.length,
        text: body,
      })
    }

    default:
      return null
  }
}
