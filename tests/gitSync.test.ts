import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GitSync, type GitResult } from '../backend/gitSync'
import { normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'

function lib(id: string, updatedAt: string): Library {
  return normalizeLibrary({
    tasks: [
      {
        id,
        title: id,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt,
      },
    ],
  })
}

const ok: GitResult = { exit_status: 0, stdout: '', stderr: '' }

function makeGit(script: Record<string, GitResult[]> = {}) {
  const calls: string[][] = []
  const counts: Record<string, number> = {}
  const git = async (args: string[]): Promise<GitResult> => {
    calls.push(args)
    const key = args[0]
    counts[key] = (counts[key] ?? 0) + 1
    const responses = script[key]
    if (!responses?.length) return ok
    return responses[Math.min(counts[key] - 1, responses.length - 1)]
  }
  return { git, calls }
}

function build(options: {
  remote: Library | null
  local: Library | null
  git: (args: string[]) => Promise<GitResult>
}) {
  let applied: Library | null = null
  let written: Library | null = null
  const sync = new GitSync({
    dir: '/tmp/sync-repo',
    deviceId: 'test-device',
    git: options.git,
    readTodo: async () => options.remote,
    writeTodo: async (library) => {
      written = library
    },
    readLocal: () => options.local,
    applyMerged: async (library) => {
      applied = library
    },
    now: () => '2026-12-07T00:00:00.000Z',
  })
  return {
    sync,
    applied: () => applied,
    written: () => written,
  }
}

describe('GitSync', () => {
  it('先 reset 到远端，再合并本地并推送', async () => {
    const { git, calls } = makeGit()
    const ctx = build({ remote: lib('remote', '2026-01-02T00:00:00.000Z'), local: lib('local', '2026-01-03T00:00:00.000Z'), git })

    const outcome = await ctx.sync.syncNow()

    expect(outcome.ok).toBe(true)
    expect(ctx.applied()?.tasks.map((task) => task.id).sort()).toEqual(['local', 'remote'])
    expect(calls.map((args) => args[0])).toEqual(['fetch', 'reset', 'add', 'commit', 'push'])
    expect(ctx.sync.status().lastStats).toEqual({ tasks: 2, projects: 0 })
  })

  it('push 被拒时重新拉取并重试一次', async () => {
    const { git, calls } = makeGit({
      push: [
        { exit_status: 1, stdout: '', stderr: 'rejected (fetch first)' },
        ok,
      ],
    })
    const ctx = build({ remote: lib('remote', '2026-01-02T00:00:00.000Z'), local: null, git })

    const outcome = await ctx.sync.syncNow()

    expect(outcome.ok).toBe(true)
    expect(calls.filter((args) => args[0] === 'push')).toHaveLength(2)
    expect(calls.filter((args) => args[0] === 'fetch')).toHaveLength(2)
  })

  it('fetch 失败时记录错误且不抛异常', async () => {
    const { git } = makeGit({ fetch: [{ exit_status: 1, stdout: '', stderr: 'network down' }] })
    const ctx = build({ remote: null, local: null, git })

    const outcome = await ctx.sync.syncNow()

    expect(outcome.ok).toBe(false)
    expect(outcome.error).toContain('network down')
    expect(ctx.sync.status().lastError).toContain('network down')
  })

  it('对接真实 Git 仓库：合并结果被提交并推送到远端', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tt-sync-'))
    const remote = join(root, 'remote.git')
    const work = join(root, 'work')
    execFileSync('git', ['init', '--bare', remote])
    execFileSync('git', ['clone', remote, work])
    const identity = {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    }
    writeFileSync(join(work, 'todo.json'), JSON.stringify(lib('remote', '2026-01-02T00:00:00.000Z')))
    execFileSync('git', ['-C', work, 'add', 'todo.json'], { env: identity })
    execFileSync('git', ['-C', work, 'commit', '-m', 'seed'], { env: identity })
    execFileSync('git', ['-C', work, 'push', 'origin', 'HEAD:main'], { env: identity })

    const todoPath = join(work, 'todo.json')
    const git = async (args: string[]): Promise<GitResult> => {
      try {
        const stdout = execFileSync('git', ['-C', work, ...args], { env: identity, encoding: 'utf8' })
        return { exit_status: 0, stdout, stderr: '' }
      } catch (error) {
        const err = error as { status?: number; stdout?: string; stderr?: string }
        return { exit_status: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? String(error) }
      }
    }
    const sync = new GitSync({
      dir: work,
      deviceId: 'test-device',
      git,
      readTodo: async () => normalizeLibrary(JSON.parse(readFileSync(todoPath, 'utf8'))),
      writeTodo: async (library) => writeFileSync(todoPath, JSON.stringify(library)),
      readLocal: () => lib('local', '2026-01-03T00:00:00.000Z'),
      applyMerged: async () => {},
    })

    const outcome = await sync.syncNow()

    expect(outcome.ok).toBe(true)
    const pushed = JSON.parse(execFileSync('git', ['--git-dir', remote, 'show', 'main:todo.json'], { encoding: 'utf8' })) as Library
    expect(pushed.tasks.map((task) => task.id).sort()).toEqual(['local', 'remote'])
  })

  it('没有本地改动时把远端数据写回并视为成功', async () => {
    const { git } = makeGit({ commit: [{ exit_status: 1, stdout: 'nothing to commit', stderr: '' }] })
    const ctx = build({ remote: lib('remote', '2026-01-02T00:00:00.000Z'), local: null, git })

    const outcome = await ctx.sync.syncNow()

    expect(outcome.ok).toBe(true)
    expect(ctx.written()?.tasks).toHaveLength(1)
  })
})
