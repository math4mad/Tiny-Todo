/**
 * Machine-local MCP tool policy state (app.store key `mcp.toolPolicy`).
 *
 * Kept separate from `mcpService` so tests can exercise storage/normalization
 * without loading the SQLite/txiki backend modules.
 */
import {
  MCP_TOOL_POLICY_KEY,
  normalizeMcpToolPolicy,
  summarizeToolPolicy,
  type McpToolPolicy,
} from '../src/shared/mcpTools'

export interface McpPolicyStore {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<unknown>
}

let mcpToolPolicy: McpToolPolicy = normalizeMcpToolPolicy({})

export function getMcpToolPolicy(): McpToolPolicy {
  return mcpToolPolicy
}

export function mcpToolCounts() {
  const { total, enabled, families } = summarizeToolPolicy(mcpToolPolicy)
  return { total, enabled, families }
}

/** Load persisted policy (tolerant: broken/missing data becomes an empty policy). */
export async function loadMcpToolPolicy(store: McpPolicyStore): Promise<void> {
  try {
    mcpToolPolicy = normalizeMcpToolPolicy(await store.get(MCP_TOOL_POLICY_KEY))
  } catch {
    // keep the current/empty policy when the store is unavailable
  }
}

/** Normalize, persist and apply a policy; returns the stored policy. */
export async function saveMcpToolPolicy(
  store: McpPolicyStore,
  raw: unknown,
): Promise<McpToolPolicy> {
  const next = normalizeMcpToolPolicy(raw)
  mcpToolPolicy = next
  await store.set(MCP_TOOL_POLICY_KEY, next)
  return next
}
