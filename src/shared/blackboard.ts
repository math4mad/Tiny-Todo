/**
 * 多 Agent 黑板的前后端共享类型与默认配置。
 *
 * 这里只放纯数据结构和常量，不依赖任何运行时；后端引擎、模型网关和前端
 * 面板都从同一份定义取类型，避免字段漂移。
 */

/** 模型提供方 ID。 */
export type BlackboardProviderId = 'openrouter' | 'ollama' | 'omlx'

/** 模型调用的通用参数。 */
export interface BlackboardModelParams {
  temperature?: number
  topP?: number
  maxTokens?: number
  stop?: string[]
}

/** 黑板的运行时配置。 */
export interface BlackboardConfig {
  /** 进程内存上限，默认 2GiB。 */
  memoryLimitBytes: number
  /** 允许同时运行的 Agent 数量。 */
  concurrency: number
  /** 并发写同一 key 时的冲突策略。 */
  conflictPolicy: 'reject' | 'last-write-wins' | 'merge'
  /** 环形事件日志容量。 */
  eventLogCapacity: number
  /** 内存使用率警告阈值。 */
  warningRatio: number
  /** 内存使用率严重阈值。 */
  criticalRatio: number
}

/** 默认配置：免费本地优先，冲突默认拒绝。 */
export const DEFAULT_BLACKBOARD_CONFIG: BlackboardConfig = {
  memoryLimitBytes: 6 * 1024 ** 3,
  concurrency: 4,
  conflictPolicy: 'reject',
  eventLogCapacity: 500,
  warningRatio: 0.75,
  criticalRatio: 0.9,
}

/** 黑板上一条共享数据。 */
export interface BlackboardEntry {
  key: string
  value: unknown
  version: number
  writer: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

/** 任务状态。 */
export type BlackboardTaskStatus = 'open' | 'claimed' | 'running' | 'done' | 'failed' | 'canceled'

/** 黑板任务。 */
export interface BlackboardTask {
  id: string
  title: string
  payload: unknown
  status: BlackboardTaskStatus
  assignee: string | null
  progress: number
  priority: number
  result: unknown | null
  error: string
  createdAt: string
  updatedAt: string
  claimedAt: string | null
  finishedAt: string | null
  version: number
}

/** 发布任务时允许传入的字段。 */
export interface BlackboardTaskInput {
  title: string
  payload?: unknown
  priority?: number
}

/** 黑板事件类型。 */
export type BlackboardEventType =
  | 'entry.write'
  | 'entry.conflict'
  | 'task.published'
  | 'task.claimed'
  | 'task.progress'
  | 'task.completed'
  | 'task.failed'
  | 'task.canceled'
  | 'lifecycle'
  | 'resource'

/** 黑板事件。 */
export interface BlackboardEvent {
  id: string
  seq: number
  type: BlackboardEventType
  actor: string
  at: string
  data: unknown
}

/** 黑板某一时刻的完整快照，增量通过 cursor 表达。 */
export interface BlackboardSnapshot {
  id: string
  opened: boolean
  cursor: number
  entries: BlackboardEntry[]
  tasks: BlackboardTask[]
  events: BlackboardEvent[]
  config: BlackboardConfig
  stats: BlackboardStats
}

/** 黑板统计信息。 */
export interface BlackboardStats {
  entries: number
  tasks: {
    open: number
    claimed: number
    running: number
    done: number
    failed: number
    canceled: number
  }
  progress: number
}

/** 写入共享数据时的可选参数。 */
export interface BlackboardWriteOptions {
  expectedVersion?: number
  tags?: string[]
}

/** 写入结果。冲突时带回当前值。 */
export interface BlackboardWriteResult {
  ok: boolean
  entry?: BlackboardEntry
  conflict?: BlackboardEntry
  error?: string
}

/** 任务操作结果。 */
export interface BlackboardClaimResult {
  ok: boolean
  task?: BlackboardTask
  error?: string
}
