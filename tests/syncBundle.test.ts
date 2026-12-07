import { describe, expect, it } from 'vitest'
import { writeProjectBundles } from '../backend/syncBundle'
import type { ProjectDocs } from '../src/shared/docs'
import type { GitGraph } from '../src/shared/git'

const docs = (key: string): ProjectDocs => ({
  ok: true,
  path: `/repos/${key}`,
  readme: null,
  agents: null,
  stages: [],
  snapshots: [{ name: 'home.png', rel: 'home.png', bytes: 3 }],
  hasStageDir: false,
  hasSnapshotDir: true,
})

const graph: GitGraph = { ok: true, kind: 'local', target: '/repos/a', commits: [] }

describe('writeProjectBundles', () => {
  it('writes docs, graph, snapshots and manifest', async () => {
    const files = new Map<string, string | Uint8Array>()
    const dirs: string[] = []
    const manifest = await writeProjectBundles({
      dir: '/sync',
      home: '/home',
      cache: '/cache',
      listProjects: () => [
        { key: 'a', name: 'A', repo: { kind: 'local', target: '/repos/a' } },
        { key: 'b', name: 'B', repo: { kind: 'local', target: '  ' } },
      ],
      docs: async (repo) => docs(repo.target.slice('/repos/'.length)),
      graph: async () => graph,
      mkdir: async (path) => {
        dirs.push(path)
      },
      writeFile: async (path, data) => {
        files.set(path, data)
      },
      readFile: async () => new Uint8Array([1, 2, 3]),
      now: () => '2026-12-07T00:00:00.000Z',
    })

    expect(manifest.projects).toEqual([{ key: 'a', name: 'A', path: 'projects/a' }])
    expect(JSON.parse(files.get('/sync/projects/a/docs.json') as string).path).toBeUndefined()
    expect(JSON.parse(files.get('/sync/projects/a/git.json') as string).ok).toBe(true)
    expect(files.get('/sync/projects/a/snapshots/home.png')).toEqual(new Uint8Array([1, 2, 3]))
    expect(JSON.parse(files.get('/sync/projects/index.json') as string).projects).toHaveLength(1)
    expect(dirs).toContain('/sync/projects/a/snapshots')
    // 空 target 的项目被跳过
    expect(files.has('/sync/projects/b/docs.json')).toBe(false)
  })

  it('isolates a failing project', async () => {
    const files = new Map<string, string | Uint8Array>()
    const manifest = await writeProjectBundles({
      dir: '/sync',
      home: '/home',
      cache: '/cache',
      listProjects: () => [
        { key: 'bad', name: 'Bad', repo: { kind: 'local', target: '/bad' } },
        { key: 'ok', name: 'OK', repo: { kind: 'local', target: '/ok' } },
      ],
      docs: async (repo) => {
        if (repo.target === '/bad') throw new Error('boom')
        return docs('ok')
      },
      graph: async () => graph,
      mkdir: async () => {},
      writeFile: async (path, data) => {
        files.set(path, data)
      },
      readFile: async () => new Uint8Array(),
      now: () => '2026-12-07T00:00:00.000Z',
    })

    expect(manifest.projects.map((project) => project.key)).toEqual(['ok'])
  })
})
