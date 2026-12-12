// Stage 44 — what a board card says while the autopilot works on it.
//
// The old feedback was one "Queued" chip and a toast at the bottom of the
// window: from across the board you could not tell *who* was working, for how
// long, or what it was doing. These helpers turn the runtime mirrors
// (`ui.autopilotLive` / `ui.autopilotFailures`) into one short line per card,
// and stay pure so they can be tested without a store.

/** `92s` → `"1:32"`, `3_600_000` → `"1:00:00"`. Never negative. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const tail = `${String(minutes).padStart(hours > 0 ? 2 : 1, '0')}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${tail}` : tail
}

/**
 * The streamed answer is a whole paragraph; the card has room for one line.
 * Prefer the last non-empty line, then hard-cut it — a card is not a log.
 */
export function activityLine(text: string, max = 90): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const last = lines.length > 0 ? lines[lines.length - 1] : ''
  const flat = last.replace(/\s+/g, ' ')
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/**
 * A queued card says which place in line it holds: `1` for the next one.
 * Unknown ids mean the mirror and the queue disagree — say nothing.
 */
export function queuePosition(queue: string[] | undefined, taskId: string): number | null {
  if (!queue) return null
  const index = queue.indexOf(taskId)
  return index < 0 ? null : index + 1
}

/**
 * Stage 46 — can this card be handed to the dock? The binding decides: a project
 * with no autopilot would drop the card into Doing and start nothing, which
 * looks like the gesture failed.
 */
export function dockDropPlan(input: {
  stage: string
  hasBinding: boolean
}): 'start' | 'already' | 'refuse' {
  if (!input.hasBinding) return 'refuse'
  return input.stage === 'doing' ? 'already' : 'start'
}

/**
 * Stage 46 — which project a one-line hand-over lands in: the card being worked
 * on, then the card just finished, then the project that is open, then the only
 * bound one. Guessing wrong starts a real run in the wrong repo, so the order
 * matters and an ambiguous case refuses instead of guessing.
 */
export function handOverProject(input: {
  liveProjectId: string | null
  bubbleProjectId: string | null
  viewProjectId: string | null
  bound: string[]
}): string | null {
  const usable = (id: string | null | undefined): id is string =>
    Boolean(id) && input.bound.includes(id as string)
  if (usable(input.liveProjectId)) return input.liveProjectId
  if (usable(input.bubbleProjectId)) return input.bubbleProjectId
  if (usable(input.viewProjectId)) return input.viewProjectId
  return input.bound.length === 1 ? input.bound[0] : null
}

/**
 * The failure line only belongs to a card that is still in Doing and has not
 * been handed in: once it is accepted or moved, the error is history.
 */
export function failureForCard(input: {
  stage: string
  reviewAt: string | null
  failure: string | null | undefined
}): string | null {
  if (input.stage !== 'doing' || input.reviewAt) return null
  const text = activityLine(input.failure ?? '', 120)
  return text || null
}

/**
 * Stage 49 — the dock's agent panel has three reasons to be open (hover, a pin,
 * the ⌘J input) and one to stay shut. A click on the icon used to flip only the
 * pin, so with the pointer still on the icon (or the input open) the panel
 * looked like it could never be closed. `closed` is that third state: the
 * click shut it, and hover must wait for the pointer to leave before it counts
 * again.
 */
export interface DockPanelState {
  hovered: boolean
  pinned: boolean
  inputOpen: boolean
  closed: boolean
}

export function dockPanelOpen(state: DockPanelState): boolean {
  // ⌘J / the context menu always wins: an explicit ask is not a hover to suppress.
  if (state.inputOpen) return true
  if (state.closed) return false
  return state.hovered || state.pinned
}

/**
 * One click on the icon: pin an open panel that only hover was holding up, and
 * shut a pinned / ⌘J one — even while the pointer is still on the icon, which
 * is why the old `pinned = !pinned` looked like it could never be closed.
 */
export function dockPanelClick(state: DockPanelState): DockPanelState {
  if (state.pinned || state.inputOpen) {
    return { ...state, pinned: false, inputOpen: false, closed: true }
  }
  return { ...state, closed: false, pinned: true }
}
