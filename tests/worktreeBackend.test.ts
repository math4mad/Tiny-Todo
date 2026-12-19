import { afterEach, describe, expect, it } from 'vitest'
import {
  gitWorktreeCreate,
  gitWorktreePrune,
  gitWorktreeRemove,
} from '../backend/git'
import { inspectFolder } from '../backend/projectScan'

/**
 * Stage 83 — worktree actions against a fake tjs runtime: verifies the real
 * validation order, structured error codes and that no call ever uses --force.
 */

interface SpawnCall {
  args: string[]
  cwd?: string
}

interface SpawnResult {
  code: number
  out?: string
  err?: string
}

const savedTjs = (globalThis as { tjs?: unknown }).tjs

function installFakeTjs(options: {
  dirs: Set<string>
  files?: Record<string, string>
  onSpawn: (args: string[], cwd: string | undefined) => SpawnResult
}): SpawnCall[] {
  const calls: SpawnCall[] = []
  ;(globalThis as { tjs?: unknown }).tjs = {
    spawn(args: string[], opts?: { cwd?: string }) {
      const gitArgs = args.slice(1)
      calls.push({ args: gitArgs, cwd: opts?.cwd })
      const result = options.onSpawn(gitArgs, opts?.cwd)
      return {
        stdout: { text: async () => result.out ?? '' },
        stderr: { text: async () => result.err ?? '' },
        wait: async () => ({ exit_status: result.code }),
        kill() {},
      }
    },
    async stat(path: string) {
      if (options.files && path in options.files) {
        return { isDirectory: false, isFile: true, size: options.files[path].length }
      }
      if (options.dirs.has(path)) return { isDirectory: true, isFile: false, size: 0 }
      throw new Error('ENOENT')
    },
    async readFile(path: string) {
      const text = options.files?.[path]
      if (text === undefined) throw new Error('ENOENT')
      return new TextEncoder().encode(text)
    },
  }
  return calls
}

function porcelain(trees: { path: string; branch?: string; locked?: string; prunable?: boolean }[]): string {
  return trees
    .map((tree) => {
      const lines = [
        `worktree ${tree.path}`,
        'HEAD 1111111111111111111111111111111111111111',
        tree.branch ? `branch refs/heads/${tree.branch}` : 'detached',
      ]
      if (tree.locked) lines.push(`locked ${tree.locked}`)
      if (tree.prunable) lines.push('prunable gitdir file points to non-existent location')
      return lines.join('\n')
    })
    .join('\n\n') + '\n'
}

const local = { kind: 'local' as const, target: '/repo' }

afterEach(() => {
  ;(globalThis as { tjs?: unknown }).tjs = savedTjs
})

describe('gitWorktreeCreate', () => {
  it('refuses a branch already checked out in another tree', async () => {
    const calls = installFakeTjs({
      dirs: new Set(['/repo', '/repo-linked']),
      onSpawn: (args) => {
        if (args.join(' ') === 'worktree list --porcelain') {
          return {
            code: 0,
            out: porcelain([
              { path: '/repo', branch: 'main' },
              { path: '/repo-linked', branch: 'Agent-Self-Evolve' },
            ]),
          }
        }
        return { code: 1, err: `unexpected git ${args.join(' ')}` }
      },
    })
    const result = await gitWorktreeCreate(local, { branch: 'Agent-Self-Evolve' }, '')
    expect(result.ok).toBe(false)
    expect(result.code).toBe('branch_checked_out')
    expect(result.error).toContain('/repo-linked')
    expect(calls.some((call) => call.args[0] === 'worktree' && call.args[1] === 'add')).toBe(false)
  })

  it('creates a new branch at an auto sibling path without --force', async () => {
    let added = false
    const dirs = new Set(['/repo'])
    const calls = installFakeTjs({
      dirs,
      onSpawn: (args) => {
        const line = args.join(' ')
        if (line === 'worktree list --porcelain') {
          return {
            code: 0,
            out: porcelain([
              { path: '/repo', branch: 'main' },
              ...(added ? [{ path: '/repo-fresh', branch: 'fresh' }] : []),
            ]),
          }
        }
        if (line === 'check-ref-format --branch fresh') return { code: 0 }
        if (line === 'show-ref --verify --quiet refs/heads/fresh') return { code: 1 }
        if (line === 'status --porcelain') return { code: 0, out: '' }
        if (line === 'worktree add -b fresh /repo-fresh') {
          added = true
          dirs.add('/repo-fresh')
          return { code: 0 }
        }
        return { code: 1, err: `unexpected git ${line}` }
      },
    })
    const result = await gitWorktreeCreate(local, { branch: 'fresh' }, '')
    expect(result.ok).toBe(true)
    expect(result.worktreePath).toBe('/repo-fresh')
    expect(result.branch).toBe('fresh')
    expect(result.worktrees.map((tree) => tree.path)).toEqual(['/repo', '/repo-fresh'])
    const add = calls.find((call) => call.args[0] === 'worktree' && call.args[1] === 'add')
    expect(add?.args).toEqual(['worktree', 'add', '-b', 'fresh', '/repo-fresh'])
    expect(add?.cwd).toBe('/repo')
    expect(calls.some((call) => call.args.includes('--force'))).toBe(false)
  })

  it('refuses a path that already exists', async () => {
    installFakeTjs({
      dirs: new Set(['/repo', '/existing']),
      onSpawn: (args) => {
        const line = args.join(' ')
        if (line === 'worktree list --porcelain') return { code: 0, out: porcelain([{ path: '/repo', branch: 'main' }]) }
        if (line === 'check-ref-format --branch fresh') return { code: 0 }
        return { code: 1, err: `unexpected git ${line}` }
      },
    })
    const result = await gitWorktreeCreate(local, { branch: 'fresh', path: '/existing' }, '')
    expect(result.ok).toBe(false)
    expect(result.code).toBe('path_exists')
  })
})

