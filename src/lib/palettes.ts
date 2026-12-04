/**
 * Palette metadata for the settings picker (Stage 8).
 *
 * The real tokens live in `src/index.css` under `:root[data-palette='…']`; these
 * copies exist only so the picker can draw a two-tone swatch without faking a
 * palette switch on a nested element. Keep them in sync with the CSS.
 */
import type { PaletteId } from '@/store/uiSlice'

export interface PalettePreview {
  /** i18n key for the palette's name */
  labelKey: 'settings.paletteViolet' | 'settings.paletteSand'
  light: { bg: string; accent: string; fg: string }
  dark: { bg: string; accent: string; fg: string }
}

export const PALETTE_PREVIEW: Record<PaletteId, PalettePreview> = {
  violet: {
    labelKey: 'settings.paletteViolet',
    light: { bg: 'oklch(0.9886 0.0026 286.35)', accent: 'oklch(0.5878 0.2257 281.17)', fg: 'oklch(0.2243 0.0096 285.6)' },
    dark: { bg: 'oklch(0.2059 0.0059 285.87)', accent: 'oklch(0.6635 0.1864 284.65)', fg: 'oklch(0.959 0.004 286.32)' },
  },
  sand: {
    labelKey: 'settings.paletteSand',
    light: { bg: 'oklch(0.9746 0.009 78.28)', accent: 'oklch(0.521 0.1386 42.89)', fg: 'oklch(0.2432 0.012 67.21)' },
    dark: { bg: 'oklch(0.1962 0.0101 52.87)', accent: 'oklch(0.7273 0.1534 52.83)', fg: 'oklch(0.9543 0.0136 78.26)' },
  },
}
