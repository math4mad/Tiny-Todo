/** tiny API handlers: blackboard panel + MCP server controls. */
import { blackboardStatus, ensureBlackboard } from '../blackboardService'
import { getMcpToolPolicy, mcpStatus, rotateMcpTokens, setMcpEnabled, setMcpToolPolicy } from '../mcpService'
import { TODO_TOOL_DEFINITIONS } from '../mcp/dispatch'
import { buildMcpToolPolicySnapshot } from '../../src/shared/mcpTools'

export const blackboardApi: Record<string, TinyApiHandler> = {
  'blackboard:state': async ({ cursor }: { cursor?: number }, app: TinyApp) => {
    await ensureBlackboard(app)
    return { ok: true, ...blackboardStatus(Number(cursor) || 0) }
  },

  /** Stage 18 — 黑板/模型写操作，与 MCP 工具共用同一个 handler。 */
  'blackboard:call': async (
    { tool, args }: { tool?: string; args?: Record<string, unknown> },
    app: TinyApp,
  ) => {
    const handler = await ensureBlackboard(app)
    return { ok: true, result: await handler(String(tool ?? ''), args ?? {}) }
  },

  mcpStatus: async () => mcpStatus(),

  mcpSetEnabled: async ({ enabled }: { enabled: boolean }, app: TinyApp) =>
    setMcpEnabled(app, enabled),

  mcpRotateToken: async (_params: unknown, app: TinyApp) => rotateMcpTokens(app),

  /** Machine-local MCP tool governance snapshot (families/tools/effective descriptions). */
  mcpToolPolicy: async () =>
    buildMcpToolPolicySnapshot(getMcpToolPolicy(), TODO_TOOL_DEFINITIONS),

  /** Save the policy (normalized server-side) and return the refreshed snapshot. */
  mcpSetToolPolicy: async ({ policy }: { policy?: unknown }, app: TinyApp) => {
    const saved = await setMcpToolPolicy(app, policy)
    return buildMcpToolPolicySnapshot(saved, TODO_TOOL_DEFINITIONS)
  },
}
