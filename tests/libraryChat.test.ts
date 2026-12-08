import { describe, expect, it } from 'vitest'
import { mergeLibraries, normalizeChatMessage, normalizeLibrary } from '../src/shared/library'

const now = Date.now()
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString()

const msg = (overrides: Record<string, unknown> = {}) => ({
  id: 'chat_a',
  taskId: 'task_1',
  sender: 'user',
  content: 'hi',
  createdAt: iso(-2000),
  updatedAt: iso(-2000),
  deletedAt: null,
  ...overrides,
})

describe('chat messages', () => {
  it('normalizes a message and drops rows with no to-do', () => {
    expect(normalizeChatMessage(msg())).toMatchObject({ sender: 'user', agentId: null })
    expect(normalizeChatMessage(msg({ sender: 'bogus' })).sender).toBe('user')

    const library = normalizeLibrary({
      chatMessages: [msg(), msg({ id: 'orphan', taskId: '' })],
    })
    expect(library.chatMessages.map((message) => message.id)).toEqual(['chat_a'])
  })

  it('merges two devices into one thread, oldest first', () => {
    const base = normalizeLibrary({ chatMessages: [msg()] })
    const incoming = normalizeLibrary({
      chatMessages: [
        msg({ id: 'chat_b', content: 'later', createdAt: iso(-1000), updatedAt: iso(-1000) }),
      ],
    })

    const merged = mergeLibraries(base, incoming)
    expect(merged.chatMessages.map((message) => message.id)).toEqual(['chat_a', 'chat_b'])
    expect(merged.chatMessages[1].content).toBe('later')
  })

  it('lets a newer edit win and keeps a tombstone deletion', () => {
    const base = normalizeLibrary({ chatMessages: [msg()] })
    const edited = normalizeLibrary({
      chatMessages: [
        msg({ content: 'edited', updatedAt: iso(), deletedAt: iso() }),
      ],
    })

    // Tombstones survive the merge for 60 days so the other device deletes
    // too; the UI filters `deletedAt` out.
    const merged = mergeLibraries(base, edited)
    expect(merged.chatMessages).toHaveLength(1)
    expect(merged.chatMessages[0]).toMatchObject({ content: 'edited' })
    expect(merged.chatMessages[0].deletedAt).toBeTruthy()
  })
})
