import { describe, expect, it } from 'vitest'
import { pickVoice, plainSpeechText, speechLangTag } from '../src/shared/voice'

const voices = [
  { id: 'en-default', name: 'Samantha', lang: 'en-US', quality: 'default' },
  { id: 'en-enhanced', name: 'Ava', lang: 'en-US', quality: 'enhanced' },
  { id: 'zh-default', name: 'Tingting', lang: 'zh-CN', quality: 'default' },
  { id: 'zh-premium', name: 'Xiaoxiao', lang: 'zh-CN', quality: 'premium' },
]

describe('P2-2 voice helpers', () => {
  it('picks the highest-quality voice for the UI language only', () => {
    expect(pickVoice(voices, 'en')?.id).toBe('en-enhanced')
    expect(pickVoice(voices, 'zh')?.id).toBe('zh-premium')
    expect(pickVoice([voices[0]!], 'zh')).toBeNull()
    expect(pickVoice([], 'en')).toBeNull()
    expect(speechLangTag('zh')).toBe('zh-CN')
    expect(speechLangTag('en')).toBe('en-US')
  })

  it('strips markdown, action fences and links before speaking', () => {
    const reply = [
      '## Summary',
      '**Ship** the [report](https://example.test/report) today.',
      '- first item',
      '```assistant-actions',
      '[{"kind":"create_task","title":"Secret"}]',
      '```',
      'Done.',
    ].join('\n')
    const spoken = plainSpeechText(reply)
    expect(spoken).toContain('Summary')
    expect(spoken).toContain('Ship the report today')
    expect(spoken).not.toContain('assistant-actions')
    expect(spoken).not.toContain('create_task')
    expect(spoken).not.toContain('https://')
    expect(spoken).not.toContain('**')
  })

  it('bounds long replies without cutting mid-word when possible', () => {
    const long = 'word '.repeat(400)
    const spoken = plainSpeechText(long, 100)
    expect(spoken.length).toBeLessThanOrEqual(101)
    expect(spoken.endsWith('…')).toBe(true)
  })
})
