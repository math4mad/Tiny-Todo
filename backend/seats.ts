// Stage 31 — probing the pi CLI the seat drives.
//
// Cheap and side-effect free: `--version` (5 s cap) and, on a deep probe, the
// login check pi provides. Nothing here starts a session — that is S2.
import type { SeatId, SeatProbe } from '../src/shared/seats'

interface RunResult {
  code: number | null
  out: string
  err: string
  timedOut: boolean
}

const TIMEOUT_MS = 5_000

async function run(argv: string[], timeoutMs = TIMEOUT_MS): Promise<RunResult> {
  let proc: ReturnType<typeof tjs.spawn>
  try {
    proc = tjs.spawn(argv, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  } catch (error) {
    return { code: null, out: '', err: String(error), timedOut: false }
  }
  const reading = Promise.all([
    proc.stdout ? proc.stdout.text() : Promise.resolve(''),
    proc.stderr ? proc.stderr.text() : Promise.resolve(''),
    proc.wait(),
  ])
  let timer: ReturnType<typeof setTimeout> | null = null
  const guard = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs)
  })
  try {
    const result = await Promise.race([reading, guard])
    if (result === 'timeout') {
      try {
        proc.kill()
      } catch {
        // already gone
      }
      return { code: null, out: '', err: 'timeout', timedOut: true }
    }
    const [out, err, status] = result
    return { code: status.exit_status, out, err, timedOut: false }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isFile
  } catch {
    return false
  }
}

async function firstExisting(paths: string[]): Promise<string | null> {
  for (const path of paths) {
    if (await isFile(path)) return path
  }
  return null
}

async function fileSize(path: string): Promise<number> {
  try {
    return (await tjs.stat(path)).size
  } catch {
    return 0
  }
}

/** `pi 1.8.0` → `1.8.0`. */
function parseVersion(text: string): string | null {
  const match = /(\d+\.\d+(?:\.\d+)?)/.exec(text)
  return match ? match[1] : null
}

export async function probeSeats(home: string, deep = false): Promise<SeatProbe[]> {
  const env = tjs.env as unknown as Record<string, string>
  const pathDirs = String(env.PATH ?? '')
    .split(':')
    .filter(Boolean)
  const searchDirs = [
    `${home}/.pi/agent/bin`,
    `${home}/.local/bin`,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...pathDirs,
  ]

  const binary = await firstExisting(searchDirs.map((dir) => `${dir}/pi`))
  if (!binary) {
    return [
      {
        id: 'pi' satisfies SeatId,
        label: 'pi',
        installed: false,
        version: null,
        loggedIn: null,
        running: false,
        binary: null,
        error: null,
      },
    ]
  }

  const version = await run([binary, '--version'])
  const installed = version.code === 0
  let loggedIn: boolean | null = null
  if (installed && deep) {
    // pi keeps provider credentials in one JSON file; an empty one means
    // "installed but not signed in".
    loggedIn = (await fileSize(`${home}/.pi/agent/auth.json`)) > 2
  }

  return [
    {
      id: 'pi',
      label: 'pi',
      installed,
      version: installed ? parseVersion(version.out || version.err) : null,
      loggedIn,
      running: false,
      binary,
      error: installed ? null : (version.err.trim().split('\n')[0] ?? 'version check failed'),
    },
  ]
}

/** A human-readable one-liner for the tray/log. */
export function describeSeats(seats: SeatProbe[]): string {
  return seats
    .map((seat) =>
      seat.installed
        ? `${seat.label}${seat.version ? ` ${seat.version}` : ''}`
        : `${seat.label} missing`,
    )
    .join(' · ')
}
