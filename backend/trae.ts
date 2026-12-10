/**
 * Stage 26 — hand a board card to TRAECLI ("@Trae").
 *
 * `traecli exec --json` runs the Trae coding agent non-interactively and
 * writes one JSON event per line. We only need three things from that stream:
 * the thread id, the final `agent_message` items, and any `error` items.
 *
 * The binary is resolved from `TRAECLI_BIN` first, then `~/.local/bin/traecli`
 * (where the official installer puts it). GUI apps start with a short PATH, so
 * the spawn also prepends that directory.
 */
import type { Project, Task } from '../src/shared/types'

export interface TraeUsage {
  inputTokens: number
  outputTokens: number
}

export interface TraeJsonlSummary {
  threadId: string | null
  messages: string[]
  errors: string[]
  usage: TraeUsage | null
}

interface TraeEvent {
  type?: unknown
  thread_id?: unknown
  item?: { type?: unknown; text?: unknown; message?: unknown }
  usage?: { input_tokens?: unknown; output_tokens?: unknown }
}

/** Collect the parts of the JSONL stream the app shows on a to-do. */
export function parseTraeJsonl(stdout: string): TraeJsonlSummary {
  const summary: TraeJsonlSummary = { threadId: null, messages: [], errors: [], usage: null }
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    if (!line || line[0] !== '{') continue
    let event: TraeEvent
    try {
      event = JSON.parse(line) as TraeEvent
    } catch {
      continue
    }
    if (event.type === 'thread.started' && typeof event.thread_id === 'string') {
      summary.threadId = event.thread_id
    } else if (event.type === 'item.completed' && event.item) {
      const item = event.item
      if (item.type === 'agent_message' && typeof item.text === 'string' && item.text.trim()) {
        summary.messages.push(item.text.trim())
      } else if (item.type === 'error' && typeof item.message === 'string') {
        summary.errors.push(item.message)
      }
    } else if (event.type === 'turn.completed' && event.usage) {
      summary.usage = {
        inputTokens: Number(event.usage.input_tokens) || 0,
        outputTokens: Number(event.usage.output_tokens) || 0,
      }
    }
  }
  return summary
}

/**
 * The prompt the CLI receives. It carries the to-do itself (title, notes,
 * checklist) plus the repo to work in, and ends with the guardrails we want
 * from a background run: small diff, tests, no commit.
 */
export function buildTraePrompt(input: {
  task: Task
  project: Project | null
  uri: string
  cwd: string
}): string {
  const { task, project, uri, cwd } = input
  const checklist = task.checklist
    .map((item) => `- [${item.done ? 'x' : ' '}] ${item.title}`)
    .join('\n')
  return [
    '你在 Tiny-Todo 应用中被一个看板卡片 @ 到，请直接执行下面这条任务。',
    '',
    `任务：${task.title}`,
    `链接：${uri}`,
    `项目：${project ? project.title : '（无项目）'}`,
    `工作目录：${cwd}`,
    '',
    '备注：',
    task.notes.trim() || '（无）',
    ...(checklist ? ['', '检查项：', checklist] : []),
    '',
    '要求：',
    '1. 在该工作目录内完成这条任务，改动尽量小而完整；',
    '2. 修改后运行相关的测试 / 构建并确认通过；',
    '3. 除非任务明确要求，不要执行 git commit / push；',
    '4. 最后用几行说明：改了什么、验证了什么、还剩什么。',
  ].join('\n')
}

/** `TRAECLI_BIN` wins; otherwise the installer's default location. */
export function resolveTraeCli(
  env: Record<string, string | undefined>,
  home: string,
): string {
  const override = env.TRAECLI_BIN?.trim()
  if (override) return override
  return `${home}/.local/bin/traecli`
}

export interface TraeRunResult {
  ok: boolean
  exitCode: number
  stdout: string
  stderr: string
  summary: TraeJsonlSummary
}

export async function runTraeCli(input: {
  prompt: string
  cwd: string
  bin: string
  home: string
  env: Record<string, string | undefined>
}): Promise<TraeRunResult> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.env)) {
    if (typeof value === 'string') env[key] = value
  }
  env.PATH = `${input.home}/.local/bin:${env.PATH ?? ''}`

  // argv array, never a shell: the prompt can only ever be an argument.
  const proc = tjs.spawn(
    [
      input.bin,
      'exec',
      '--json',
      '--sandbox',
      'workspace-write',
      '--skip-git-repo-check',
      '-C',
      input.cwd,
      input.prompt,
    ],
    {
      cwd: input.cwd,
      env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const [stdout, stderr, status] = await Promise.all([
    proc.stdout ? proc.stdout.text() : Promise.resolve(''),
    proc.stderr ? proc.stderr.text() : Promise.resolve(''),
    proc.wait(),
  ])
  const summary = parseTraeJsonl(stdout)
  return {
    // `--from-app` always emits one "MCP unavailable" warning; the exit code,
    // not the presence of warnings, decides whether the run succeeded.
    ok: status.exit_status === 0,
    exitCode: status.exit_status,
    stdout,
    stderr,
    summary,
  }
}
