import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AgentProvider } from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'
import type { KeyStatus } from './shared'

/**
 * Stage 58 — which providers have a key, and where it came from.
 *
 * The probe is per provider list: saving a key calls `reload` instead of
 * duplicating the request inside each dialog.
 */
export function useProviderKeys(providers: AgentProvider[]) {
  const [keys, setKeys] = useState<KeyStatus[]>([])
  const [loading, setLoading] = useState(false)

  const reload = useCallback(async () => {
    if (!isDesktop || providers.length === 0) {
      setKeys([])
      return
    }
    setLoading(true)
    try {
      setKeys(await call<KeyStatus[]>('agents:env', { providers }))
    } catch {
      setKeys([])
    } finally {
      setLoading(false)
    }
  }, [providers])

  useEffect(() => {
    if (!isDesktop || providers.length === 0) return
    // The probe runs inside an async IIFE, so no state is written during the
    // render pass that scheduled the effect.
    void (async () => {
      await reload()
    })()
  }, [providers.length, reload])

  const keyMap = useMemo(() => new Map(keys.map((status) => [status.id, status])), [keys])

  return { keyMap, loading, reload }
}
