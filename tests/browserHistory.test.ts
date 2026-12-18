import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function installWindow(initialScroll?: { key: string; top: number; left: number }[]) {
  const node = { dataset: { routeScroll: 'main' }, scrollTop: 0, scrollLeft: 0 }
  const history: {
    state: unknown
    replaceState: ReturnType<typeof vi.fn>
    pushState: ReturnType<typeof vi.fn>
  } = {
    state: { __todo: true, index: 0, key: 'view:today', from: null, scroll: initialScroll },
    replaceState: vi.fn(),
    pushState: vi.fn(),
  }
  history.replaceState.mockImplementation((next: unknown) => {
    history.state = next
  })
  history.pushState.mockImplementation((next: unknown) => {
    history.state = next
  })
  vi.stubGlobal('document', { querySelectorAll: () => [node] })
  vi.stubGlobal('window', {
    history,
    location: { href: 'http://127.0.0.1:5173/#/today' },
  })
  return { node, history }
}

describe('browser history writes', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-18T10:00:00.000Z'))
    vi.resetModules()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('skips replaceState when the saved scroll snapshot is unchanged', async () => {
    const { history } = installWindow([{ key: 'main', top: 120, left: 0 }])
    const { saveBrowserScroll } = await import('../src/lib/browserHistory')
    const node = (document.querySelectorAll as unknown as () => { scrollTop: number }[])()[0]
    node.scrollTop = 120
    saveBrowserScroll()
    expect(history.replaceState).not.toHaveBeenCalled()
  })

  it('throttles scroll saves so a burst stays far below WebKit 100/10s limit', async () => {
    const { node, history } = installWindow()
    const { saveBrowserScroll } = await import('../src/lib/browserHistory')
    let top = 10
    node.scrollTop = top
    saveBrowserScroll()
    expect(history.replaceState).toHaveBeenCalledTimes(1)

    for (let frame = 0; frame < 100; frame += 1) {
      top += 10
      node.scrollTop = top
      saveBrowserScroll()
      vi.advanceTimersByTime(16)
    }
    expect(history.replaceState.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(history.replaceState.mock.calls.length).toBeLessThanOrEqual(10)

    // Trailing save fires after scrolling stops.
    vi.advanceTimersByTime(300)
    const state = history.state as { scroll?: { key: string; top: number; left: number }[] }
    expect(state.scroll?.[0].top).toBe(top)
  })

  it('force-saves on pagehide without waiting for the throttle window', async () => {
    const { node, history } = installWindow()
    const { saveBrowserScroll } = await import('../src/lib/browserHistory')
    node.scrollTop = 10
    saveBrowserScroll()
    node.scrollTop = 90
    saveBrowserScroll(true)
    expect(history.replaceState).toHaveBeenCalledTimes(2)
    const state = history.state as { scroll?: { key: string; top: number; left: number }[] }
    expect(state.scroll?.[0].top).toBe(90)
  })

  it('never throws when the browser rejects a history write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { history } = installWindow()
    history.replaceState.mockImplementation(() => {
      throw new Error('SecurityError: replaceState rate limit')
    })
    history.pushState.mockImplementation(() => {
      throw new Error('SecurityError: pushState rate limit')
    })
    const { pushHistoryState, replaceHistoryState } = await import('../src/lib/browserHistory')
    expect(replaceHistoryState({}, '#/today')).toBe(false)
    expect(pushHistoryState({}, '#/today')).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
