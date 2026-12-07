/**
 * 本地模型资源管控。
 *
 * 本地推理（Ollama / oMLX）最怕并发把内存打满，所以这里做三件事：
 * 1. 用信号量限制同时运行的模型调用数；
 * 2. 记录已加载模型，内存告警时卸载最久未用的那个；
 * 3. 对同一级别的告警做 30 秒去重，避免刷屏。
 */
/** 一次内存采样。 */
export interface MemoryReading {
  rssBytes: number
  systemTotalBytes: number
  systemFreeBytes: number
  at: string
}

/** 资源限制。 */
export interface ResourceLimits {
  memoryLimitBytes: number
  concurrency: number
  warningRatio: number
  criticalRatio: number
}

/** 内存级别。 */
export type MemoryLevel = 'ok' | 'warning' | 'critical'

/** 对外暴露的资源状态。 */
export interface ResourceStatus {
  level: MemoryLevel
  reading: MemoryReading
  usedRatio: number
  concurrency: number
  active: number
  queued: number
  loaded: { model: string; lastUsedAt: string }[]
  alerts: { at: string; level: MemoryLevel; message: string }[]
}

/** 构造资源管理器的可注入项。 */
export interface ResourceManagerOptions {
  limits: ResourceLimits
  readMemory?: () => MemoryReading
  unloadModel?: (model: string) => Promise<void>
  now?: () => string
}

interface ProcessLike {
  memoryUsage?: () => { rss: number }
  totalmem?: () => number
  freemem?: () => number
}

const ALERT_DEDUPE_MS = 30_000

/** 默认内存采样：Node 能拿到 rss；拿不到系统内存时按 0 处理。 */
function readProcessMemory(now: () => string): MemoryReading {
  const proc = (globalThis as { process?: ProcessLike }).process
  let rssBytes = 0
  let systemTotalBytes = 0
  let systemFreeBytes = 0
  try {
    rssBytes = proc?.memoryUsage?.().rss ?? 0
    systemTotalBytes = proc?.totalmem?.() ?? 0
    systemFreeBytes = proc?.freemem?.() ?? 0
  } catch {
    // 运行时没有内存接口时保持 0
  }
  return { rssBytes, systemTotalBytes, systemFreeBytes, at: now() }
}

export class ResourceManager {
  private readonly limits: ResourceLimits
  private readonly readMemory: () => MemoryReading
  private readonly unloadModel?: (model: string) => Promise<void>
  private readonly now: () => string

  private active = 0
  private readonly waiters: (() => void)[] = []
  private readonly loaded = new Map<string, { model: string; lastUsedAt: string }>()
  private readonly alerts: { at: string; level: MemoryLevel; message: string }[] = []
  private readonly lastAlertAt = new Map<MemoryLevel, number>()

  constructor(options: ResourceManagerOptions) {
    this.limits = options.limits
    this.now = options.now ?? (() => new Date().toISOString())
    this.readMemory = options.readMemory ?? (() => readProcessMemory(this.now))
    this.unloadModel = options.unloadModel
  }

  /** 获取一个并发槽位，返回幂等的释放函数。 */
  acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const grant = (): void => {
        this.active += 1
        let released = false
        resolve(() => {
          if (released) return
          released = true
          this.active = Math.max(0, this.active - 1)
          const next = this.waiters.shift()
          if (next) next()
        })
      }

      const limit = Math.max(1, Math.floor(this.limits.concurrency))
      if (this.active < limit) grant()
      else this.waiters.push(grant)
    })
  }

  /** 在并发槽位内执行一次模型调用，并在前后检查内存。 */
  async run<T>(model: string, fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire()
    this.markLoaded(model)
    try {
      await this.inspect(model)
      const result = await fn()
      await this.inspect(model)
      return result
    } finally {
      release()
    }
  }

  /** 记录模型已加载，并刷新最近使用时间。 */
  markLoaded(model: string): void {
    this.loaded.set(model, { model, lastUsedAt: this.now() })
  }

  /** 记录模型已卸载。 */
  markUnloaded(model: string): void {
    this.loaded.delete(model)
  }

  /** 采样内存并按阈值判定级别。 */
  checkMemory(): { level: MemoryLevel; reading: MemoryReading; usedRatio: number } {
    const reading = this.readMemory()
    const limit = this.limits.memoryLimitBytes
    const usedRatio = limit > 0 ? reading.rssBytes / limit : 0
    const level: MemoryLevel =
      usedRatio >= this.limits.criticalRatio
        ? 'critical'
        : usedRatio >= this.limits.warningRatio
          ? 'warning'
          : 'ok'
    return { level, reading, usedRatio }
  }

  /** 当前资源状态快照。 */
  status(): ResourceStatus {
    const checked = this.checkMemory()
    return {
      level: checked.level,
      reading: checked.reading,
      usedRatio: checked.usedRatio,
      concurrency: this.limits.concurrency,
      active: this.active,
      queued: this.waiters.length,
      loaded: Array.from(this.loaded.values()).map((item) => ({ ...item })),
      alerts: this.alerts.map((item) => ({ ...item })),
    }
  }

  /** 卸载所有已记录模型。 */
  async unloadAll(): Promise<void> {
    const models = Array.from(this.loaded.keys())
    for (const model of models) {
      this.markUnloaded(model)
      try {
        await this.unloadModel?.(model)
      } catch {
        // 卸载失败不阻断后续清理
      }
    }
  }

  /** 检查内存；非 ok 时记录告警，critical 时卸载最久未用的非当前模型。 */
  private async inspect(currentModel?: string): Promise<void> {
    const checked = this.checkMemory()
    if (checked.level === 'ok') return

    const percent = (checked.usedRatio * 100).toFixed(1)
    const message =
      checked.level === 'critical'
        ? `内存占用 ${percent}%，超过严重阈值`
        : `内存占用 ${percent}%，超过警告阈值`
    this.pushAlert(checked.level, message)

    if (checked.level !== 'critical' || !this.unloadModel) return
    const victim = this.oldestLoaded(currentModel)
    if (!victim) return
    this.markUnloaded(victim)
    try {
      await this.unloadModel(victim)
    } catch {
      // 卸载失败时保持当前状态，让下一次检查继续尝试
    }
  }

  /** 找最久未加载且不是当前正在使用的模型。 */
  private oldestLoaded(currentModel?: string): string | null {
    let victim: { model: string; lastUsedAt: string } | null = null
    for (const item of this.loaded.values()) {
      if (item.model === currentModel) continue
      if (!victim || item.lastUsedAt < victim.lastUsedAt) victim = item
    }
    return victim?.model ?? null
  }

  /** 同级别告警 30 秒内只记录一次。 */
  private pushAlert(level: MemoryLevel, message: string): void {
    const at = this.now()
    const atMs = Date.parse(at)
    const last = this.lastAlertAt.get(level)
    if (last !== undefined && Number.isFinite(atMs) && atMs - last < ALERT_DEDUPE_MS) return
    this.lastAlertAt.set(level, atMs)
    this.alerts.push({ at, level, message })
  }
}

/** 让 Ollama 立即卸载指定模型；失败返回 false，不抛错。 */
export async function unloadOllamaModel(
  baseURL: string,
  model: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const root = baseURL.replace(/\/+$/, '').replace(/\/v1$/, '')
  try {
    const response = await fetchImpl(`${root}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(10_000),
    })
    return response.ok
  } catch {
    return false
  }
}
