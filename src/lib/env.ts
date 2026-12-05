/**
 * Stage 12 — facts about the machine the app is running on.
 *
 * A to-do records *where* the work happened (`machine`), and “本机” should mean
 * this hostname, not something typed by hand. The backend reads it once
 * (`env:info` → `hostname`); the promise is cached here so every field that
 * offers the shortcut costs one call per session. In a plain browser there is no
 * hostname to read, so the value is `''` and the field stays free text.
 */
import { call, isDesktop } from './bridge'

let cached: Promise<string> | null = null

export function currentMachine(): Promise<string> {
  if (!isDesktop) return Promise.resolve('')
  cached ??= call<{ machine?: string }>('env:info')
    .then((info) => String(info?.machine ?? '').trim())
    .catch(() => '')
  return cached
}
