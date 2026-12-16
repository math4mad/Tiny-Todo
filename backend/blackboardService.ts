/**
 * Stage 18 — the blackboard and the local-model resource manager, created lazily
 * once per process so the MCP tools and the panel share one instance.
 */
import { DEFAULT_BLACKBOARD_CONFIG } from '../src/shared/blackboard'
import { Blackboard } from './blackboard'
import { createBlackboardHandler } from './blackboardApi'
import { loadEnv } from './agents'
import { unloadOllamaModel, ResourceManager, type MemoryReading } from './modelResources'
import { resolveTarget, type GatewayEnv } from './modelGateway'


/** Stage 18 — 黑板与本地模型资源管控的进程级单例（MCP 与 UI 共用）。 */
type BlackboardHandler = (tool: string, args: Record<string, unknown>) => Promise<unknown>
let blackboardInstance: Blackboard | null = null
let resourcesInstance: ResourceManager | null = null
let blackboardCall: BlackboardHandler | null = null
let blackboardStarting: Promise<BlackboardHandler> | null = null
/** 惰性创建：MCP 和设置面板谁先访问都能拿到同一个实例。 */
export async function ensureBlackboard(app: TinyApp): Promise<BlackboardHandler> {
  if (blackboardCall) return blackboardCall
  if (blackboardStarting) return blackboardStarting
  blackboardStarting = (async () => {
    const paths = await app.paths()
    const { values } = await loadEnv(paths.data, paths.home, app)
    const envRecord = values as unknown as Record<string, string>
    const env = values as unknown as GatewayEnv
    const MB = 1024 * 1024
    const memoryLimitBytes =
      (Number(envRecord.BLACKBOARD_MEMORY_LIMIT_MB) || 6144) * MB
    const concurrency = Math.max(1, Number(envRecord.BLACKBOARD_CONCURRENCY) || 4)
    const config = { ...DEFAULT_BLACKBOARD_CONFIG, memoryLimitBytes, concurrency }

    // 真实内存采样：Ollama 的 /api/ps 给出已加载模型的 size_vram，是本地模型
    // 占用最贴近实际的指标；运行时若提供 process.rss 也一并使用。
    const memoryCache: MemoryReading = {
      rssBytes: 0,
      systemTotalBytes: 0,
      systemFreeBytes: 0,
      at: new Date().toISOString(),
    }
    const refreshMemory = async () => {
      let loadedBytes = 0
      try {
        const base = resolveTarget('ollama', env).baseURL.replace(/\/v1\/?$/, '')
        const response = await fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          const data = (await response.json()) as { models?: { size_vram?: number; size?: number }[] }
          for (const model of data.models ?? []) {
            loadedBytes += Number(model.size_vram ?? model.size ?? 0)
          }
        }
      } catch {
        // Ollama 未启动时忽略
      }
      const proc = (globalThis as { process?: { memoryUsage?: () => { rss: number }; totalmem?: () => number; freemem?: () => number } }).process
      let rssBytes = 0
      let systemTotalBytes = 0
      let systemFreeBytes = 0
      try {
        rssBytes = Number(proc?.memoryUsage?.().rss ?? 0)
        systemTotalBytes = Number(proc?.totalmem?.() ?? 0)
        systemFreeBytes = Number(proc?.freemem?.() ?? 0)
      } catch {
        // 运行时无内存接口
      }
      // 没有进程 RSS 时用已加载模型显存作为占用代理
      memoryCache.rssBytes = rssBytes || loadedBytes
      memoryCache.systemTotalBytes = systemTotalBytes
      memoryCache.systemFreeBytes = systemFreeBytes
      memoryCache.at = new Date().toISOString()
    }
    void refreshMemory()
    const memoryTimer = setInterval(() => void refreshMemory(), 5000)
    ;(memoryTimer as { unref?: () => void }).unref?.()
    const board = new Blackboard({ id: 'main', config })
    board.open()
    const resources = new ResourceManager({
      readMemory: () => memoryCache,
      limits: {
        memoryLimitBytes: config.memoryLimitBytes,
        concurrency: config.concurrency,
        warningRatio: config.warningRatio,
        criticalRatio: config.criticalRatio,
      },
      unloadModel: async (model: string) => {
        await unloadOllamaModel(resolveTarget('ollama', env).baseURL, model)
      },
    })
    blackboardInstance = board
    resourcesInstance = resources
    blackboardCall = createBlackboardHandler({
      blackboard: board,
      resources,
      env,
    })
    return blackboardCall
  })()
  return blackboardStarting
}


/** Panel read: event delta since `cursor` plus the resource gauge. */
export function blackboardStatus(cursor: number) {
  return {
    snapshot: blackboardInstance ? blackboardInstance.snapshot(cursor) : null,
    resources: resourcesInstance ? resourcesInstance.status() : null,
  }
}
