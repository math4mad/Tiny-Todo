/**
 * T3Code P0-1 — stable identity for a provider row.
 *
 * A provider has no avatar or accent field yet, so the colour is derived from
 * its id: the same provider keeps the same dot across launches and devices, and
 * a newly added row gets a hue without a schema change. An explicit hex
 * `accentColor` (added later as an optional field) always wins.
 */
export interface ProviderVisual {
  /** hex colour for the avatar / status dot */
  color: string
  /** the first letter or digit of the provider name, uppercased */
  initial: string
}

export const PROVIDER_ACCENTS = [
  '#6d5efc',
  '#0a84ff',
  '#30b0c7',
  '#30d158',
  '#ff9f0a',
  '#ff375f',
  '#bf5af2',
  '#5e5ce6',
] as const

const HEX = /^#[0-9a-f]{6}$/i

/** FNV-1a: deterministic across engines, enough to pick a stable hue. */
export function hashText(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function providerVisual(provider: {
  id: string
  name: string
  accentColor?: string
}): ProviderVisual {
  const accent = provider.accentColor?.trim()
  const color =
    accent && HEX.test(accent) ? accent.toLowerCase() : PROVIDER_ACCENTS[hashText(provider.id) % PROVIDER_ACCENTS.length]
  const chars = Array.from(provider.name.trim())
  const first = chars.find((char) => /[\p{L}\p{N}]/u.test(char)) ?? chars[0]
  const fallback = Array.from(provider.id.trim())[0] ?? '?'
  return { color, initial: (first ?? fallback).toUpperCase() }
}
