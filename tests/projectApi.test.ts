import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchProjectDocs, fetchProjectGraph, projectImageUrl } from '../src/lib/projectApi'

const repo = { kind: 'local' as const, target: '/Users/me/My Project' }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('project api client', () => {
  it('encodes the repo in every query', () => {
    expect(projectImageUrl(repo, 'Snapshot/a b.png')).toBe(
      '/api/project/image?kind=local&target=%2FUsers%2Fme%2FMy+Project&rel=Snapshot%2Fa+b.png',
    )
  })

  it('reads docs from /api/project/docs', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, readme: '# Hi', stages: [], snapshots: [] })),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchProjectDocs(repo)).resolves.toMatchObject({ ok: true, readme: '# Hi' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/project/docs?kind=local&target=%2FUsers%2Fme%2FMy+Project',
      { cache: 'no-store' },
    )
  })

  it('reads the commit graph from /api/project/git', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, commits: [] }))))
    await expect(
      fetchProjectGraph({ kind: 'remote', target: 'https://github.com/me/x.git' }),
    ).resolves.toEqual({ ok: true, commits: [] })
  })

  it('surfaces the backend error text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'Unknown project repo' }), { status: 404 })),
    )
    await expect(fetchProjectDocs(repo)).rejects.toThrow('Unknown project repo')
  })

  it('falls back to the HTTP status when the body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 502 })))
    await expect(fetchProjectDocs(repo)).rejects.toThrow('HTTP 502')
  })
})
