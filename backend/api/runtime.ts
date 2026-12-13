/**
 * P1-1 — the read-only runtime status behind 设置 → 运行状态.
 *
 * The panel asks the same question `GET /health` answers, so it goes through
 * the same builder: one snapshot, one shape. Read-only by design — a status
 * page that can change state stops being a trustworthy place to look.
 */
import { PROTOCOL_VERSIONS } from '../mcp'
import { mcpStatus } from '../mcpService'
import { runtimeHealth } from '../runtime'

export const runtimeApi: Record<string, TinyApiHandler> = {
  'runtime:status': async (_args, app) => {
    const version = await app
      .info()
      .then((info) => info.version)
      .catch(() => 'unknown')
    return runtimeHealth({
      version,
      role: 'mcp',
      protocol: PROTOCOL_VERSIONS[0],
      mcp: mcpStatus(),
    })
  },
}
