/**
 * Stage 12 — the name of this machine, so a to-do can record where the work ran.
 * Asked of `hostname` once and cached; the environment covers a PATH without it,
 * and `''` is a fine answer because the field is free text.
 */
let machineName: string | null = null

export async function readMachineName(): Promise<string> {
  if (machineName !== null) return machineName
  machineName = ''
  try {
    const proc = tjs.spawn(['hostname'], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
    const [out, status] = await Promise.all([
      proc.stdout ? proc.stdout.text() : Promise.resolve(''),
      proc.wait(),
    ])
    const name = String(out).trim()
    if (status.exit_status === 0 && name) machineName = name
  } catch {
    // no hostname in PATH — fall back to the environment
  }
  if (!machineName) {
    const env = tjs.env as unknown as Record<string, string>
    machineName = String(env.HOSTNAME ?? env.COMPUTERNAME ?? '').trim()
  }
  return machineName
}
