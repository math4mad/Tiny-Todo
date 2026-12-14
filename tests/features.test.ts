import { describe, expect, it, beforeEach } from 'vitest'
import { markdown } from '../src/lib/markdown'
import {
  getMarkdownSettings,
  PRESETS,
  setFeature,
  setPreset,
  type MarkdownFeatures,
} from '../src/lib/markdown/features'

const no = (features: Partial<MarkdownFeatures>) => features

beforeEach(() => {
  setPreset('github')
})

describe('markdown flavor switches (Nib-6)', () => {
  it('switches to a preset and marks edits as custom', () => {
    setPreset('commonmark')
    expect(getMarkdownSettings().preset).toBe('commonmark')
    expect(getMarkdownSettings().features).toEqual(PRESETS.commonmark)
    setFeature('tables', true)
    expect(getMarkdownSettings().preset).toBe('custom')
    expect(getMarkdownSettings().features.tables).toBe(true)
  })

  it('drops tables, containers and alerts when they are off', () => {
    const features = no({ tables: false, containers: false, alerts: false })
    const html = markdown.render('| a |\n| --- |\n| 1 |', { features })
    expect(html).not.toContain('<table>')
    const box = markdown.render('::: tip\nhi\n:::', { features })
    expect(box).not.toContain('md-container')
    expect(box).toContain('hi')
    const alert = markdown.render('> [!TIP]\n> hi', { features })
    expect(alert).not.toContain('md-alert')
    expect(alert).toContain('hi')
  })

  it('degrades math to a code block when the switch is off', () => {
    const on = markdown.render('$$\na^2\n$$', { features: { math: true } })
    expect(on).toContain('md-math')
    const off = markdown.render('$$\na^2\n$$', { features: { math: false } })
    expect(off).toContain('language-math')
    expect(off).not.toContain('md-math')
    const inline = markdown.render('see $a^2$ here', { features: { math: false } })
    expect(inline).toContain('<code>a^2</code>')
  })

  it('degrades chart fences to code when the switch is off', () => {
    const fence = '```chart\n{"a":1}\n```'
    expect(markdown.render(fence, { features: { charts: true } })).toContain('md-chart')
    expect(markdown.render(fence, { features: { charts: false } })).toContain('language-chart')
  })

  it('renders emoji shortcodes only when enabled', () => {
    expect(markdown.render('nice :tada:', { features: { emoji: true } })).toContain('🎉')
    expect(markdown.render('nice :tada:', { features: { emoji: false } })).toContain(':tada:')
  })
})
