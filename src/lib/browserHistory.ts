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

/** Persist the current scroll snapshot onto the active browser entry. */
export function saveBrowserScroll(): void {
  const state = browserHistoryState()
  if (!state || typeof window === 'undefined') return
  window.history.replaceState(
    { ...state, scroll: captureRouteScroll() },
    '',
    window.location.href,
  )
}
