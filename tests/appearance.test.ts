import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PALETTES, uiActions, uiReducer } from '../src/store/uiSlice'
import { PALETTE_PREVIEW } from '../src/lib/palettes'
import { translate } from '../src/i18n/translations'

const css = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8')

const TOKENS = [
  'bg',
  'panel',
  'sidebar',
  'fg',
  'fg-soft',
  'muted',
  'line',
  'line-strong',
  'accent',
  'accent-strong',
  'accent-soft',
  'accent-fg',
  'danger',
  'warning',
  'success',
  'info',
  'hover',
  'active',
  'row',
  'shadow-color',
]

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? ''
}

describe('Stage 61 appearance', () => {
  it('declares four palettes with light/dark previews and translated names', () => {
    expect(PALETTES).toEqual(['violet', 'sand', 'ocean', 'ember'])
    expect(Object.keys(PALETTE_PREVIEW).sort()).toEqual([...PALETTES].sort())
    for (const id of PALETTES) {
      const preview = PALETTE_PREVIEW[id]
      for (const tone of ['light', 'dark'] as const) {
        expect(preview[tone].bg, `${id}:${tone}`).toBeTruthy()
        expect(preview[tone].accent, `${id}:${tone}`).toBeTruthy()
        expect(preview[tone].fg, `${id}:${tone}`).toBeTruthy()
      }
      for (const lang of ['en', 'zh'] as const) {
        expect(translate(lang, preview.labelKey)).not.toBe(preview.labelKey)
      }
    }
  })

  it('defines complete light and dark token blocks for every palette', () => {
    for (const id of PALETTES) {
      const light = block(`:root[data-palette='${id}']`)
      const dark = block(`:root.dark[data-palette='${id}']`)
      expect(light, `${id} light`).not.toBe('')
      expect(dark, `${id} dark`).not.toBe('')
      for (const token of TOKENS) {
        expect(light, `${id} light --${token}`).toContain(`--${token}:`)
        expect(dark, `${id} dark --${token}`).toContain(`--${token}:`)
      }
    }
  })

  it('has accent-strength and reduced-motion CSS hooks', () => {
    expect(css).toContain(":root[data-accent-intensity='soft']")
    expect(css).toContain(":root[data-accent-intensity='strong']")
    expect(css).toContain("color-mix(in oklab, var(--accent) 8%, transparent)")
    expect(css).toContain("color-mix(in oklab, var(--accent) 23%, transparent)")
    expect(css).toContain(":root[data-reduce-motion='true'] *")
    expect(css).toContain('animation-duration: 0.001ms !important')
  })

  it('stores motion and accent intensity on the device slice', () => {
    const fresh = uiReducer(undefined, { type: '@@init' })
    expect(fresh.motion).toBe('full')
    expect(fresh.accentIntensity).toBe('standard')
    const reduced = uiReducer(fresh, uiActions.setMotion('reduced'))
    expect(reduced.motion).toBe('reduced')
    const strong = uiReducer(reduced, uiActions.setAccentIntensity('strong'))
    expect(strong.accentIntensity).toBe('strong')
    expect(strong.palette).toBe('violet')
  })
})
