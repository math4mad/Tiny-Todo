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

/** `bash` + `python -m pytest -q` → `bash · python -m pytest -q` (one line). */
export function toolLine(name: string, summary: string, max = 90): string {
  const detail = activityLine(summary || '', max - name.length - 3)
  return detail ? `${name} · ${detail}` : name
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
