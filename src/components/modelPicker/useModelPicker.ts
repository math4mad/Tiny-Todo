import { useMemo, useState } from 'react'
import type { AgentModel, AgentProvider } from '@/shared/types'
import { pickerOptions, pickerRows, pickerSections } from '@/lib/modelPicker'

/**
 * T3Code P0-2 — search, favourite-first grouping and keyboard cursor for the
 * model picker.
 *
 * Pure filtering/grouping lives in `src/lib/modelPicker.ts`; this hook only
 * owns the transient UI state (query, hidden toggle, active row).
 */
export function useModelPicker(input: {
  models: AgentModel[]
  providers: AgentProvider[]
  favorites: readonly string[]
  hidden: readonly string[]
  allowDefault: boolean
}) {
  const { models, providers, favorites, hidden, allowDefault } = input
  const [query, setQuery] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [activeKey, setActiveKey] = useState<string | null>(null)

  const rows = useMemo(
    () =>
      pickerRows({
        models,
        providers,
        query,
        favoriteIds: favorites,
        hiddenIds: hidden,
        includeHidden: showHidden,
      }),
    [models, providers, query, favorites, hidden, showHidden],
  )
  const sections = useMemo(
    () => pickerSections({ rows, providers, favoriteIds: favorites }),
    [rows, providers, favorites],
  )
  const hasQuery = query.trim().length > 0
  const options = useMemo(
    () => pickerOptions({ sections, allowDefault, hasQuery }),
    [sections, allowDefault, hasQuery],
  )
  const activeIndex = activeKey ? Math.max(0, options.findIndex((option) => option.key === activeKey)) : 0
  const active = options[activeIndex] ?? null
  const hiddenCount = useMemo(
    () => hidden.filter((id) => models.some((model) => model.id === id)).length,
    [hidden, models],
  )

  const move = (delta: 1 | -1) => {
    if (options.length === 0) return
    const current = activeKey ? options.findIndex((option) => option.key === activeKey) : 0
    const base = current < 0 ? 0 : current
    const next = (base + delta + options.length) % options.length
    setActiveKey(options[next].key)
  }

  return {
    query,
    setQuery,
    showHidden,
    setShowHidden,
    sections,
    active,
    activeKey: active?.key ?? null,
    setActiveKey,
    move,
    hasQuery,
    hiddenCount,
  }
}
