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
  labelKey: 'settings.paletteViolet' | 'settings.paletteSand' | 'settings.paletteOcean' | 'settings.paletteEmber'
  light: { bg: string; accent: string; fg: string }
  dark: { bg: string; accent: string; fg: string }
}

export const PALETTE_PREVIEW: Record<PaletteId, PalettePreview> = {
  violet: {
    labelKey: 'settings.paletteViolet',
    light: { bg: 'oklch(0.992 0.0025 250)', accent: 'oklch(0.623 0.188 255)', fg: 'oklch(0.238 0.008 256)' },
    dark: { bg: 'oklch(0.198 0.006 255)', accent: 'oklch(0.68 0.165 255)', fg: 'oklch(0.956 0.0035 255)' },
  },
  sand: {
    labelKey: 'settings.paletteSand',
    light: { bg: 'oklch(0.9746 0.009 78.28)', accent: 'oklch(0.521 0.1386 42.89)', fg: 'oklch(0.2432 0.012 67.21)' },
    dark: { bg: 'oklch(0.1962 0.0101 52.87)', accent: 'oklch(0.7273 0.1534 52.83)', fg: 'oklch(0.9543 0.0136 78.26)' },
  },
  ocean: {
    labelKey: 'settings.paletteOcean',
    light: { bg: 'oklch(0.985 0.006 225)', accent: 'oklch(0.59 0.155 232)', fg: 'oklch(0.225 0.018 245)' },
    dark: { bg: 'oklch(0.19 0.012 240)', accent: 'oklch(0.72 0.13 228)', fg: 'oklch(0.955 0.008 230)' },
  },
  ember: {
    labelKey: 'settings.paletteEmber',
    light: { bg: 'oklch(0.982 0.01 70)', accent: 'oklch(0.6 0.18 38)', fg: 'oklch(0.245 0.014 55)' },
    dark: { bg: 'oklch(0.195 0.012 42)', accent: 'oklch(0.74 0.16 50)', fg: 'oklch(0.955 0.012 75)' },
  },
}
