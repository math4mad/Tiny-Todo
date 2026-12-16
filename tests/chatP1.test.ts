import { describe, expect, it } from 'vitest'
import { normalizeChatMessage, mergeLibraries, normalizeLibrary } from '../src/shared/library'
import {
  buildChatQuotePromptBlock,
  chatQuoteKey,
  normalizeChatQuote,
  normalizeChatQuotes,
} from '../src/shared/chatQuote'
import {
  buildChatAttachmentsPromptBlock,
  formatAttachmentSize,
  makeFileAttachment,
  makeTextAttachment,
  normalizeChatAttachments,
} from '../src/shared/chatAttachments'
import { normalizeChatTimeline } from '../src/shared/chatTimeline'
import {
  normalizeChatStash,
  pushChatStash,
  type ChatStashItem,
} from '../src/shared/chatStash'
import {
  matchChatSlashCommands,
  resolveChatSlashCommand,
  stepPromptHistory,
} from '../src/shared/chatCommands'
import { makeQueuedChatItem } from '../src/shared/chatQueue'
import { sendChatToAgents } from '../backend/mcp'

const iso = '2026-12-16T00:00:00.000Z'

function message(meta: Record<string, unknown> | null) {
  return normalizeChatMessage({
    id: 'chat_1',
    taskId: 'task_1',
    sender: 'user',
    content: '看这里',
    meta,
    createdAt: iso,
    updatedAt: iso,
    deletedAt: null,
  })
}

describe('chat P1 — quotes', () => {
  it('normalizes quotes, dedupes and builds a prompt block with annotations', () => {
    const quote = normalizeChatQuote({
      messageId: 'chat_a',
      text: '  第一行\n  第二行  ',
      comment: '  重点  ',
    })
    expect(quote).toEqual({
      messageId: 'chat_a',
      text: '第一行\n第二行',
      comment: '重点',
    })
    if (!quote) throw new Error('expected quote')
    expect(chatQuoteKey(quote)).toBe('chat_a:第一行\n第二行')

    const quotes = normalizeChatQuotes([
      quote,
      { ...quote },
      { messageId: '', text: 'drop' },
      { messageId: 'chat_b', text: '另一段' },
    ])
    expect(quotes).toHaveLength(2)
    const block = buildChatQuotePromptBlock(quotes)
    expect(block).toContain('“第一行\n第二行”')
    expect(block).toContain('来源消息：chat_a')
    expect(block).toContain('批注：重点')
    expect(block).toContain('另一段')
    expect(buildChatQuotePromptBlock([])).toBe('')
  })

  it('persists quotes on message meta through normalize/merge', () => {
    const meta = {
      quotes: [{ messageId: 'chat_a', text: '引用片段', comment: '批注' }],
    }
    const normalized = message(meta)
    expect(normalized.meta?.quotes).toEqual([
      { messageId: 'chat_a', text: '引用片段', comment: '批注' },
    ])
    const merged = mergeLibraries(normalizeLibrary({ chatMessages: [normalized] }), normalizeLibrary({}))
    expect(merged.chatMessages[0].meta?.quotes).toHaveLength(1)
  })
})

describe('chat P1 — attachments & timeline', () => {
  it('keeps text content capped and drops binary payloads', () => {
    const text = makeTextAttachment('notes.md', 'hello world')
    const file = makeFileAttachment({ name: 'diagram.png', size: 2048 })
    expect(text.kind).toBe('text')
    expect(text.content).toBe('hello world')
    expect(file.kind).toBe('file')
    expect(formatAttachmentSize(file.size)).toBe('2.0 KB')

    const normalized = normalizeChatAttachments([
      text,
      { ...file, content: 'should be ignored' },
      { ...file, id: text.id },
      { id: '', name: 'bad' },
    ])
    expect(normalized).toHaveLength(2)
    expect(normalized?.[1].content).toBeUndefined()

    const block = buildChatAttachmentsPromptBlock(normalized)
    expect(block).toContain('### 附件：notes.md')
    expect(block).toContain('hello world')
    expect(block).toContain('### 附件：diagram.png')
    expect(buildChatAttachmentsPromptBlock([])).toBe('')
  })

  it('normalizes tool / permission timeline and persists it on the message', () => {
    const timeline = normalizeChatTimeline([
      { kind: 'tool', name: 'bash', status: 'start', summary: 'ls' },
      { kind: 'tool', name: 'bash', status: 'end', summary: 'ls' },
      { kind: 'permission', requestId: 'req_1', title: 'Allow bash?', message: 'rm -rf build', decision: 'allow' },
      { kind: 'permission', title: 'Pending approval' },
      { kind: 'tool', name: '', status: 'start' },
    ])
    expect(timeline).toHaveLength(4)
    expect(timeline?.[2]).toMatchObject({ kind: 'permission', decision: 'allow' })
    expect(timeline?.[3]).toEqual({ kind: 'permission', title: 'Pending approval', message: '' })

    const normalized = message({
      timeline,
      attachments: [makeTextAttachment('ctx.txt', 'abc')],
    })
    expect(normalized.meta?.timeline).toHaveLength(4)
    expect(normalized.meta?.attachments).toHaveLength(1)
    expect(message({ timeline: [] })?.meta).toBeNull()
  })
})

