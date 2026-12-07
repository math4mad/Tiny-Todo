/**
 * 多 Agent 黑板引擎（纯内存）。
 *
 * 引擎只负责协调：共享数据、任务发布/认领/进度/完成，以及环形事件日志。
 * 不 import `tjs`，因此可以直接在 Node / Vitest 中运行；持久化、模型调用和
 * 资源管控分别由 blackboardEvents、modelGateway、modelResources 负责。
 */
import type {
  BlackboardConfig,
  BlackboardEntry,
  BlackboardEvent,
  BlackboardEventType,
  BlackboardSnapshot,
  BlackboardStats,
  BlackboardTask,
  BlackboardTaskInput,
  BlackboardTaskStatus,
  BlackboardWriteOptions,
  BlackboardWriteResult,
  BlackboardClaimResult,
} from '../src/shared/blackboard'
import { DEFAULT_BLACKBOARD_CONFIG } from '../src/shared/blackboard'

/** 构造黑板时的可注入项，测试可替换时钟和 ID。 */
export interface BlackboardOptions {
  id?: string
  config?: Partial<BlackboardConfig>
  now?: () => string
  idFor?: () => string
  onEvent?: (event: BlackboardEvent) => void
}

/** 任务列表过滤条件。 */
export interface BlackboardTaskFilter {
  status?: BlackboardTaskStatus
  assignee?: string
}

/** 任务进度更新时允许顺带修改的字段。 */
export interface BlackboardTaskPatch {
  title?: string
  payload?: unknown
  priority?: number
}

/** 结果汇总。 */
export interface BlackboardAggregate {
  total: number
  done: number
  failed: number
  running: number
  open: number
  claimed: number
  canceled: number
  progress: number
  results: { id: string; title: string; result: unknown }[]
}

/** 默认 ID：优先使用运行时自带的 randomUUID，否则退化为时间戳 + 随机数。 */
function defaultId(): string {
  const cryptoLike = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (cryptoLike?.randomUUID) return cryptoLike.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** 判断是否为普通对象，用于 merge 冲突策略。 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 将进度限制在 0..100。 */
function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0
  return Math.max(0, Math.min(100, progress))
}

/** 已进入终态的任务不允许再被认领或推进。 */
function isTerminal(status: BlackboardTaskStatus): boolean {
  return status === 'done' || status === 'failed' || status === 'canceled'
}

export class Blackboard {
  readonly id: string

  private readonly config: BlackboardConfig
  private readonly now: () => string
  private readonly idFor: () => string
  private readonly onEvent?: (event: BlackboardEvent) => void

  private readonly entries = new Map<string, BlackboardEntry>()
  private readonly tasks = new Map<string, BlackboardTask>()
  private readonly subscribers = new Set<(event: BlackboardEvent) => void>()

  private eventLog: BlackboardEvent[] = []
  private seq = 0
  private isOpen = false

  constructor(options: BlackboardOptions = {}) {
    this.id = options.id ?? defaultId()
    this.config = { ...DEFAULT_BLACKBOARD_CONFIG, ...options.config }
    this.now = options.now ?? (() => new Date().toISOString())
    this.idFor = options.idFor ?? defaultId
    this.onEvent = options.onEvent
  }

  /** 黑板是否已打开。 */
  get opened(): boolean {
    return this.isOpen
  }

  /* ── 生命周期 ─────────────────────────────────────────────────────────── */

  open(): void {
    if (this.isOpen) return
    this.isOpen = true
    this.emit('lifecycle', 'system', { action: 'open', boardId: this.id })
  }

  close(): void {
    if (!this.isOpen) return
    this.isOpen = false
    this.emit('lifecycle', 'system', { action: 'close', boardId: this.id })
  }

  reset(): void {
    this.entries.clear()
    this.tasks.clear()
    this.emit('lifecycle', 'system', { action: 'reset', boardId: this.id })
  }

  /* ── 共享状态 ─────────────────────────────────────────────────────────── */

  /** 读取一条共享数据；黑板关闭或不存在时返回 null。 */
  read(key: string): BlackboardEntry | null {
    if (!this.isOpen) return null
    return this.entries.get(key) ?? null
  }

  /** 按前缀列出共享数据。 */
  listEntries(prefix = ''): BlackboardEntry[] {
    if (!this.isOpen) return []
    const result: BlackboardEntry[] = []
    for (const entry of this.entries.values()) {
      if (entry.key.startsWith(prefix)) result.push(entry)
    }
    return result
  }

