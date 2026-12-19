import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  cleanupRunWorkspace,
  createRunWorkspace,
  prepareRunWorkspace,
  resetRunWorkspaces,
  rollbackRunWorkspace,
} from '../backend/runWorkspace'

/**
 * Stage 84 — per-run workspace lifecycle against a real temporary git repo.
 * A thin tjs adapter over node:child_process/fs lets the backend modules run
 * their real git commands (worktree add/remove, reset/clean, commit, status).
 */

const savedTjs = (globalThis as { tjs?: unknown }).tjs
const roots: string[] = []

function processAdapter() {
  return {
    spawn(args: string[], options?: { cwd?: string }) {
      const child = spawn(args[0], args.slice(1), {
        cwd: options?.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let out = ''
      let err = ''
      let resolveOut: (value: string) => void = () => undefined
      let resolveErr: (value: string) => void = () => undefined
      let resolveDone: (value: { exit_status: number }) => void = () => undefined
      const outPromise = new Promise<string>((resolve) => {
        resolveOut = resolve
      })
      const errPromise = new Promise<string>((resolve) => {
        resolveErr = resolve
      })
      const done = new Promise<{ exit_status: number }>((resolve) => {
        resolveDone = resolve
      })
      child.stdout?.on('data', (chunk) => {
        out += String(chunk)
      })
      child.stderr?.on('data', (chunk) => {
        err += String(chunk)
      })
      child.on('close', (code) => {
        resolveOut(out)
        resolveErr(err)
        resolveDone({ exit_status: code ?? 1 })
      })
      return {
        stdout: { text: () => outPromise },
        stderr: { text: () => errPromise },
        wait: async () => done,
        kill() {
          child.kill()
        },
        stdin: { close() {} },
      }
    },
    async stat(target: string) {
      const s = await import('node:fs/promises').then((fs) => fs.stat(target))
      return { isDirectory: s.isDirectory(), isFile: s.isFile(), size: s.size }
    },
    async readFile(target: string) {
      const fs = await import('node:fs/promises')
      return new Uint8Array(await fs.readFile(target))
    },
  }
}

function setupRepo(): { root: string; repo: string; baseSha: string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'todo-runws-')))
  roots.push(root)
  const repo = path.join(root, 'repo')
  mkdirSync(repo)
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  writeFileSync(path.join(repo, 'README.md'), 'hello\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'init')
  const baseSha = git(repo, 'rev-parse', 'HEAD').trim()
  return { root, repo, baseSha }
}

function branches(repo: string): string {
  return execFileSync('git', ['branch', '--list'], { cwd: repo, encoding: 'utf8' })
}

