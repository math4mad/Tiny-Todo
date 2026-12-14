/**
 * Markdown flavor (Nib-6): which constructs the renderer may use, and the two
 * presets Nib exposes under Preview ▸ Markdown Flavor.
 *
 * Device-level on purpose: this is how *this* machine draws a memo, not part of
 * the library, so it never syncs and never changes stored markdown.
 */
import { useSyncExternalStore } from 'react'
import type { MarkdownFeatures } from './types'

export type PresetId = 'github' | 'commonmark' | 'custom'

export const FEATURE_KEYS = [
  'tables',
  'containers',
  'alerts',
  'highlight',
  'toc',
  'frontmatter',
  'math',
  'charts',
  'emoji',
] as const

export type FeatureName = (typeof FEATURE_KEYS)[number]

export const PRESETS: Record<'github' | 'commonmark', MarkdownFeatures> = {
  github: {
    tables: true,
    containers: true,
    alerts: true,
    highlight: true,
    toc: true,
    frontmatter: true,
    math: true,
    charts: true,
    emoji: true,
  },
  commonmark: {
    tables: false,
    containers: false,
    alerts: false,
    highlight: false,
    toc: false,
    frontmatter: false,
    math: false,
    charts: false,
    emoji: false,
  },
}

export interface MarkdownSettings {
  preset: PresetId
  features: MarkdownFeatures
}

const KEY = 'todo.markdown.flavor'

let current: MarkdownSettings = load()
const listeners = new Set<() => void>()

function load(): MarkdownSettings {
  const fallback: MarkdownSettings = { preset: 'github', features: { ...PRESETS.github } }
  if (typeof localStorage === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<MarkdownSettings>
    const preset = parsed.preset === 'commonmark' || parsed.preset === 'custom' ? parsed.preset : 'github'
    return {
      preset,
      features: { ...fallback.features, ...(parsed.features ?? {}) },
    }
  } catch {
    return fallback
  }
}

function persist(next: MarkdownSettings): void {
  current = next
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(KEY, JSON.stringify(next))
  }
  for (const listener of listeners) listener()
}

export function getMarkdownSettings(): MarkdownSettings {
  return current
}

export function setPreset(preset: 'github' | 'commonmark'): void {
  persist({ preset, features: { ...PRESETS[preset] } })
}

export function setFeature(name: FeatureName, value: boolean): void {
  persist({ preset: 'custom', features: { ...current.features, [name]: value } })
}

export function subscribeMarkdown(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useMarkdownSettings(): MarkdownSettings {
  return useSyncExternalStore(subscribeMarkdown, getMarkdownSettings, getMarkdownSettings)
}
