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
    light: { bg: 'oklch(0.992 0.0025 250)', accent: 'oklch(0.623 0.188 255)', fg: 'oklch(0.238 0.008 256)' },
    dark: { bg: 'oklch(0.198 0.006 255)', accent: 'oklch(0.68 0.165 255)', fg: 'oklch(0.956 0.0035 255)' },
  },
  sand: {
    labelKey: 'settings.paletteSand',
    light: { bg: 'oklch(0.9746 0.009 78.28)', accent: 'oklch(0.521 0.1386 42.89)', fg: 'oklch(0.2432 0.012 67.21)' },
    dark: { bg: 'oklch(0.1962 0.0101 52.87)', accent: 'oklch(0.7273 0.1534 52.83)', fg: 'oklch(0.9543 0.0136 78.26)' },
  },
}
