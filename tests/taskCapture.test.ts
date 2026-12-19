import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTURE_TITLE_LIMIT,
  CAPTURE_TRIGGER_LIMIT,
  splitCaptureInput,
} from '../src/shared/capture'
import {
  TASK_DRAFT_NOTES_LIMIT,
  TASK_DRAFT_TITLE_LIMIT,
  TASK_DRAFT_TOTAL_LIMIT,
  buildTaskAssistantDraft,
} from '../src/shared/taskDraft'
import { dayKey } from '../src/shared/dates'
import { requestAssistantDraft } from '../src/lib/assistantDraft'
import { parseCaptureInput } from '../src/lib/captureParse'
import { parseQuickAdd } from '../src/lib/tasks'
import { messages } from '../src/i18n/translations'

const EN_LABELS = { task: 'Task', title: 'Title', notes: 'Notes' }
const ZH_LABELS = { task: '任务', title: '标题', notes: '备注' }
const URI = 'tiny-todo://projects/tinytodo/tasks/task_1'

describe('splitCaptureInput', () => {
  it('returns an empty split for blank input', () => {
    expect(splitCaptureInput('')).toEqual({ title: '', notes: '', split: false })
    expect(splitCaptureInput('   \n\t\r\n  ')).toEqual({ title: '', notes: '', split: false })
  })

  it('keeps short single-line input as a title with empty notes', () => {
    expect(CAPTURE_TITLE_LIMIT).toBe(80)
    expect(CAPTURE_TRIGGER_LIMIT).toBe(80)
    const exact = 'a'.repeat(80)
    expect(splitCaptureInput(exact)).toEqual({ title: exact, notes: '', split: false })
    expect(splitCaptureInput('  Buy milk  ')).toEqual({
      title: 'Buy milk',
      notes: '',
      split: false,
    })
  })

  it('splits a single line over the trigger limit', () => {
    const long = 'a'.repeat(81)
    const split = splitCaptureInput(long)
    expect(split.split).toBe(true)
    expect(split.notes).toBe(long)
    expect(split.title).toBe(`${'a'.repeat(79)}…`)
    expect(split.title.length).toBeLessThanOrEqual(80)
  })

  it('splits multi-line input: first non-empty line as title, full normalized original as notes', () => {
    const raw = '第一行  \n  第二行 内容\n第三行'
    const split = splitCaptureInput(raw)
    expect(split.split).toBe(true)
    expect(split.title).toBe('第一行')
    expect(split.notes).toBe(raw.trim())
    expect(split.notes).toContain('\n')
  })

  it('normalizes CRLF and CR to LF and skips leading/subsequent blank lines for the title', () => {
    expect(splitCaptureInput('First\r\nSecond\rThird')).toEqual({
      title: 'First',
      notes: 'First\nSecond\nThird',
      split: true,
    })
    const raw = '\n\n  First   line  \n\n  second\r\n'
    const split = splitCaptureInput(raw)
    expect(split.title).toBe('First line')
    expect(split.notes).toBe('First   line  \n\n  second')
    expect(split.split).toBe(true)
  })

  it('truncates an overlong first line to 80 chars with an ellipsis and keeps the full notes', () => {
    const first = 'x'.repeat(120)
    const raw = `${first}\nbody line`
    const split = splitCaptureInput(raw)
    expect(split.title).toBe(`${'x'.repeat(79)}…`)
    expect(split.title.length).toBe(80)
    expect(split.notes).toBe(raw)
    expect(split.split).toBe(true)

    const spaced = `${'word '.repeat(20)}\nbody`
    const spacedSplit = splitCaptureInput(spaced)
    expect(spacedSplit.title.length).toBeLessThanOrEqual(80)
    expect(spacedSplit.title.endsWith('…')).toBe(true)
    expect(spacedSplit.title.endsWith(' …')).toBe(false)
  })

  it('parses quick-add metadata only from the short title and leaves notes untouched', () => {
    const raw = '明天 交报告 #Acme @planning !!!\n详细内容 @second #SecondLine'
    const split = splitCaptureInput(raw)
    expect(split.split).toBe(true)
    expect(split.title).toBe('明天 交报告 #Acme @planning !!!')
    expect(split.notes).toBe(raw)

    const parsed = parseQuickAdd(split.title, {
      projects: [{ id: 'proj_acme', title: 'Acme' } as never],
      tags: [],
    })
    expect(parsed.title).toBe('交报告')
    expect(parsed.projectId).toBe('proj_acme')
    expect(parsed.when).toBeTruthy()
    expect(parsed.priority).toBe(3)
    expect(parsed.newTags).toEqual(['planning'])

    const rawLong = `${'z'.repeat(100)} #Acme @tail`
    const longSplit = splitCaptureInput(rawLong)
    expect(longSplit.split).toBe(true)
    expect(longSplit.notes).toBe(rawLong)
    expect(longSplit.notes).toContain('#Acme @tail')
  })
})

