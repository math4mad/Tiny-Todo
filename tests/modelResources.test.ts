import { describe, expect, it } from 'vitest'
import {
  ResourceManager,
  unloadOllamaModel,
  type MemoryReading,
  type ResourceLimits,
} from '../backend/modelResources'

function limits(overrides: Partial<ResourceLimits> = {}): ResourceLimits {
  return {
    memoryLimitBytes: 1000,
    concurrency: 2,
    warningRatio: 0.75,
    criticalRatio: 0.9,
    ...overrides,
  }
}

function reading(rssBytes: number): MemoryReading {
  return {
    rssBytes,
    systemTotalBytes: 8000,
    systemFreeBytes: 4000,
    at: '2026-01-01T00:00:00.000Z',
  }
}

/** 让出一轮宏任务，等待 Promise 链推进。 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('ResourceManager 并发控制', () => {
  it('active 峰值不超过 concurrency，多余请求排队', async () => {
    const manager = new ResourceManager({
      limits: limits({ concurrency: 2 }),
      readMemory: () => reading(0),
    })

    let running = 0
    let peak = 0
    const gates: (() => void)[] = []
    const tasks = Array.from({ length: 5 }, () =>
      manager.run('model', async () => {
        running += 1
        peak = Math.max(peak, running)
        await new Promise<void>((resolve) => gates.push(resolve))
        running -= 1
      }),
    )

    await flush()
    expect(manager.status().active).toBe(2)
    expect(manager.status().queued).toBe(3)
    expect(peak).toBe(2)

    gates.shift()?.()
    await flush()
    expect(manager.status().active).toBe(2)
    expect(manager.status().queued).toBe(2)

    while (gates.length > 0) {
      gates.shift()?.()
      await flush()
    }
    await Promise.all(tasks)

    expect(peak).toBe(2)
    expect(manager.status().active).toBe(0)
    expect(manager.status().queued).toBe(0)
  })

  it('acquire 的释放函数是幂等的', async () => {
    const manager = new ResourceManager({
      limits: limits({ concurrency: 1 }),
      readMemory: () => reading(0),
    })

    const release = await manager.acquire()
    expect(manager.status().active).toBe(1)

    release()
    release()
    expect(manager.status().active).toBe(0)
    expect(manager.status().queued).toBe(0)
  })
})

describe('ResourceManager 内存判定与告警', () => {
  it('按 warningRatio / criticalRatio 判定级别', () => {
    let rss = 700
    const manager = new ResourceManager({ limits: limits(), readMemory: () => reading(rss) })

    expect(manager.checkMemory().level).toBe('ok')
    rss = 750
    expect(manager.checkMemory().level).toBe('warning')
    rss = 899
    expect(manager.checkMemory().level).toBe('warning')
    rss = 900
    expect(manager.checkMemory().level).toBe('critical')
  })

  it('warning 告警同级别 30 秒内去重', async () => {
    let clock = Date.parse('2026-01-01T00:00:00.000Z')
    const now = (): string => new Date(clock).toISOString()
    const manager = new ResourceManager({
      limits: limits(),
      readMemory: () => reading(800),
      now,
    })

    await manager.run('model', async () => {})
    await manager.run('model', async () => {})
    expect(manager.status().alerts.filter((alert) => alert.level === 'warning')).toHaveLength(1)

    clock += 31_000
    await manager.run('model', async () => {})
    expect(manager.status().alerts.filter((alert) => alert.level === 'warning')).toHaveLength(2)
  })

  it('critical 时卸载最久未用的非当前模型', async () => {
    let clock = Date.parse('2026-01-01T00:00:00.000Z')
    const now = (): string => new Date(clock).toISOString()
    const unloaded: string[] = []
    let samples = 0
    const manager = new ResourceManager({
      limits: limits(),
      // 只在第一次检查时报告 critical，避免执行后检查继续卸载
      readMemory: () => {
        samples += 1
        return reading(samples === 1 ? 950 : 0)
      },
      now,
      unloadModel: async (model) => {
        unloaded.push(model)
      },
    })

    manager.markLoaded('oldest')
    clock += 1000
    manager.markLoaded('middle')
    clock += 1000

    await manager.run('current', async () => {})

    expect(unloaded).toEqual(['oldest'])
    expect(
      manager
        .status()
        .loaded.map((item) => item.model)
        .sort(),
    ).toEqual(['current', 'middle'])
  })

  it('status 返回完整字段', () => {
    const manager = new ResourceManager({
      limits: limits({ concurrency: 3 }),
      readMemory: () => reading(100),
    })
    manager.markLoaded('local-model')

    const status = manager.status()
    expect(status.level).toBe('ok')
    expect(status.reading.rssBytes).toBe(100)
    expect(status.usedRatio).toBeCloseTo(0.1)
    expect(status.concurrency).toBe(3)
    expect(status.active).toBe(0)
    expect(status.queued).toBe(0)
    expect(status.loaded).toEqual([{ model: 'local-model', lastUsedAt: expect.any(String) }])
    expect(status.alerts).toEqual([])
  })

  it('unloadAll 卸载所有已记录模型', async () => {
    const unloaded: string[] = []
    const manager = new ResourceManager({
      limits: limits(),
      readMemory: () => reading(0),
      unloadModel: async (model) => {
        unloaded.push(model)
      },
    })
    manager.markLoaded('a')
    manager.markLoaded('b')

    await manager.unloadAll()
    expect(unloaded.sort()).toEqual(['a', 'b'])
    expect(manager.status().loaded).toHaveLength(0)
  })
})

describe('unloadOllamaModel', () => {
  it('去掉末尾 /v1 后 POST keep_alive: 0', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} })
      return { ok: true } as Response
    }) as unknown as typeof fetch

    const ok = await unloadOllamaModel('http://127.0.0.1:11434/v1', 'local-model', fetchImpl)
    expect(ok).toBe(true)
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/generate')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      model: 'local-model',
      keep_alive: 0,
    })
  })

  it('失败时返回 false 而不抛错', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch

    await expect(
      unloadOllamaModel('http://127.0.0.1:11434/v1', 'local-model', fetchImpl),
    ).resolves.toBe(false)
  })
})
