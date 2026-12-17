import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONTRAST_MODES,
  PALETTES,
  TEXT_SIZES,
  uiActions,
  uiReducer,
} from '../src/store/uiSlice'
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

  it('scales typography through the semantic type tokens', () => {
    expect(TEXT_SIZES).toEqual(['default', 'large', 'xlarge'])
    expect(css).toContain(":root[data-text-size='large']")
    expect(css).toContain(":root[data-text-size='xlarge']")
    expect(css).toContain('--font-scale: 1.1')
    expect(css).toContain('--font-scale: 1.2')
    for (const token of ['--text-caption', '--text-label', '--text-meta', '--text-ui', '--text-body', '--text-title', '--text-heading', '--text-display']) {
      expect(css, token).toContain(`${token}: calc(`)
      expect(css, token).toContain('var(--font-scale)')
    }
  })

  it('offers a high-contrast mode with token overrides for both tones', () => {
    expect(CONTRAST_MODES).toEqual(['standard', 'high'])
    expect(css).toContain(":root[data-contrast='high']")
    expect(css).toContain(":root.dark[data-contrast='high']")
    for (const selector of [":root[data-contrast='high']", ":root.dark[data-contrast='high']"]) {
      const rules = block(selector)
      for (const token of ['fg', 'fg-soft', 'muted', 'line', 'line-strong', 'hover', 'active']) {
        expect(rules, `${selector} --${token}`).toContain(`--${token}:`)
      }
    }
    expect(css).toContain(":root[data-contrast='high'] :focus-visible")
  })

  it('stores text size and contrast and translates their settings labels', () => {
    const fresh = uiReducer(undefined, { type: '@@init' })
    expect(fresh.textSize).toBe('default')
    expect(fresh.contrast).toBe('standard')
    const big = uiReducer(fresh, uiActions.setTextSize('xlarge'))
    expect(big.textSize).toBe('xlarge')
    const high = uiReducer(big, uiActions.setContrast('high'))
    expect(high.contrast).toBe('high')
    expect(high.textSize).toBe('xlarge')
    const keys = [
      'settings.textSize',
      'settings.textSizeHint',
      'settings.textSizeDefault',
      'settings.textSizeLarge',
      'settings.textSizeXLarge',
      'settings.contrast',
      'settings.contrastHint',
      'settings.contrastStandard',
      'settings.contrastHigh',
      'header.new',
    ] as const
    for (const key of keys) {
      expect(translate('en', key), `en:${key}`).not.toBe(key)
      expect(translate('zh', key), `zh:${key}`).not.toBe(key)
    }
  })
})