describe('chat P1 — stash, slash commands, queue', () => {
  it('normalizes stash items and keeps only valid ones', () => {
    const item: ChatStashItem = {
      text: '草稿',
      quotes: [{ messageId: 'chat_a', text: '引用' }],
      attachments: [makeTextAttachment('a.txt', 'x')],
      at: 123,
    }
    const items = pushChatStash([], item)
    expect(items).toHaveLength(1)
    expect(normalizeChatStash([...items, { text: '   ' }, null])).toHaveLength(1)
    expect(pushChatStash([], { text: '', at: 1 })).toEqual([])
  })

  it('matches slash commands, resolves localized prompts and walks history', () => {
    expect(matchChatSlashCommands('/su')).toEqual(['summary'])
    expect(matchChatSlashCommands('/')).toEqual(['summary', 'next', 'risks'])
    expect(matchChatSlashCommands('hello /su')).toEqual([])
    expect(matchChatSlashCommands('/unknown')).toEqual([])
    expect(resolveChatSlashCommand('/summary', 'en')).toContain('Summarise')
    expect(resolveChatSlashCommand('/summary', 'zh')).toContain('总结')
    expect(resolveChatSlashCommand('/next', 'en')).toBeTruthy()
    expect(resolveChatSlashCommand('/risks', 'zh')).toBeTruthy()
    expect(resolveChatSlashCommand('/nope', 'en')).toBeNull()

    const history = ['first', 'second']
    expect(stepPromptHistory([], null, 'up')).toEqual({ index: null, value: null })
    const up1 = stepPromptHistory(history, null, 'up')
    expect(up1).toEqual({ index: 1, value: 'second' })
    const up2 = stepPromptHistory(history, up1.index, 'up')
    expect(up2).toEqual({ index: 0, value: 'first' })
    expect(stepPromptHistory(history, 0, 'up')).toEqual({ index: 0, value: 'first' })
    expect(stepPromptHistory(history, 0, 'down')).toEqual({ index: 1, value: 'second' })
    expect(stepPromptHistory(history, 1, 'down')).toEqual({ index: null, value: '' })
    expect(stepPromptHistory(history, null, 'down')).toEqual({ index: null, value: null })
  })

  it('builds queued items with their pending context', () => {
    const queued = makeQueuedChatItem({
      text: '下一条',
      contextRefs: [{ kind: 'task', id: 'task_1' }],
      quotes: [{ messageId: 'chat_a', text: '引用' }],
      attachments: [makeTextAttachment('a.txt', 'x')],
    })
    expect(queued.id).toMatch(/^queued_/)
    expect(queued.contextRefs).toHaveLength(1)
    expect(queued.quotes).toHaveLength(1)
    expect(queued.attachments).toHaveLength(1)
  })
})

describe('chat P1 — backend prompt injection & side chat', () => {
  it('injects quotes/attachments and keeps ephemeral replies out of the library', async () => {
    let library = normalizeLibrary({
      projects: [{ id: 'proj_1', title: 'Tiny Todo' }],
      tasks: [{ id: 'task_1', title: 'Ship it', status: 'open', stage: 'todo', projectId: 'proj_1' }],
    })
    const store = {
      read: async () => library,
      write: async (mutate: (value: typeof library) => typeof library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    let seenPrompt = ''
    const result = await sendChatToAgents({
      store,
      dispatch: async (params) => {
        seenPrompt = params.prompt ?? ''
        return {
          runs: [
            {
              id: 'run_side',
              agentId: 'owly',
              agentName: 'Owly',
              status: 'ok',
              output: '侧聊回答',
              finishedAt: iso,
            },
          ],
          skipped: [],
        }
      },
      taskId: 'task_1',
      text: '看看这段',
      quotes: [{ messageId: 'chat_a', text: '被引用的回答', comment: '重点' }],
      attachments: [{ id: 'att_1', name: 'notes.txt', kind: 'text', size: 5, content: 'hello' }],
      ephemeral: true,
    })

    expect(seenPrompt).toContain('用户引用的对话片段')
    expect(seenPrompt).toContain('被引用的回答')
    expect(seenPrompt).toContain('批注：重点')
    expect(seenPrompt).toContain('### 附件：notes.txt')
    expect(seenPrompt).toContain('hello')
    expect(result.replies[0]).toMatchObject({ content: '侧聊回答' })
    // 临时侧聊不写回主线程库。
    expect(library.chatMessages).toHaveLength(0)
  })
})