describe('per-run git worktree workspace', () => {
  afterEach(() => {
    ;(globalThis as { tjs?: unknown }).tjs = savedTjs
    resetRunWorkspaces()
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('isolates a run in a new worktree/branch, auto-commits on success, keeps it for review, and rolls back on request', async () => {
    const { repo, baseSha } = setupRepo()
    ;(globalThis as { tjs?: unknown }).tjs = processAdapter()

    const created = await createRunWorkspace('seat_success', repo, '', { label: 'Fix the bug' })
    expect(created.ok, created.ok ? '' : created.error).toBe(true)
    if (!created.ok) return
    const workspace = created.workspace
    expect(workspace).toMatchObject({
      mode: 'worktree',
      branch: 'agent/run-seat_success',
      mainCwd: repo,
      baseSha,
      baseBranch: 'main',
      mainDirtyBefore: false,
      cleanup: 'active',
    })
    expect(existsSync(workspace.path)).toBe(true)
    expect(readFileSync(path.join(workspace.path, 'README.md'), 'utf8')).toBe('hello\n')

    writeFileSync(path.join(workspace.path, 'README.md'), 'changed in worktree\n')
    const prepared = await prepareRunWorkspace('seat_success', { ok: true })
    expect(prepared.cleanup).toBe(false)
    expect(prepared.workspace).toMatchObject({
      cleanup: 'kept',
      autoCommitted: true,
      branch: 'agent/run-seat_success',
    })
    expect(prepared.end?.sha).not.toBe(baseSha)
    expect(prepared.end?.dirty).toBe(false)
    // main worktree never saw the change
    expect(readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('hello\n')
    expect(branches(repo)).toContain('agent/run-seat_success')

    const rolled = await rollbackRunWorkspace(
      {
        mainCwd: workspace.mainCwd,
        path: workspace.path,
        branch: workspace.branch,
        baseSha: workspace.baseSha,
      },
      '',
    )
    expect(rolled.ok, rolled.error).toBe(true)
    expect(rolled.rolledBackAt).toBeTruthy()
    expect(existsSync(workspace.path)).toBe(false)
    expect(branches(repo)).not.toContain('agent/run-seat_success')
    expect(readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('hello\n')
  })

  it('cleans up a clean workspace with no changes after the run', async () => {
    const { repo } = setupRepo()
    ;(globalThis as { tjs?: unknown }).tjs = processAdapter()
    const created = await createRunWorkspace('seat_empty', repo, '')
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspace = created.workspace

    const prepared = await prepareRunWorkspace('seat_empty', { ok: true })
    expect(prepared.cleanup).toBe(true)
    expect(prepared.workspace?.cleanup).toBe('cleaned')
    expect(prepared.end?.sha).toBe(workspace.baseSha)

    const cleaned = await cleanupRunWorkspace('seat_empty')
    expect(cleaned.ok, cleaned.error).toBe(true)
    expect(existsSync(workspace.path)).toBe(false)
    expect(branches(repo)).not.toContain('agent/run-seat_empty')
  })

  it('keeps a failed run with changes isolated in its worktree (never pollutes main)', async () => {
    const { repo, baseSha } = setupRepo()
    ;(globalThis as { tjs?: unknown }).tjs = processAdapter()
    const created = await createRunWorkspace('seat_fail', repo, '')
    if (!created.ok) throw new Error(created.error)
    const workspace = created.workspace
    writeFileSync(path.join(workspace.path, 'partial.txt'), 'partial work\n')

    const prepared = await prepareRunWorkspace('seat_fail', { ok: false })
    expect(prepared.cleanup).toBe(false)
    expect(prepared.workspace).toMatchObject({ cleanup: 'kept', autoCommitted: false })
    expect(prepared.end?.dirty).toBe(true)
    expect(existsSync(path.join(workspace.path, 'partial.txt'))).toBe(true)
    expect(existsSync(path.join(repo, 'partial.txt'))).toBe(false)
    expect(readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('hello\n')

    // cleanup without resetting refuses to delete the unmerged changes
    const refused = await cleanupRunWorkspace('seat_fail')
    expect(refused.ok).toBe(false)
    expect(existsSync(path.join(workspace.path, 'partial.txt'))).toBe(true)

    // explicit rollback resets to the pre-run commit and removes the worktree
    const rolled = await rollbackRunWorkspace(
      { mainCwd: repo, path: workspace.path, branch: workspace.branch, baseSha },
      '',
    )
    expect(rolled.ok, rolled.error).toBe(true)
    expect(existsSync(workspace.path)).toBe(false)
    expect(branches(repo)).not.toContain('agent/run-seat_fail')
  })

  it('records main dirty state but still isolates the run from it', async () => {
    const { repo } = setupRepo()
    ;(globalThis as { tjs?: unknown }).tjs = processAdapter()
    writeFileSync(path.join(repo, 'README.md'), 'main is dirty\n')
    const created = await createRunWorkspace('seat_dirty', repo, '')
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.workspace.mainDirtyBefore).toBe(true)
    expect(readFileSync(path.join(created.workspace.path, 'README.md'), 'utf8')).toBe('hello\n')
    await prepareRunWorkspace('seat_dirty', { ok: false })
    expect(readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('main is dirty\n')
  })

  it('falls back to a shared workspace for a non-git folder', async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'todo-runws-plain-')))
    roots.push(root)
    ;(globalThis as { tjs?: unknown }).tjs = processAdapter()
    const created = await createRunWorkspace('seat_plain', root, '')
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.workspace).toMatchObject({
      mode: 'shared',
      path: root,
      mainCwd: root,
      cleanup: 'shared',
    })
    const prepared = await prepareRunWorkspace('seat_plain', { ok: true })
    expect(prepared).toMatchObject({ cleanup: false, workspace: { cleanup: 'shared' } })
  })
})
