/**
 * Stage 19 — 用 Git 私有库做跨设备同步（绕开 iCloud）。
 *
 * 思路：仓库工作副本里只有一个 `todo.json`。每轮同步：
 *   1. fetch + reset --hard 到远端分支（保证工作副本=远端，绝不产生文本冲突）
 *   2. 读远端 todo.json，与本地库做 `mergeLibraries`（按 id/updatedAt 取新）
 *   3. 把合并结果写回仓库 todo.json、写 SQLite，并推给页面
 *   4. commit + push；push 被并发设备抢先时，重试一次（重新拉取后再合并）
 *
 * 所有外部能力（git、文件、库读写）都通过参数注入，便于单测。
 */
import { mergeLibraries, normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'

export interface GitResult {
  exit_status: number
  stdout: string
  stderr: string
}

export interface GitSyncOptions {
  dir: string
  remote?: string
  branch?: string
  deviceId: string
  git: (args: string[]) => Promise<GitResult>
  readTodo: () => Promise<Library | null>
  writeTodo: (library: Library) => Promise<void>
  /** 生成随 todo.json 一起提交的展示文件（Stage 20 项目包） */
  writeExtra?: (library: Library) => Promise<void>
  /** 除 todo.json 外需要 add 的路径 */
  extraPaths?: string[]
  readLocal: () => Library | null
  applyMerged: (library: Library) => Promise<void>
  now?: () => string
}

export interface GitSyncStats {
  tasks: number
  projects: number
}

export interface GitSyncState {
  enabled: boolean
  dir: string
  remote: string
  branch: string
  deviceId: string
  running: boolean
  lastSyncAt: string | null
  lastError: string
  lastStats: GitSyncStats | null
}

export interface SyncOutcome {
  ok: boolean
  skipped?: boolean
  stats?: GitSyncStats
  error?: string
  at: string
}

function statsOf(library: Library): GitSyncStats {
  return { tasks: library.tasks.length, projects: library.projects.length }
}

export class GitSync {
  private readonly remote: string
  private readonly branch: string
  private readonly now: () => string
  private running = false
  private lastSyncAt: string | null = null
  private lastError = ''
  private lastStats: GitSyncStats | null = null

  constructor(private readonly options: GitSyncOptions) {
    this.remote = options.remote ?? 'origin'
    this.branch = options.branch ?? 'main'
    this.now = options.now ?? (() => new Date().toISOString())
  }

  status(): GitSyncState {
    return {
      enabled: true,
      dir: this.options.dir,
      remote: this.remote,
      branch: this.branch,
      deviceId: this.options.deviceId,
      running: this.running,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError,
      lastStats: this.lastStats,
    }
  }

  async syncNow(): Promise<SyncOutcome> {
    if (this.running) return { ok: false, skipped: true, error: 'sync already running', at: this.now() }
    this.running = true
    const at = this.now()
    try {
      const merged = await this.pullMerge()
      await this.commit(merged)
      const pushed = await this.options.git(['push', this.remote, `HEAD:${this.branch}`])
      if (pushed.exit_status !== 0) {
        // 另一台设备抢先 push：重新拉取并再合并一次后重试。
        const again = await this.pullMerge()
        await this.commit(again, 'sync(retry)')
        const retry = await this.options.git(['push', this.remote, `HEAD:${this.branch}`])
        if (retry.exit_status !== 0) {
          throw new Error(retry.stderr.trim() || 'git push failed')
        }
      }
      this.lastSyncAt = at
      this.lastError = ''
      this.lastStats = statsOf(merged)
      return { ok: true, stats: this.lastStats, at }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      return { ok: false, error: this.lastError, at }
    } finally {
      this.running = false
    }
  }

  /** fetch + reset + 读远端 + 内存合并 + 写回工作副本与本地库。 */
  private async pullMerge(): Promise<Library> {
    const fetch = await this.options.git(['fetch', this.remote, this.branch])
    if (fetch.exit_status !== 0) throw new Error(fetch.stderr.trim() || 'git fetch failed')
    const reset = await this.options.git(['reset', '--hard', `${this.remote}/${this.branch}`])
    if (reset.exit_status !== 0) throw new Error(reset.stderr.trim() || 'git reset failed')

    const remote = (await this.options.readTodo()) ?? normalizeLibrary(null)
    const local = this.options.readLocal() ?? remote
    const merged = mergeLibraries(local, remote)
    await this.options.writeTodo(merged)
    await this.options.writeExtra?.(merged)
    await this.options.applyMerged(merged)
    return merged
  }

  private async commit(library: Library, reason = 'sync'): Promise<void> {
    const add = await this.options.git(['add', '--', 'todo.json', ...(this.options.extraPaths ?? [])])
    if (add.exit_status !== 0) throw new Error(add.stderr.trim() || 'git add failed')
    const message = `sync(${this.options.deviceId}): ${reason} ${statsOf(library).tasks} tasks`
    const commit = await this.options.git(['commit', '-m', message])
    // 没有改动时 git commit 返回 1，属正常情况。
    if (commit.exit_status !== 0 && !/nothing to commit|no changes added/i.test(commit.stdout + commit.stderr)) {
      throw new Error(commit.stderr.trim() || commit.stdout.trim() || 'git commit failed')
    }
  }
}
