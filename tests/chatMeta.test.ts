import { describe, expect, it } from 'vitest'
import { normalizeChatMessage, mergeLibraries, normalizeLibrary } from '../src/shared/library'

const message = (meta: unknown) =>
  normalizeChatMessage({ id: 'chat_1', projectId: 'p1', sender: 'agent', agentName: 'pi', content: 'ok', meta })

describe('chat message meta', () => {
  it('keeps the seat fields a reply carries', () => {
    const parsed = message({ seat: 'pi', sessionId: '01a25ee2-b774' })
    expect(parsed.meta).toEqual({ seat: 'pi', sessionId: '01a25ee2-b774' })
  })

  it('still keeps the older fields, and mixes with the new ones', () => {
    expect(message({ runId: 'r1' })?.meta).toEqual({ runId: 'r1' })
    expect(message({ runId: 'r1', seat: 'opencode' })?.meta).toEqual({ runId: 'r1', seat: 'opencode' })
  })

  it('is null when there is nothing to keep', () => {
    expect(message(null)?.meta).toBeNull()
    expect(message({})?.meta).toBeNull()
  })

  it('survives a library round trip (save → normalize → merge)', () => {
    const library = normalizeLibrary({
      version: 12,
      chatMessages: [
        { id: 'chat_1', projectId: 'p1', sender: 'agent', content: 'ok', meta: { seat: 'pi', sessionId: 's1' } },
      ],
    })
    expect(library.chatMessages[0].meta).toEqual({ seat: 'pi', sessionId: 's1' })
    const merged = mergeLibraries(library, library)
    expect(merged.chatMessages[0].meta).toEqual({ seat: 'pi', sessionId: 's1' })
  })

  it('keeps and cleans contextRefs (P0 structured context chips)', () => {
    const parsed = message({
      contextRefs: [
        { kind: 'task', id: 'task_1', label: 'Ship chat', uri: 'tiny-todo://tasks/task_1' },
        { kind: 'task', id: 'task_1', label: 'duplicate' },
        { kind: 'proposal', id: 'proposal_1' },
        { kind: 'bogus', id: 'x' },
      ],
    })
    expect(parsed.meta).toEqual({
      contextRefs: [
        { kind: 'task', id: 'task_1', label: 'Ship chat', uri: 'tiny-todo://tasks/task_1' },
        { kind: 'proposal', id: 'proposal_1' },
      ],
    })
    expect(message({ contextRefs: [] })?.meta).toBeNull()
    expect(message({ contextRefs: [{ kind: 'task', id: '' }] })?.meta).toBeNull()

    const library = normalizeLibrary({
      version: 12,
      chatMessages: [
        {
          id: 'chat_ctx',
          projectId: 'p1',
          sender: 'user',
          content: 'look at this',
          meta: { contextRefs: [{ kind: 'memo', id: 'memo_1', label: 'Notes' }] },
        },
      ],
    })
    expect(library.chatMessages[0].meta?.contextRefs).toEqual([
      { kind: 'memo', id: 'memo_1', label: 'Notes' },
    ])
    // Merging the same library keeps the references intact.
    expect(mergeLibraries(library, library).chatMessages[0].meta?.contextRefs).toEqual([
      { kind: 'memo', id: 'memo_1', label: 'Notes' },
    ])
  })
})