describe('gitWorktreeRemove', () => {
  it('refuses dirty, locked, prunable and main worktrees without deleting anything', async () => {
    const cases = [
      { tree: { path: '/repo-linked', branch: 'feature' }, status: ' M src/a.ts\n', code: 'dirty' },
      {
        tree: { path: '/repo-linked', branch: 'feature', locked: 'busy' },
        status: '',
        code: 'locked',
      },
      {
        tree: { path: '/repo-linked', branch: 'feature', prunable: true },
        status: '',
        code: 'prunable',
      },
      { tree: { path: '/repo', branch: 'main' }, status: '', code: 'is_main' },
    ] as const
    for (const item of cases) {
      const calls = installFakeTjs({
        dirs: new Set(['/repo', '/repo-linked']),
        onSpawn: (args) => {
          const line = args.join(' ')
          if (line === 'worktree list --porcelain') {
            const others = item.tree.path === '/repo' ? [] : [{ path: '/repo', branch: 'main' }]
            return { code: 0, out: porcelain([...others, { ...item.tree }]) }
          }
          if (line === 'status --porcelain') return { code: 0, out: item.status }
          return { code: 1, err: `unexpected git ${line}` }
        },
      })
      const result = await gitWorktreeRemove(local, { path: item.tree.path }, '')
      expect(result.ok, item.code).toBe(false)
      expect(result.code, item.code).toBe(item.code)
      expect(
        calls.some((call) => call.args[0] === 'worktree' && call.args[1] === 'remove'),
        item.code,
      ).toBe(false)
      expect(calls.some((call) => call.args.includes('--force'))).toBe(false)
    }
  })

  it('removes a clean linked worktree and keeps the branch', async () => {
    let removed = false
    const dirs = new Set(['/repo', '/repo-linked'])
    const calls = installFakeTjs({
      dirs,
      onSpawn: (args) => {
        const line = args.join(' ')
        if (line === 'worktree list --porcelain') {
          return {
            code: 0,
            out: porcelain([
              { path: '/repo', branch: 'main' },
              ...(removed ? [] : [{ path: '/repo-linked', branch: 'feature' }]),
            ]),
          }
        }
        if (line === 'status --porcelain') return { code: 0, out: '' }
        if (line === 'worktree remove /repo-linked') {
          removed = true
          dirs.delete('/repo-linked')
          return { code: 0 }
        }
        return { code: 1, err: `unexpected git ${line}` }
      },
    })
    const result = await gitWorktreeRemove(local, { path: '/repo-linked' }, '')
    expect(result.ok).toBe(true)
    expect(result.worktrees.map((tree) => tree.path)).toEqual(['/repo'])
    expect(calls.find((call) => call.args[1] === 'remove')?.args).toEqual([
      'worktree',
      'remove',
      '/repo-linked',
    ])
    expect(calls.some((call) => call.args[0] === 'branch')).toBe(false)
    expect(calls.some((call) => call.args.includes('--force'))).toBe(false)
  })
})

describe('gitWorktreePrune', () => {
  it('runs worktree prune and returns the refreshed list', async () => {
    let pruned = false
    const calls = installFakeTjs({
      dirs: new Set(['/repo']),
      onSpawn: (args) => {
        const line = args.join(' ')
        if (line === 'worktree list --porcelain') {
          return {
            code: 0,
            out: porcelain([
              { path: '/repo', branch: 'main' },
              ...(pruned
                ? []
                : [{ path: '/repo-missing', branch: 'gone', prunable: true }]),
            ]),
          }
        }
        if (line === 'status --porcelain') return { code: 0, out: '' }
        if (line === 'worktree prune') {
          pruned = true
          return { code: 0 }
        }
        return { code: 1, err: `unexpected git ${line}` }
      },
    })
    const result = await gitWorktreePrune(local, '')
    expect(result.ok).toBe(true)
    expect(result.worktrees.map((tree) => tree.path)).toEqual(['/repo'])
    expect(calls.some((call) => call.args.join(' ') === 'worktree prune')).toBe(true)
  })
})

describe('inspectFolder worktree detection', () => {
  it('derives worktreeOf from a .git file pointing at .git/worktrees/<name>', async () => {
    installFakeTjs({
      dirs: new Set(['/repo-linked', '/repo-linked/.ProjectTask']),
      files: {
        '/repo-linked/.git': 'gitdir: /repo/.git/worktrees/Tiny-PM\n',
        '/repo-linked/.ProjectTask/project.json': JSON.stringify({ key: 'tinytodo', title: 'TinyTodo' }),
      },
      onSpawn: () => ({ code: 1 }),
    })
    const folder = await inspectFolder('/repo-linked')
    expect(folder).toMatchObject({
      path: '/repo-linked',
      key: 'tinytodo',
      hasFile: true,
      hasGit: true,
      worktreeOf: '/repo',
    })
  })

  it('leaves a normal .git directory without worktreeOf', async () => {
    installFakeTjs({
      dirs: new Set(['/repo', '/repo/.git']),
      files: {},
      onSpawn: () => ({ code: 1 }),
    })
    const folder = await inspectFolder('/repo')
    expect(folder?.hasGit).toBe(true)
    expect(folder?.worktreeOf).toBeUndefined()
  })
})
