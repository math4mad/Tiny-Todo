import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ASSISTANT_HOTKEY,
  formatHotkey,
  normalizeHotkey,
  resolveAssistantHotkey,
} from '../src/shared/hotkey'
import {
  ASSISTANT_HOTKEY_ID,
  assistantHotkeyStatus,
  onAssistantHotkey,
  refreshAssistantHotkey,
  shutdownAssistantHotkey,
} from '../backend/hotkey'

describe('P2-1 hotkey helpers', () => {
  it('normalizes aliases and modifier order', () => {
    expect(normalizeHotkey('option + space')).toBe('alt+space')
    expect(normalizeHotkey('shift+cmd+k')).toBe('cmd+shift+k')
    expect(normalizeHotkey('CONTROL+ALT+Space')).toBe('ctrl+alt+space')
    expect(normalizeHotkey('cmd+shift+f12')).toBe('cmd+shift+f12')
  })

  it('rejects missing modifiers, invalid keys and reserved ⌘Space', () => {
    expect(normalizeHotkey('space')).toBeNull()
    expect(normalizeHotkey('alt+banana')).toBeNull()
    expect(normalizeHotkey('cmd+space')).toBeNull()
    expect(normalizeHotkey(null)).toBeNull()
    expect(resolveAssistantHotkey('cmd+space')).toBe(DEFAULT_ASSISTANT_HOTKEY)
    expect(resolveAssistantHotkey('alt+shift+space')).toBe('alt+shift+space')
  })

  it('formats for macOS and other platforms', () => {
    expect(formatHotkey('cmd+shift+space', 'mac')).toBe('⌘⇧Space')
    expect(formatHotkey('alt+space', 'mac')).toBe('⌥Space')
    expect(formatHotkey('alt+space', 'other')).toBe('Alt+Space')
    expect(formatHotkey('ctrl+alt+k', 'other')).toBe('Ctrl+Alt+K')
  })
})

function makeApp(overrides: Partial<{ register: (id: string, combo: string) => Promise<boolean> }> = {}) {
  const events: { event: string; data: unknown }[] = []
  const calls = { register: [] as string[], unregister: [] as string[], show: 0 }
  const app = {
    store: {
      get: async () => ({ hotkey: 'alt+space', hotkeyEnabled: true, enabled: true }),
      set: async () => true,
    },
    hotkey: {
      register: async (id: string, combo: string) => {
        calls.register.push(`${id}:${combo}`)
        return overrides.register ? overrides.register(id, combo) : true
      },
      unregister: (id: string) => {
        calls.unregister.push(id)
      },
    },
    show: () => {
      calls.show += 1
    },
    window: () => ({ show: () => undefined }),
    push: (event: string, data: unknown) => events.push({ event, data }),
  }
  return { app: app as unknown as TinyApp, events, calls }
}

describe('P2-1 backend hotkey', () => {
  it('registers the saved combo and wakes the window on press', async () => {
    const { app, events, calls } = makeApp()
    const status = await refreshAssistantHotkey(app)
    expect(status).toEqual({ enabled: true, combo: 'alt+space', registered: true, reason: '' })
    expect(calls.register).toEqual([`${ASSISTANT_HOTKEY_ID}:alt+space`])

    onAssistantHotkey('other-id', app)
    expect(events).toHaveLength(0)
    onAssistantHotkey(ASSISTANT_HOTKEY_ID, app)
    expect(calls.show).toBe(1)
    expect(events).toEqual([{ event: 'assistant:open', data: { source: 'hotkey' } }])
  })

  it('reports a conflict when the OS refuses the combo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { app } = makeApp({ register: async () => false })
    const status = await refreshAssistantHotkey(app)
    expect(status).toMatchObject({ enabled: true, registered: false, reason: 'conflict' })
    expect(assistantHotkeyStatus()).toEqual(status)
  })

  it('unregisters when disabled and on quit', async () => {
    const { app, calls } = makeApp()
    await refreshAssistantHotkey(app)
    calls.register = []
    app.store.get = async () => ({ hotkey: 'alt+space', hotkeyEnabled: false, enabled: true })
    const status = await refreshAssistantHotkey(app)
    expect(status).toMatchObject({ enabled: false, registered: false, reason: 'disabled' })
    expect(calls.register).toHaveLength(0)
    expect(calls.unregister.length).toBeGreaterThan(0)
    shutdownAssistantHotkey(app)
    expect(assistantHotkeyStatus().registered).toBe(false)
  })
})
