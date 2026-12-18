/** MCP tool domain: capabilities — always-on read-only self-check. */
import type { HealthPayload } from '../../../src/shared/health'
import { buildMcpCapabilities } from '../../../src/shared/mcpTools'
import { text } from '../present'
import type { Json, ToolCallContext } from '../types'

export const capabilitiesTools = [
  {
    name: 'capabilities',
    title: 'Server capabilities',
    description:
      'Describe this MCP server and the effective tool policy: version, schema, protocol, tool families with read/write/destructive access marks, enabled/disabled state and reasons, description overrides, and the long-running convention. Read-only and always available, even when other tools are disabled.',
    inputSchema: { type: 'object', properties: {} },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
]

/** Dispatch the capabilities tool; returns null for other tool names. */
export async function handleCapabilities(ctx: ToolCallContext): Promise<Json | null> {
  if (ctx.name !== 'capabilities') return null
  const policy = await ctx.options.toolPolicy?.()
  const health = (await ctx.options.health?.()) as Partial<HealthPayload> | undefined
  const version =
    typeof health?.version === 'string' ? health.version : String(ctx.options.version ?? 'unknown')
  const schema = typeof health?.schema === 'number' ? health.schema : 0
  const rawProtocol = health?.protocol
  const protocol =
    typeof rawProtocol === 'string'
      ? rawProtocol
      : typeof rawProtocol === 'number'
        ? String(rawProtocol)
        : 'unknown'
  return text(buildMcpCapabilities({ version, schema, protocol, policy }))
}
