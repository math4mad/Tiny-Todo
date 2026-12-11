/**
 * The plumbing every stdio transport in the backend shares — and nothing more.
 *
 * The protocols stay apart on purpose (Stage 40): `pi` speaks its own record
 * stream, `opencode` speaks ACP JSON-RPC, and the ChatRoom child is just log
 * text. What they *do* share is how bytes become lines and how a JSON object
 * gets written back, so that part lives here once.
 */

const encoder = new TextEncoder()

/**
 * Read a byte stream as newline-delimited lines (LF or CRLF), handing each
 * complete line to `onLine` and flushing a trailing fragment at EOF.
 *
 * The reader is drained in the background; a closed pipe ends the loop instead
 * of throwing at the caller.
 */
export function readLines(
  stream: ReadableStream<Uint8Array> | Pick<ReadableStream<Uint8Array>, 'getReader'> | null,
  onLine: (line: string) => void,
): void {
  if (!stream) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true })
        const parts = pending.split('\n')
        pending = parts.pop() ?? ''
        for (const line of parts) {
          const clean = line.endsWith('\r') ? line.slice(0, -1) : line
          if (clean.trim()) onLine(clean)
        }
      }
      if (pending.trim()) onLine(pending.trim())
    } catch {
      // the process went away; whoever waits on it reports that
    }
  })()
}

/** Read a byte stream as raw decoded chunks (used for a child's log tail). */
export function readChunks(
  stream: Pick<ReadableStream<Uint8Array>, 'getReader'> | null,
  sink: (chunk: string) => void,
): void {
  if (!stream) return
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) sink(decoder.decode(value))
      }
    } catch {
      // the child closed its pipe
    }
  })()
}

/**
 * Writes JSON records to a child's stdin, one per line, one at a time.
 *
 * The ordering guarantee is the point: both seat protocols interleave prompts
 * and control records on the same pipe, and a second write must not overtake
 * the first. A closed pipe drops the writer so the next run re-acquires one
 * instead of failing forever.
 */
export class JsonLineWriter {
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private readonly stream: WritableStream<Uint8Array> | null

  constructor(stream: WritableStream<Uint8Array> | null | undefined) {
    this.stream = stream ?? null
  }

  /** Queue one record; the returned promise settles when it is flushed. */
  write(payload: unknown): Promise<void> {
    this.queue = this.queue
      .then(async () => {
        if (!this.stream) return
        if (!this.writer) this.writer = this.stream.getWriter()
        await this.writer.write(encoder.encode(`${JSON.stringify(payload)}\n`))
      })
      .catch(() => {
        // the pipe closed: drop the writer so the next run re-acquires one
        try {
          this.writer?.releaseLock()
        } catch {
          // already released
        }
        this.writer = null
      })
    return this.queue as Promise<void>
  }
}
