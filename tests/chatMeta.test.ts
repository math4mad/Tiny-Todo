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
})
