/**
 * P1-1 — a small in-memory log of what the backend has done this launch.
 *
 * The Settings panel shows these lines next to the health counters: when an
 * agent looks stuck, "when did the seat start / when did the MCP server last
 * answer" is usually the answer. The buffer is deliberately tiny and
 * process-local — this is a debugging aid, not a log store (no Prometheus, no
 * files to rotate).
 *
 * Lines are metadata only: scopes, ports, tool names, run ids. Never task or
 * memo text, never tokens.
 */
import type { RuntimeLogLine } from '../src/shared/health'

/** Enough to cover a launch's startup and a morning's tool calls. */
const MAX_LINES = 200

const bootedAt = Date.now()
const lines: RuntimeLogLine[] = []

export function logRuntime(
  scope: string,
  message: string,
  level: RuntimeLogLine['level'] = 'info',
): void {
  lines.push({ at: new Date().toISOString(), scope, level, message })
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES)
}

/** Newest first, so the panel can render the top of the list as-is. */
export function recentRuntimeLogs(limit = 40): RuntimeLogLine[] {
  const want = Math.max(1, Math.min(limit, MAX_LINES))
  return lines.slice(-want).reverse()
}

export function runtimeStartedAt(): string {
  return new Date(bootedAt).toISOString()
}

export function runtimeUptimeMs(now = Date.now()): number {
  return Math.max(0, now - bootedAt)
}

/** Tests only: start from an empty buffer. */
export function clearRuntimeLogs(): void {
  lines.length = 0
}
