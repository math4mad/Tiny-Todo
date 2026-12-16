/**
 * T3Code P0-2 — the pure half of the model picker.
 *
 * `pickerRows` filters (search + hidden) and orders rows by how well they
 * match; `pickerSections` groups them — favorites first, then one section per
 * provider, the same shape T3 uses for its left rail + grouped list.
 */
import type { AgentModel, AgentProvider } from '@/shared/types'

export interface PickerRow {
  model: AgentModel
  provider: AgentProvider | null
  favorite: boolean
  hidden: boolean
}

export interface PickerSection {
  id: string
  kind: 'favorites' | 'provider'
  provider: AgentProvider | null
  rows: PickerRow[]
}

export interface PickerOption {
  key: string
  /** null is the "follow default" option */
  row: PickerRow | null
  section: string
}

/** 0–5: an earlier field in the card's order wins. `-1` = no match. */
function matchScore(row: PickerRow, needle: string): number {
  const label = row.model.label.toLowerCase()
  const id = row.model.providerModelId.toLowerCase()
  const provider = row.provider?.name.toLowerCase() ?? ''
  if (label === needle) return 0
  if (label.startsWith(needle)) return 1
  if (label.includes(needle)) return 2
  if (id === needle) return 3
  if (id.includes(needle)) return 4
  if (provider.includes(needle)) return 5
  return -1
}

export function pickerRows(input: {
  models: AgentModel[]
  providers: AgentProvider[]
  query?: string
  favoriteIds?: readonly string[]
  hiddenIds?: readonly string[]
  includeHidden?: boolean
}): PickerRow[] {
  const providerMap = new Map(input.providers.map((provider) => [provider.id, provider]))
  const favorites = new Set(input.favoriteIds ?? [])
  const hidden = new Set(input.hiddenIds ?? [])
  const needle = (input.query ?? '').trim().toLowerCase()

  const scored: { row: PickerRow; score: number; index: number; providerOrder: number }[] = []
  input.models.forEach((model, index) => {
    const isHidden = hidden.has(model.id)
    if (isHidden && !input.includeHidden) return
    const provider = providerMap.get(model.providerId) ?? null
    const row: PickerRow = {
      model,
      provider,
      favorite: favorites.has(model.id),
      hidden: isHidden,
    }
    const score = needle ? matchScore(row, needle) : 0
    if (needle && score < 0) return
    scored.push({ row, score, index, providerOrder: provider?.order ?? Number.MAX_SAFE_INTEGER })
  })

  scored.sort((a, b) => {
    if (needle && a.score !== b.score) return a.score - b.score
    if (a.providerOrder !== b.providerOrder) return a.providerOrder - b.providerOrder
    return a.index - b.index
  })
  return scored.map((entry) => entry.row)
}

export function pickerSections(input: {
  rows: PickerRow[]
  providers: AgentProvider[]
  favoriteIds?: readonly string[]
}): PickerSection[] {
  const sections: PickerSection[] = []
  const favorites = new Set(input.favoriteIds ?? [])
  const starred = input.rows.filter((row) => favorites.has(row.model.id))
  if (starred.length > 0) {
    sections.push({ id: 'favorites', kind: 'favorites', provider: null, rows: starred })
  }

  const shown = new Set(starred.map((row) => row.model.id))
  const rest = input.rows.filter((row) => !shown.has(row.model.id))
  const providerIds = input.providers.map((provider) => provider.id)
  const buckets = new Map<string, PickerRow[]>()
  for (const row of rest) {
    const key = row.provider?.id ?? '__none__'
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(row)
  }
  for (const id of [...providerIds, '__none__']) {
    const rows = buckets.get(id)
    if (!rows || rows.length === 0) continue
    sections.push({
      id,
      kind: 'provider',
      provider: rows[0].provider,
      rows,
    })
  }
  return sections
}

export function pickerOptions(input: {
  sections: PickerSection[]
  allowDefault: boolean
  hasQuery: boolean
}): PickerOption[] {
  const out: PickerOption[] = []
  if (input.allowDefault && !input.hasQuery) {
    out.push({ key: '__default__', row: null, section: 'default' })
  }
  for (const section of input.sections) {
    for (const row of section.rows) {
      out.push({ key: row.model.id, row, section: section.id })
    }
  }
  return out
}

/** `128000` → `128k`, `1048576` → `1M`; null when unknown. */
export function formatContextWindow(tokens: number | undefined | null): string | null {
  if (!tokens || tokens <= 0) return null
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000
    return `${millions >= 10 ? Math.round(millions) : Math.round(millions * 10) / 10}M`
  }
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`
  return String(tokens)
}
