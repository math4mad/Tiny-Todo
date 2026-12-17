/**
 * Stage 18 — the blackboard, created lazily once per process so the MCP tools
 * and the panel share one instance.
 */
import { DEFAULT_BLACKBOARD_CONFIG } from '../src/shared/blackboard'
import { Blackboard } from './blackboard'
import { createBlackboardHandler } from './blackboardApi'

/** Stage 18 — 黑板进程级单例（MCP 与 UI 共用）。 */
type BlackboardHandler = (tool: string, args: Record<string, unknown>) => Promise<unknown>
let blackboardInstance: Blackboard | null = null
let blackboardCall: BlackboardHandler | null = null
let blackboardStarting: Promise<BlackboardHandler> | null = null

export async function ensureBlackboard(app: TinyApp): Promise<BlackboardHandler> {
  void app
  if (blackboardCall) return blackboardCall
  if (blackboardStarting) return blackboardStarting
  blackboardStarting = (async () => {
    const board = new Blackboard({ id: 'main', config: { ...DEFAULT_BLACKBOARD_CONFIG } })
    board.open()
    blackboardInstance = board
    blackboardCall = createBlackboardHandler({ blackboard: board })
    return blackboardCall
  })()
  return blackboardStarting
}

/** Panel read: event delta since `cursor`. */
export function blackboardStatus(cursor: number) {
  return {
    snapshot: blackboardInstance ? blackboardInstance.snapshot(cursor) : null,
  }
}
