/**
 * Stage 63 (P1-1/P1-2) — bridge between the in-app router history and the
 * browser's History API.
 *
 * Each browser entry we own carries `__todo` metadata: the router index it
 * mirrors, the canonical route key, the route we came from (`from`) and the
 * saved scroll positions for that entry (`scroll`). Browser Back/Forward moves
 * the cursor; the in-app Header buttons and overlay close hooks call the same
 * browser history so both share one stack.
 */
export interface RouteScrollPosition {
  key: string
  top: number
  left: number
}

export interface TodoHistoryState {
  __todo: true
  index: number
  key: string
  from: string | null
  scroll?: RouteScrollPosition[]
}

export function isTodoHistoryState(value: unknown): value is TodoHistoryState {
  if (!value || typeof value !== 'object') return false
  const state = value as Partial<TodoHistoryState>
  return state.__todo === true && Number.isInteger(state.index) && typeof state.key === 'string'
}

export function browserHistoryState(): TodoHistoryState | null {
  if (typeof window === 'undefined') return null
  return isTodoHistoryState(window.history.state) ? window.history.state : null
}

/** Move the shared browser stack back; false when the browser has no such entry. */
export function browserBack(): boolean {
  const state = browserHistoryState()
  if (!state || (state.index ?? 0) <= 0) return false
  window.history.back()
  return true
}

export function browserForward(): boolean {
  const state = browserHistoryState()
  if (!state) return false
  window.history.forward()
  return true
}

export function captureRouteScroll(): RouteScrollPosition[] {
  if (typeof document === 'undefined') return []
  const positions: RouteScrollPosition[] = []
  for (const element of document.querySelectorAll<HTMLElement>('[data-route-scroll]')) {
    const key = element.dataset.routeScroll || 'main'
    const top = Math.round(element.scrollTop)
    const left = Math.round(element.scrollLeft)
    if (top !== 0 || left !== 0) positions.push({ key, top, left })
  }
  return positions
}

function applyScroll(
  nodes: HTMLElement[],
  positions: RouteScrollPosition[] | undefined,
): void {
  const byKey = new Map((positions ?? []).map((position) => [position.key, position]))
  for (const element of nodes) {
    const key = element.dataset.routeScroll || 'main'
    const position = byKey.get(key)
    element.scrollTop = position?.top ?? 0
    element.scrollLeft = position?.left ?? 0
  }
}

/**
 * Restore the scroll positions saved on a history entry (or reset to the top
 * when it has none). Retries a couple of frames so a lazily-laid-out list has
 * grown before the offset is applied.
 */
export function restoreRouteScroll(
  positions: RouteScrollPosition[] | undefined,
  attempt = 0,
): void {
  if (typeof document === 'undefined') return
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-route-scroll]'))
  if (nodes.length === 0) {
    if (attempt < 3) {
      requestAnimationFrame(() => restoreRouteScroll(positions, attempt + 1))
    }
    return
  }
  applyScroll(nodes, positions)
  if (attempt < 2 && positions && positions.length > 0) {
    requestAnimationFrame(() => {
      const next = Array.from(document.querySelectorAll<HTMLElement>('[data-route-scroll]'))
      applyScroll(next, positions)
      requestAnimationFrame(() => {
        const settled = Array.from(document.querySelectorAll<HTMLElement>('[data-route-scroll]'))
        applyScroll(settled, positions)
      })
    })
  }
}

let historyWriteFailureLogged = false

function warnHistoryWriteFailure(method: string, error: unknown): void {
  if (historyWriteFailureLogged) return
  historyWriteFailureLogged = true
  console.warn(`todo: history.${method} failed:`, error)
}

/** Safe replaceState: WebKit throws SecurityError when a burst exceeds its rate limit. */
export function replaceHistoryState(state: unknown, url: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.history.replaceState(state, '', url)
    return true
  } catch (error) {
    warnHistoryWriteFailure('replaceState', error)
    return false
  }
}

/** Safe pushState: an uncaught SecurityError inside an effect would unmount the app. */
export function pushHistoryState(state: unknown, url: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.history.pushState(state, '', url)
    return true
  } catch (error) {
    warnHistoryWriteFailure('pushState', error)
    return false
  }
}

/** Persist the current scroll snapshot onto the active browser entry. */
let lastScrollWriteAt = 0
let pendingScrollTimer: ReturnType<typeof setTimeout> | null = null
const SCROLL_WRITE_INTERVAL_MS = 250

function sameScroll(
  a: RouteScrollPosition[] | undefined,
  b: RouteScrollPosition[] | undefined,
): boolean {
  if (!a || !b) return (a?.length ?? 0) === (b?.length ?? 0)
  if (a.length !== b.length) return false
  return a.every(
    (item, index) =>
      item.key === b[index].key &&
      item.top === b[index].top &&
      item.left === b[index].left,
  )
}

export function saveBrowserScroll(force = false): void {
  if (typeof window === 'undefined') return
  const state = browserHistoryState()
  if (!state) return
  const positions = captureRouteScroll()
  if (sameScroll(state.scroll, positions)) return

  const write = () => {
    const current = browserHistoryState()
    if (!current) return
    const latest = captureRouteScroll()
    if (sameScroll(current.scroll, latest)) return
    lastScrollWriteAt = Date.now()
    replaceHistoryState({ ...current, scroll: latest }, window.location.href)
  }

  const elapsed = Date.now() - lastScrollWriteAt
  if (force || elapsed >= SCROLL_WRITE_INTERVAL_MS) {
    if (pendingScrollTimer !== null) {
      clearTimeout(pendingScrollTimer)
      pendingScrollTimer = null
    }
    write()
    return
  }
  if (pendingScrollTimer !== null) return
  pendingScrollTimer = setTimeout(() => {
    pendingScrollTimer = null
    write()
  }, SCROLL_WRITE_INTERVAL_MS - elapsed)
}