describe('parseCaptureInput', () => {
  const projects = [{ id: 'proj_acme', key: 'acme', title: 'Acme' } as never]

  it('falls back to the first content line when the first line is metadata only', () => {
    const raw = '明天\n买牛奶'
    const { split, parsed } = parseCaptureInput(raw, { projects, tags: [] })
    expect(split.title).toBe('明天')
    expect(split.notes).toBe(raw)
    expect(parsed.title).toBe('买牛奶')
    expect(parsed.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
  })

  it('preserves project, tag and priority metadata from leading metadata lines', () => {
    const raw = '#Acme\n@planning\n!!\nWrite specs\nSecond line'
    const { split, parsed } = parseCaptureInput(raw, { projects, tags: [] })
    expect(split.notes).toBe(raw)
    expect(parsed.title).toBe('Write specs')
    expect(parsed.projectId).toBe('proj_acme')
    expect(parsed.newTags).toEqual(['planning'])
    expect(parsed.priority).toBe(2)
  })

  it('keeps the normal multi-line first-line title behavior', () => {
    const raw = '明天 交报告 #Acme\n详细内容\n- 列表项'
    const { parsed } = parseCaptureInput(raw, { projects, tags: [] })
    expect(parsed.title).toBe('交报告')
    expect(parsed.projectId).toBe('proj_acme')
    expect(parsed.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
  })

  it('bounds the fallback title to the capture title limit', () => {
    const long = 'a'.repeat(100)
    const { parsed } = parseCaptureInput(`明天\n${long}`, { projects, tags: [] })
    expect(parsed.title).toBe(`${'a'.repeat(79)}…`)
    expect(parsed.title.length).toBe(CAPTURE_TITLE_LIMIT)
    expect(parsed.when).toBe(dayKey(new Date(Date.now() + 86_400_000)))
  })

  it('leaves all-metadata input unresolved instead of inventing a title', () => {
    const { parsed } = parseCaptureInput('明天\n!!', { projects, tags: [] })
    expect(parsed.title).toBe('')
  })
})

describe('buildTaskAssistantDraft', () => {
  it('formats en and zh drafts with only URI, title and notes', () => {
    const en = buildTaskAssistantDraft({
      uri: URI,
      title: 'Fix login',
      notes: 'Line one\nLine two',
      labels: EN_LABELS,
    })
    expect(en).toBe(
      `Task:${URI}\nTitle:Fix login\nNotes:Line one\nLine two`,
    )
    const zh = buildTaskAssistantDraft({
      uri: URI,
      title: '修登录',
      notes: '第一行\n第二行',
      labels: ZH_LABELS,
    })
    expect(zh).toBe(`任务：${URI}\n标题：修登录\n备注：第一行\n第二行`)
  })

  it('omits the notes line when notes are blank', () => {
    expect(
      buildTaskAssistantDraft({
        uri: URI,
        title: 'Buy milk',
        notes: '   \n ',
        labels: EN_LABELS,
      }),
    ).toBe(`Task:${URI}\nTitle:Buy milk`)
  })

  it('bounds title, notes and total length', () => {
    expect(TASK_DRAFT_TITLE_LIMIT).toBe(120)
    expect(TASK_DRAFT_NOTES_LIMIT).toBe(300)
    expect(TASK_DRAFT_TOTAL_LIMIT).toBe(800)

    const draft = buildTaskAssistantDraft({
      uri: URI,
      title: 't'.repeat(200),
      notes: 'n'.repeat(400),
      labels: EN_LABELS,
    })
    const [taskLine, titleLine, notesLine] = draft.split('\n')
    expect(taskLine).toBe(`Task:${URI}`)
    expect(titleLine.length).toBeLessThanOrEqual(120 + 'Title:'.length)
    expect(titleLine.startsWith('Title:')).toBe(true)
    expect(titleLine.endsWith('…')).toBe(true)
    expect(notesLine.length).toBeLessThanOrEqual(300 + 'Notes:'.length)
    expect(notesLine.startsWith('Notes:')).toBe(true)
    expect(notesLine.endsWith('…')).toBe(true)
    expect(draft).not.toContain('checklist')
    expect(draft).not.toContain('review')
    expect(draft).not.toContain('tags')

    const hugeUri = `tiny-todo://${'u'.repeat(1000)}`
    const huge = buildTaskAssistantDraft({
      uri: hugeUri,
      title: 'A title',
      notes: 'Some notes',
      labels: EN_LABELS,
    })
    expect(huge.length).toBeLessThanOrEqual(800)
  })
})

describe('capture i18n and assistant draft event', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('adds non-empty en/zh labels for Send to pi and the draft format', () => {
    const keys = [
      'task.sendToPi',
      'assistant.draft.task',
      'assistant.draft.title',
      'assistant.draft.notes',
    ] as const
    for (const lang of ['en', 'zh'] as const) {
      for (const key of keys) {
        expect(messages[lang][key], `${lang} ${key}`).toBeTruthy()
      }
    }
    expect(messages.en['task.sendToPi']).toBe('Send to pi')
    expect(messages.zh['task.sendToPi']).toBe('发给 pi')
    expect(messages.en['assistant.draft.task']).toBe('Task')
    expect(messages.zh['assistant.draft.task']).toBe('任务')
    expect(messages.en['assistant.draft.title']).toBe('Title')
    expect(messages.zh['assistant.draft.title']).toBe('标题')
    expect(messages.en['assistant.draft.notes']).toBe('Notes')
    expect(messages.zh['assistant.draft.notes']).toBe('备注')
  })

  it('requestAssistantDraft only dispatches todo:assistant-draft with the text', () => {
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    requestAssistantDraft('hello draft')
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent
    expect(event.type).toBe('todo:assistant-draft')
    expect(event.detail).toBe('hello draft')
  })
})
