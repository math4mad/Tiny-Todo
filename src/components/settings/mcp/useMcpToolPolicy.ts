import { useEffect, useRef, useState } from 'react'
import { call, isDesktop } from '@/lib/bridge'
import type { McpToolPolicy, McpToolPolicySnapshot } from '@/shared/mcpTools'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useMcpToolPolicy() {
  const [snapshot, setSnapshot] = useState<McpToolPolicySnapshot | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)

  useEffect(() => {
    if (!isDesktop) return
    const id = ++requestId.current
    void call<McpToolPolicySnapshot>('mcpToolPolicy').then(
      (next) => {
        if (id !== requestId.current) return
        setSnapshot(next)
        setError(null)
      },
      (err) => {
        if (id === requestId.current) setError(errorText(err))
      },
    )
  }, [])

  const save = async (policy: McpToolPolicy) => {
    if (!isDesktop) return null
    setSaving(true)
    const id = ++requestId.current
    try {
      const next = await call<McpToolPolicySnapshot>('mcpSetToolPolicy', { policy })
      if (id === requestId.current) {
        setSnapshot(next)
        setError(null)
      }
      return next
    } catch (err) {
      if (id === requestId.current) setError(errorText(err))
      return null
    } finally {
      setSaving(false)
    }
  }

  return { snapshot, saving, error, save }
}