  /**
   * 写入共享数据。
   *
   * 冲突策略：
   * - reject：expectedVersion 不匹配时返回当前值；
   * - last-write-wins：直接覆盖；
   * - merge：双方都是普通对象时浅合并。
   */
  write(key: string, value: unknown, actor: string, opts: BlackboardWriteOptions = {}): BlackboardWriteResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }

    const current = this.entries.get(key)

    if (this.config.conflictPolicy === 'reject' && opts.expectedVersion !== undefined) {
      const currentVersion = current?.version ?? 0
      if (opts.expectedVersion !== currentVersion) {
        this.emit('entry.conflict', actor, {
          key,
          expectedVersion: opts.expectedVersion,
          currentVersion,
        })
        return {
          ok: false,
          conflict: current,
          error: `版本冲突：期望 ${opts.expectedVersion}，当前 ${currentVersion}`,
        }
      }
    }

    let nextValue = value
    if (
      this.config.conflictPolicy === 'merge' &&
      current &&
      isPlainObject(current.value) &&
      isPlainObject(value)
    ) {
      nextValue = { ...current.value, ...value }
    }

    const stamp = this.now()
    const entry: BlackboardEntry = {
      key,
      value: nextValue,
      version: (current?.version ?? 0) + 1,
      writer: actor,
      tags: opts.tags ?? current?.tags ?? [],
      createdAt: current?.createdAt ?? stamp,
      updatedAt: stamp,
    }
    this.entries.set(key, entry)
    this.emit('entry.write', actor, { key, version: entry.version, entry })
    return { ok: true, entry }
  }

  /** 删除一条共享数据；不存在或黑板关闭时返回 false。 */
  deleteEntry(key: string, actor: string): boolean {
    if (!this.isOpen) return false
    const current = this.entries.get(key)
    if (!current) return false
    this.entries.delete(key)
    this.emit('entry.write', actor, { key, deleted: true, previousVersion: current.version })
    return true
  }

  /* ── 任务 ─────────────────────────────────────────────────────────────── */

  /** 发布任务；黑板关闭时返回 null。 */
  publishTask(input: BlackboardTaskInput, actor: string): BlackboardTask | null {
    if (!this.isOpen) return null
    const stamp = this.now()
    const task: BlackboardTask = {
      id: this.idFor(),
      title: input.title,
      payload: input.payload ?? null,
      status: 'open',
      assignee: null,
      progress: 0,
      priority: input.priority ?? 0,
      result: null,
      error: '',
      createdAt: stamp,
      updatedAt: stamp,
      claimedAt: null,
      finishedAt: null,
      version: 1,
    }
    this.tasks.set(task.id, task)
    this.emit('task.published', actor, { task })
    return task
  }

  /** 认领任务。只有 open 状态可认领，认领是原子的。 */
  claimTask(id: string, agent: string): BlackboardClaimResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }
    const task = this.tasks.get(id)
    if (!task) return { ok: false, error: '任务不存在' }
    if (task.status !== 'open') return { ok: false, error: `任务不可认领：${task.status}` }

    const stamp = this.now()
    task.status = 'claimed'
    task.assignee = agent
    task.claimedAt = stamp
    task.updatedAt = stamp
    task.version += 1
    this.emit('task.claimed', agent, { task })
    return { ok: true, task }
  }

  /** 更新进度（自动 clamp 到 0..100），任务转入 running。 */
  updateProgress(
    id: string,
    progress: number,
    actor: string,
    patch: BlackboardTaskPatch = {},
  ): BlackboardClaimResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }
    const task = this.tasks.get(id)
    if (!task) return { ok: false, error: '任务不存在' }
    if (isTerminal(task.status)) return { ok: false, error: `任务已结束：${task.status}` }

    const value = clampProgress(progress)
    task.progress = value
    task.status = 'running'
    if (patch.title !== undefined) task.title = patch.title
    if (patch.payload !== undefined) task.payload = patch.payload
    if (patch.priority !== undefined) task.priority = patch.priority
    task.updatedAt = this.now()
    task.version += 1
    this.emit('task.progress', actor, { id, progress: value, status: task.status })
    return { ok: true, task }
  }

  /** 标记任务完成。 */
  completeTask(id: string, result: unknown, actor: string): BlackboardClaimResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }
    const task = this.tasks.get(id)
    if (!task) return { ok: false, error: '任务不存在' }
    if (isTerminal(task.status)) return { ok: false, error: `任务已结束：${task.status}` }

    const stamp = this.now()
    task.status = 'done'
    task.progress = 100
    task.result = result
    task.error = ''
    task.finishedAt = stamp
    task.updatedAt = stamp
    task.version += 1
    this.emit('task.completed', actor, { task })
    return { ok: true, task }
  }

  /** 标记任务失败。 */
  failTask(id: string, error: string, actor: string): BlackboardClaimResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }
    const task = this.tasks.get(id)
    if (!task) return { ok: false, error: '任务不存在' }
    if (isTerminal(task.status)) return { ok: false, error: `任务已结束：${task.status}` }

    const stamp = this.now()
    task.status = 'failed'
    task.error = error
    task.finishedAt = stamp
    task.updatedAt = stamp
    task.version += 1
    this.emit('task.failed', actor, { task })
    return { ok: true, task }
  }

  /** 取消任务。 */
  cancelTask(id: string, actor: string): BlackboardClaimResult {
    if (!this.isOpen) return { ok: false, error: '黑板已关闭' }
    const task = this.tasks.get(id)
    if (!task) return { ok: false, error: '任务不存在' }
    if (isTerminal(task.status)) return { ok: false, error: `任务已结束：${task.status}` }

    const stamp = this.now()
    task.status = 'canceled'
    task.finishedAt = stamp
    task.updatedAt = stamp
    task.version += 1
    this.emit('task.canceled', actor, { task })
    return { ok: true, task }
  }

  /** 列出任务，可按状态或执行者过滤。 */
  listTasks(filter: BlackboardTaskFilter = {}): BlackboardTask[] {
    const result: BlackboardTask[] = []
    for (const task of this.tasks.values()) {
      if (filter.status && task.status !== filter.status) continue
      if (filter.assignee && task.assignee !== filter.assignee) continue
      result.push(task)
    }
    return result
  }

  /* ── 汇总与订阅 ───────────────────────────────────────────────────────── */

  /** 汇总任务结果；不传 taskIds 时统计全部任务。 */
  aggregate(taskIds?: string[]): BlackboardAggregate {
    const ids = taskIds ? new Set(taskIds) : null
    const selected: BlackboardTask[] = []
    for (const task of this.tasks.values()) {
      if (ids && !ids.has(task.id)) continue
      selected.push(task)
    }

    let done = 0
    let failed = 0
    let running = 0
    let open = 0
    let claimed = 0
    let canceled = 0
    let progressSum = 0
    const results: BlackboardAggregate['results'] = []

    for (const task of selected) {
      progressSum += task.progress
      if (task.status === 'done') {
        done += 1
        results.push({ id: task.id, title: task.title, result: task.result })
      } else if (task.status === 'failed') {
        failed += 1
      } else if (task.status === 'running') {
        running += 1
      } else if (task.status === 'open') {
        open += 1
      } else if (task.status === 'claimed') {
        claimed += 1
      } else if (task.status === 'canceled') {
        canceled += 1
      }
    }

    const progress = selected.length
      ? Math.round((progressSum / selected.length) * 10) / 10
      : 0

    return {
      total: selected.length,
      done,
      failed,
      running,
      open,
      claimed,
      canceled,
      progress,
      results,
    }
  }

  /** 订阅事件，返回取消订阅函数。 */
  subscribe(fn: (event: BlackboardEvent) => void): () => void {
    this.subscribers.add(fn)
    return () => {
      this.subscribers.delete(fn)
    }
  }

  /** 返回 cursor 之后的事件以及当前快照。 */
  snapshot(cursor = 0): BlackboardSnapshot {
    return {
      id: this.id,
      opened: this.isOpen,
      cursor: this.seq,
      entries: Array.from(this.entries.values()),
      tasks: Array.from(this.tasks.values()),
      events: this.eventLog.filter((event) => event.seq > cursor),
      config: { ...this.config },
      stats: this.stats(),
    }
  }

  /* ── 内部 ─────────────────────────────────────────────────────────────── */

  private stats(): BlackboardStats {
    const tasks: BlackboardStats['tasks'] = {
      open: 0,
      claimed: 0,
      running: 0,
      done: 0,
      failed: 0,
      canceled: 0,
    }
    let progressSum = 0
    for (const task of this.tasks.values()) {
      tasks[task.status] += 1
      progressSum += task.progress
    }
    const progress = this.tasks.size
      ? Math.round((progressSum / this.tasks.size) * 10) / 10
      : 0
    return { entries: this.entries.size, tasks, progress }
  }

  private emit(type: BlackboardEventType, actor: string, data: unknown): void {
    const event: BlackboardEvent = {
      id: this.idFor(),
      seq: this.seq + 1,
      type,
      actor,
      at: this.now(),
      data,
    }
    this.seq = event.seq

    this.eventLog.push(event)
    const capacity = Math.max(1, this.config.eventLogCapacity)
    if (this.eventLog.length > capacity) {
      this.eventLog.splice(0, this.eventLog.length - capacity)
    }

    this.onEvent?.(event)
    for (const fn of this.subscribers) {
      try {
        fn(event)
      } catch {
        // 单个订阅者出错不影响其他订阅者和黑板本身
      }
    }
  }
}
