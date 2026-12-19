import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  applyProjectBoard,
  parseProjectBoard,
  projectBoardFrom,
  serializeProjectBoard,
} from '../src/shared/projectBoard'
import { handleProjects } from '../backend/mcp/tools/projects'
import type { McpOptions, McpStore, ToolCallContext } from '../backend/mcp/types'
import type { Library } from '../src/shared/types'

const T1 = '2026-12-10T01:00:00.000Z'
const T2 = '2026-12-11T02:00:00.000Z'
const NOW = '2026-12-17T03:00:00.000Z'

const project = (id: string, key: string, target = '/work/tinytodo') => ({
  id,
  key,
  title: key,
  repo: { kind: 'local', target },
  order: 1,
  createdAt: T1,
  updatedAt: T1,
})

const sourceLibrary = (): Library =>
  normalizeLibrary({
    version: 15,
    projects: [project('proj_src', 'tinytodo'), project('proj_other', 'other', '/work/other')],
    tags: [
      {
        id: 'tag_preset_research',
        title: '💻 Research',
        color: '#0a84ff',
        preset: 'research',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'tag_backend',
        title: 'Backend',
        color: '#30b0c7',
        preset: null,
        order: 2,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'tag_unused',
        title: 'Unused',
        color: '#ff453a',
        preset: null,
        order: 3,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: 'task_done',
        title: '已完成的任务',
        notes: 'history body',
        status: 'completed',
        stage: 'done',
        projectId: 'proj_src',
        tagIds: ['tag_preset_research', 'tag_backend'],
        order: 1,
        createdAt: T1,
        updatedAt: T1,
        completedAt: T2,
      },
      {
        id: 'task_open',
        title: '仍在进行',
        status: 'open',
        stage: 'doing',
        projectId: 'proj_src',
        order: 2,
        createdAt: T1,
        updatedAt: T2,
      },
      {
        id: 'task_deleted',
        title: 'deleted — omitted',
        status: 'open',
        stage: 'todo',
        projectId: 'proj_src',
        deletedAt: T2,
        updatedAt: T2,
      },
      {
        id: 'task_other',
        title: 'other project',
        status: 'open',
        stage: 'todo',
        projectId: 'proj_other',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    memos: [
      {
        id: 'memo_done',
        taskId: 'task_done',
        title: '结论',
        body: '# 完整 markdown\n\n正文',
        updatedAt: T2,
      },
      {
        id: 'memo_deleted',
        taskId: 'task_done',
        title: 'deleted',
        body: 'gone',
        updatedAt: T2,
        deletedAt: T2,
      },
    ],
    proposals: [
      {
        id: 'proposal_1',
        projectId: 'proj_src',
        title: '调研',
        goal: '目标',
        status: 'active',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'proposal_other',
        projectId: 'proj_other',
        title: 'other',
        order: 2,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    chatMessages: [
      {
        id: 'chat_1',
        taskId: 'task_done',
        projectId: 'proj_src',
        sender: 'user',
        content: '不该进入 board.json',
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    agentRuns: [
      {
        id: 'run_1',
        agentId: 'agent_1',
        agentName: 'A',
        modelId: 'model_1',
        role: 'coder',
        taskType: 'code',
        taskId: 'task_done',
        projectId: 'proj_src',
        prompt: 'secret prompt',
        status: 'ok',
        startedAt: T1,
        updatedAt: T1,
      },
    ],
  })

describe('projectBoardFrom', () => {
  it('exports tasks, memos, proposals and referenced tags — not chat or runs', () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    expect(board.kind).toBe('tiny-todo-project-board')
    expect(board.version).toBe(1)
    expect(board.projectKey).toBe('tinytodo')
    expect(board.exportedAt).toBe(T2)
    expect(board.tasks.map((task) => task.id)).toEqual(['task_done', 'task_open'])
    expect(board.tasks[0].tagIds).toEqual(['preset:research', 'title:backend'])
    expect(board.memos.map((memo) => memo.id)).toEqual(['memo_done'])
    expect(board.memos[0].body).toBe('# 完整 markdown\n\n正文')
    expect(board.memos[0].bodyLoaded).toBe(true)
    expect(board.proposals.map((proposal) => proposal.id)).toEqual(['proposal_1'])
    expect(board.tags.map((tag) => tag.id)).toEqual(['preset:research', 'title:backend'])
    expect(board).not.toHaveProperty('chatMessages')
    expect(board).not.toHaveProperty('agentRuns')
    expect(JSON.stringify(board)).not.toContain('secret prompt')
    expect(JSON.stringify(board)).not.toContain('不该进入')
  })

  it('returns null for an unknown or deleted project', () => {
    expect(projectBoardFrom(sourceLibrary(), 'proj_missing')).toBeNull()
  })
})

describe('parse / serialize project board', () => {
  it('round-trips through stable, pretty, newline-terminated JSON', () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    const json = serializeProjectBoard(board)
    expect(json.endsWith('\n')).toBe(true)
    expect(json).toContain('\n  "kind": "tiny-todo-project-board"')
    expect(parseProjectBoard(JSON.parse(json))).toEqual(board)
    expect(serializeProjectBoard(parseProjectBoard(JSON.parse(json))!)).toBe(json)
  })

  it('rejects a different kind, version or missing project key', () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    expect(parseProjectBoard({ ...board, kind: 'other' })).toBeNull()
    expect(parseProjectBoard({ ...board, version: 2 })).toBeNull()
    expect(parseProjectBoard({ ...board, projectKey: '' })).toBeNull()
    expect(parseProjectBoard(null)).toBeNull()
    expect(parseProjectBoard('nope')).toBeNull()
  })
})

describe('applyProjectBoard', () => {
  const freshLibrary = (): Library =>
    normalizeLibrary({
      version: 15,
      projects: [project('proj_new', 'tinytodo')],
      tags: [
        {
          id: 'tag_local_research',
          title: '💻 Research',
          color: '#0a84ff',
          preset: 'research',
          order: 1,
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    })

  it('seeds a fresh project: remaps projectId, keeps ids, matches tags and adds unknown ones', () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    const result = applyProjectBoard(freshLibrary(), board, 'proj_new', {
      now: NOW,
      makeTagId: () => 'tag_new_backend',
    })
    const lib = result.library
    expect(result.imported).toEqual({ tasks: 2, memos: 1, proposals: 1, resolutions: 0, reviewComments: 0, consultations: 0, tags: 1 })

    const done = lib.tasks.find((task) => task.id === 'task_done')!
    expect(done.projectId).toBe('proj_new')
    expect(done.tagIds).toEqual(['tag_local_research', 'tag_new_backend'])
    expect(lib.tasks.some((task) => task.id === 'task_deleted')).toBe(false)
    expect(lib.proposals.find((item) => item.id === 'proposal_1')?.projectId).toBe('proj_new')
    expect(lib.memos.find((memo) => memo.id === 'memo_done')?.body).toBe('# 完整 markdown\n\n正文')
    expect(lib.tags.find((tag) => tag.id === 'tag_new_backend')).toMatchObject({
      title: 'Backend',
      preset: null,
    })
    expect(lib.tags).toHaveLength(2)
    expect(lib.agentRuns).toEqual([])
  })

  it('is idempotent and re-exports the same bytes after import', () => {
    const original = projectBoardFrom(sourceLibrary(), 'proj_src')!
    const originalJson = serializeProjectBoard(original)
    const local = freshLibrary()
    const first = applyProjectBoard(local, parseProjectBoard(JSON.parse(originalJson))!, 'proj_new', {
      now: NOW,
      makeTagId: () => 'tag_new_backend',
    })
    const second = applyProjectBoard(first.library, original, 'proj_new', {
      now: NOW,
      makeTagId: () => 'tag_should_not_be_used',
    })
    expect(second.library.tasks).toHaveLength(2)
    expect(second.library.memos).toHaveLength(1)
    expect(second.library.proposals).toHaveLength(1)
    expect(second.library.tags).toHaveLength(2)

    const reExported = projectBoardFrom(second.library, 'proj_new')!
    expect(serializeProjectBoard(reExported)).toBe(originalJson)
  })

  it('ignores a board whose projectKey does not match the adopted project', () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    const lib = normalizeLibrary({
      projects: [project('proj_new', 'different-key')],
    })
    const result = applyProjectBoard(lib, board, 'proj_new', { now: NOW })
    expect(result.library).toBe(lib)
    expect(result.imported.tasks).toBe(0)
  })
})

describe('MCP scan_projects imports a board only on first adoption', () => {
  const scanResult = {
    roots: ['/work'],
    visited: 1,
    at: NOW,
    folders: [
      {
        path: '/work/tinytodo',
        key: 'tinytodo',
        file: { key: 'tinytodo', title: 'TinyTodo' },
        hasFile: true,
        hasGit: true,
      },
    ],
  }

  function context(library: Library, options: McpOptions) {
    let current = library
    const store: McpStore = {
      read: async () => current,
      write: async (mutate) => {
        current = normalizeLibrary(mutate(current))
        return current
      },
    }
    const ctx: ToolCallContext = {
      name: 'scan_projects',
      args: {},
      library: current,
      stamp: NOW,
      store,
      options,
      broadcastChat: () => {},
      log: () => {},
    }
    return { ctx, read: () => current }
  }

  it('imports board.json when the project is created, and never again', async () => {
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    let reads = 0
    const options: McpOptions = {
      store: { read: async () => normalizeLibrary(null), write: async () => normalizeLibrary(null) },
      token: 't',
      apiToken: 'a',
      port: 0,
      version: 'test',
      projectScan: async () => scanResult,
      readProjectBoard: async () => {
        reads += 1
        return reads === 1 ? board : { ...board, tasks: [] }
      },
    }

    const parse = (value: Awaited<ReturnType<typeof handleProjects>>) =>
      JSON.parse((value as { content: { text: string }[] }).content[0].text) as {
        created: { key: string; path: string }[]
        updated: unknown[]
        imported: { tasks: number }
      }

    const first = context(normalizeLibrary(null), options)
    const created = parse(await handleProjects(first.ctx))
    expect(created.created).toEqual([{ key: 'tinytodo', path: '/work/tinytodo' }])
    expect(created.imported.tasks).toBe(2)
    expect(first.read().projects).toHaveLength(1)
    const projectId = first.read().projects[0].id
    expect(first.read().tasks.map((task) => task.id)).toEqual(['task_done', 'task_open'])
    expect(first.read().tasks[0].projectId).toBe(projectId)
    expect(reads).toBe(1)

    const second = context(first.read(), options)
    const again = parse(await handleProjects(second.ctx))
    expect(again.created).toEqual([])
    expect(again.updated).toEqual([])
    expect(again.imported.tasks).toBe(0)
    expect(reads).toBe(1)
    expect(second.read().tasks.map((task) => task.id)).toEqual(['task_done', 'task_open'])
  })
})

/* ── backend/projectBoard.ts: filesystem write/read/sync ─────────────────── */

interface Entry {
  dir: boolean
  content: string
}

const files = new Map<string, Entry>()

function seed(path: string, content = '') {
  files.set(path, { dir: false, content })
}
function seedDir(path: string) {
  files.set(path, { dir: true, content: '' })
}

const tjsStub = {
  async stat(path: string) {
    const entry = files.get(path)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return { isDirectory: entry.dir, isFile: !entry.dir, size: entry.content.length }
  },
  async readFile(path: string) {
    const entry = files.get(path)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return new TextEncoder().encode(entry.content)
  },
  async writeFile(path: string, content: string) {
    seed(path, String(content))
  },
  async rename(from: string, to: string) {
    const entry = files.get(from)
    if (!entry) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    files.delete(from)
    files.set(to, entry)
  },
  async remove(path: string) {
    files.delete(path)
  },
}

async function loadBackendBoard() {
  vi.stubGlobal('tjs', tjsStub)
  return await import('../backend/projectBoard')
}

describe('backend projectBoard', () => {
  beforeEach(() => {
    files.clear()
    seedDir('/')
    seedDir('/work')
    seedDir('/work/tinytodo')
    seedDir('/work/tinytodo/.ProjectTask')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('writes only when a .ProjectTask folder exists, atomically and unchanged skipped', async () => {
    const { readProjectBoard, writeProjectBoard } = await loadBackendBoard()
    const board = projectBoardFrom(sourceLibrary(), 'proj_src')!
    const path = await writeProjectBoard('/work/tinytodo', board, '/home')
    expect(path).toBe('/work/tinytodo/.ProjectTask/board.json')
    expect(files.has('/work/tinytodo/.ProjectTask/board.json.tmp')).toBe(false)
    expect(await readProjectBoard('/work/tinytodo', '/home')).toEqual(board)

    const mtimeBefore = files.get('/work/tinytodo/.ProjectTask/board.json')!.content
    expect(await writeProjectBoard('/work/tinytodo', board, '/home')).toBe(path)
    expect(files.get('/work/tinytodo/.ProjectTask/board.json')!.content).toBe(mtimeBefore)

    // a folder without the marker is left alone
    seedDir('/work/plain')
    expect(await writeProjectBoard('/work/plain', board, '/home')).toBeNull()
    expect(files.has('/work/plain/.ProjectTask/board.json')).toBe(false)
  })

  it('syncs local projects with marker folders and skips remote/missing/empty ones', async () => {
    const { syncProjectBoards, resetProjectBoardCache } = await loadBackendBoard()
    resetProjectBoardCache()
    seedDir('/work/empty')
    seedDir('/work/empty/.ProjectTask')
    seedDir('/work/remote')
    const lib = normalizeLibrary({
      ...sourceLibrary(),
      projects: [
        project('proj_src', 'tinytodo', '/work/tinytodo'),
        project('proj_none', 'no-marker', '/work/no-marker'),
        project('proj_empty', 'empty', '/work/empty'),
        project('proj_remote', 'remote', 'https://example.com/x.git'),
      ],
    })
    lib.projects[3].repo = { kind: 'remote', target: 'https://example.com/x.git' } as never

    const first = await syncProjectBoards(lib, '/home')
    expect(first.written).toEqual(['/work/tinytodo/.ProjectTask/board.json'])
    expect(first.failed).toEqual([])
    expect(files.has('/work/no-marker/.ProjectTask/board.json')).toBe(false)
    expect(files.has('/work/empty/.ProjectTask/board.json')).toBe(false)

    // unchanged content is not rewritten (cache + byte comparison)
    const again = await syncProjectBoards(lib, '/home')
    expect(again.written).toEqual([])
    resetProjectBoardCache()
    const afterReset = await syncProjectBoards(lib, '/home')
    expect(afterReset.failed).toEqual([])
    const content = files.get('/work/tinytodo/.ProjectTask/board.json')!.content
    expect(JSON.parse(content).projectKey).toBe('tinytodo')

    // an existing empty board is cleared when the project loses its last task
    seed('/work/empty/.ProjectTask/board.json', '{"old":true}')
    resetProjectBoardCache()
    const cleared = await syncProjectBoards(lib, '/home')
    expect(cleared.written).toContain('/work/empty/.ProjectTask/board.json')
    expect(files.get('/work/empty/.ProjectTask/board.json')!.content).not.toContain('old')
  })
})
