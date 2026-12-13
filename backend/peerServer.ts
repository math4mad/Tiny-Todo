// Stage 27 — the listener the *other* device talks to.
//
// Deliberately separate from the MCP server: MCP stays on loopback (agents run
// on this machine), while this one binds the Tailscale address so a peer can
// reach it over the tailnet and nothing else on the LAN has to see it. Only two
// routes exist here, both behind the sync token:
//
//   GET  /sync/library   → this device's library
//   POST /sync/library   → merge the body in, answer with the merged library
import type { Library } from '../src/shared/types'
import { buildHealth, type HealthPayload, type RuntimeStatus } from '../src/shared/health'

export interface PeerServerHost {
  /** the device's own library */
  read: () => Promise<Library>
  /** merge an incoming library in, save it, hand the page the result */
  merge: (incoming: unknown) => Promise<Library>
  /** P1-1 — the shared runtime snapshot, so /health matches the MCP server's. */
  health?: () => Promise<RuntimeStatus>
}

export interface PeerServerHandle {
  port: number
  /** `http://<tailnet-ip>:<port>` — what the other device pastes in */
  url: string
  ip: string
  close: () => Promise<void>
}

const DEFAULT_PORT = 7318
/** `tailscale ip -4` is the address a peer can reach; fall back to all interfaces. */
async function tailnetIp(): Promise<string> {
  try {
    const proc = tjs.spawn(['tailscale', 'ip', '-4'], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const [out, status] = await Promise.all([
      proc.stdout ? proc.stdout.text() : Promise.resolve(''),
      proc.wait(),
    ])
    const ip = String(out).trim().split('\n')[0]?.trim() ?? ''
    if (status.exit_status === 0 && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip
  } catch {
    // tailscale not installed / not running: keep going with 0.0.0.0
  }
  return '0.0.0.0'
}

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? ''
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export async function startPeerServer(
  host: PeerServerHost,
  token: string,
  port: number = DEFAULT_PORT,
): Promise<PeerServerHandle> {
  const ip = await tailnetIp()

  const handler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    if (url.pathname === '/health') {
      // Same shape the MCP server reports; the peer asks the same questions.
      if (host.health) {
        try {
          return json(await host.health())
        } catch (error) {
          return json({ ok: false, name: 'todo-sync', error: String(error) }, 500)
        }
      }
      const fallback: HealthPayload = buildHealth({ role: 'sync', version: 'unknown', protocol: 1 })
      return json({ ...fallback, logs: [] })
    }
    if (url.pathname !== '/sync/library') return json({ error: 'Not found' }, 404)
    if (bearer(request) !== token) {
      return json({ error: 'Unauthorized' }, 401)
    }
    if (request.method === 'GET') {
      return json(await host.read())
    }
    if (request.method === 'POST') {
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Parse error' }, 400)
      }
      try {
        return json(await host.merge(body))
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }
    return json({ error: 'Method not allowed' }, 405)
  }

  const tryServe = (candidate: number) =>
    tjs.serve({ fetch: handler, port: candidate, listenIp: ip })

  let server: ReturnType<typeof tjs.serve>
  try {
    server = tryServe(port)
  } catch {
    server = tryServe(0)
  }

  return {
    port: server.port,
    ip,
    url: `http://${ip === '0.0.0.0' ? '127.0.0.1' : ip}:${server.port}`,
    async close() {
      await server.close()
    },
  }
}
