import { describe, expect, it } from 'vitest'
import {
  buildFailureReworkNote,
  formatFailureLine,
  hasTestFailureEvidence,
  REWORK_FAILURE_LIMIT,
  REWORK_NOTE_LIMIT,
} from '../src/shared/review'
import type { RunFailureEvidence, RunVerification } from '../src/shared/types'
import { messages } from '../src/i18n/translations'

const failure = (index: number, extra: Partial<RunFailureEvidence> = {}): RunFailureEvidence => ({
  name: `failing test ${index}`,
  file: `tests/demo${index}.test.ts`,
  line: index + 10,
  message: `expected ${index} to pass`,
  ...extra,
})

const verification = (failures: RunFailureEvidence[], failed?: number | null): RunVerification => ({
  commands: [],
  tests: failed === undefined ? null : { total: 20, passed: 20 - failed, failed, summary: '' },
  diff: null,
  failures,
  source: 'agent',
  recordedAt: '2026-12-19T01:00:00.000Z',
})

const EN = {
  intro: 'Fix the failing tests below:',
  instruction:
    'Fix the cause without disabling, skipping or deleting the tests; report results with `record_verification`.',
  more: (n: number) => `… +${n} more failed tests`,
}

const ZH = {
  intro: '修复以下失败测试：',
  instruction: '不得通过禁用、跳过或删除测试来修复；修完用 `record_verification` 回写结果。',
  more: (n: number) => `… 另有 ${n} 个失败测试`,
}

describe('test-failure evidence helpers', () => {
  it('detects failed-test evidence from failures or tests.failed', () => {
    expect(hasTestFailureEvidence(null)).toBe(false)
    expect(hasTestFailureEvidence(verification([]))).toBe(false)
    expect(hasTestFailureEvidence(verification([], 0))).toBe(false)
    expect(hasTestFailureEvidence(verification([], 2))).toBe(true)
    expect(hasTestFailureEvidence(verification([failure(1)], 0))).toBe(true)
    expect(hasTestFailureEvidence(verification([], null))).toBe(false)
  })

  it('formats a failure line with graceful degradation when fields are missing', () => {
    expect(formatFailureLine(failure(1))).toBe(
      'failing test 1 (tests/demo1.test.ts:11): expected 1 to pass',
    )
    expect(formatFailureLine(failure(2, { message: '' }))).toBe(
      'failing test 2 (tests/demo2.test.ts:12)',
    )
    expect(formatFailureLine(failure(3, { file: '' }))).toBe(
      'failing test 3 (line 13): expected 3 to pass',
    )
    expect(formatFailureLine(failure(4, { file: '', line: null }))).toBe(
      'failing test 4: expected 4 to pass',
    )
    expect(formatFailureLine(failure(5, { file: 'tests/a.test.ts', line: null }))).toBe(
      'failing test 5 (tests/a.test.ts): expected 5 to pass',
    )
  })
})

describe('buildFailureReworkNote', () => {
  it('returns empty without failed-test evidence', () => {
    expect(buildFailureReworkNote({ verification: null, labels: EN })).toBe('')
    expect(buildFailureReworkNote({ verification: verification([], 0), labels: EN })).toBe('')
  })

  it('lists failures, counts and the instruction in both languages', () => {
    const v = verification([failure(1), failure(2)], 2)
    const en = buildFailureReworkNote({ verification: v, labels: EN })
    expect(en).toContain('Fix the failing tests below:')
    expect(en).toContain('- failing test 1 (tests/demo1.test.ts:11): expected 1 to pass')
    expect(en).toContain('- failing test 2 (tests/demo2.test.ts:12): expected 2 to pass')
    expect(en).toMatch(/without disabling, skipping or deleting/)
    expect(en.endsWith(EN.instruction)).toBe(true)

    const zh = buildFailureReworkNote({ verification: v, labels: ZH })
    expect(zh).toContain('修复以下失败测试：')
    expect(zh).toContain('不得通过禁用、跳过或删除测试来修复')
    expect(zh.endsWith(ZH.instruction)).toBe(true)
  })

  it('builds a count-only draft when only tests.failed is present', () => {
    const note = buildFailureReworkNote({ verification: verification([], 4), labels: EN })
    expect(note).toContain('Fix the failing tests below:')
    expect(note).toContain('… +4 more failed tests')
    expect(note.endsWith(EN.instruction)).toBe(true)
  })

  it('caps listed failures at 10 and reports the omitted count', () => {
    const many = Array.from({ length: 12 }, (_, index) => failure(index))
    const note = buildFailureReworkNote({ verification: verification(many, 12), labels: EN })
    expect(REWORK_FAILURE_LIMIT).toBe(10)
    expect((note.match(/^- failing test/gm) ?? []).length).toBe(10)
    expect(note).toContain('… +2 more failed tests')
    expect(note.endsWith(EN.instruction)).toBe(true)
  })

  it('keeps the instruction and stays within 1200 chars when lines are too long', () => {
    const longFailures = Array.from({ length: 10 }, (_, index) =>
      failure(index, { message: 'x'.repeat(200) }),
    )
    const note = buildFailureReworkNote({ verification: verification(longFailures, 10), labels: ZH })
    expect(REWORK_NOTE_LIMIT).toBe(1200)
    expect(note.length).toBeLessThanOrEqual(1200)
    expect(note.endsWith(ZH.instruction)).toBe(true)
    expect(note).toContain('另有')
    expect(note).toContain('个失败测试')
  })

  it('honours a tiny limit without exceeding it', () => {
    const note = buildFailureReworkNote({
      verification: verification([failure(1)], 1),
      labels: { intro: 'Intro', instruction: 'Do not skip tests', more: (n) => `+${n}` },
      limit: 10,
    })
    expect(note.length).toBeLessThanOrEqual(10)
    expect(note).toBe('Do not sk…')
  })
})

describe('MCP governance / review translations', () => {
  it('has both languages for failure and rework keys', () => {
    const keys = [
      'review.failuresTitle',
      'review.failuresCount',
      'review.failureMore',
      'review.reworkIntro',
      'review.reworkInstruction',
      'review.reworkMore',
      'decisions.evidence.failures',
    ]
    for (const key of keys) {
      for (const lang of ['en', 'zh'] as const) {
        const value = messages[lang][key as keyof typeof messages.en]
        expect(value, `${lang}:${key}`).toBeTruthy()
        expect(value, `${lang}:${key}`).not.toBe(key)
      }
    }
    expect(messages.en['review.reworkInstruction' as keyof typeof messages.en]).toMatch(
      /without disabling, skipping or deleting/,
    )
    expect(messages.zh['review.reworkInstruction' as keyof typeof messages.en]).toContain(
      '不得通过禁用、跳过或删除测试来修复',
    )
  })
})
