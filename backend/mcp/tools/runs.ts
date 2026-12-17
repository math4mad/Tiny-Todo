/** MCP tool domain: pi run history and verification evidence. */
import { normalizeRunVerification } from '../../../src/shared/library'
import { text } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const runsTools = [
  {
    name: 'list_runs',
    title: 'List pi runs',
    description: 'Run history: agent, status, duration, error code and output.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'get_run',
    title: 'Read one pi run',
    description: 'Full prompt, output and error of a single run.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'record_verification',
    title: 'Record run evidence',
    description:
      "Attach verification evidence to a run: the commands you ran, their exit codes, test counts and diff stats. Metadata only — no output bodies. Pass `runId`, or `taskId` to attach to that card's latest run. This is what the review panel shows instead of your self-report.",
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        taskId: { type: 'string', description: "attach to this card's latest run" },
        commands: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              command: { type: 'string' },
              exitCode: { type: ['number', 'null'] },
              summary: { type: 'string', description: 'one line, e.g. "12 passed"' },
            },
            required: ['command'],
          },
        },
        tests: {
          type: 'object',
          properties: {
            total: { type: 'number' },
            passed: { type: 'number' },
            failed: { type: 'number' },
            summary: { type: 'string' },
          },
        },
        diff: {
          type: 'object',
          properties: {
            files: { type: 'number' },
            insertions: { type: 'number' },
            deletions: { type: 'number' },
          },
        },
      },
    },
  },
]

/** Dispatch the runs tools; returns null when `name` belongs to another domain. */
export async function handleRuns(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, library, stamp, store } = ctx
  switch (name) {
    case 'list_runs': {
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
      const runs = library.agentRuns
        .filter((run) => !run.deletedAt)
        .filter((run) => (args.taskId ? run.taskId === String(args.taskId) : true))
        .slice(0, limit)
        .map((run) => ({
          id: run.id,
          agent: run.agentName,
          model: run.modelId,
          status: run.status,
          errorCode: run.errorCode,
          durationMs: run.durationMs,
          startedAt: run.startedAt,
          taskId: run.taskId,
          verification: run.verification,
          output: run.output.slice(0, 500),
        }))
      return text({ count: runs.length, runs })
    }

    case 'get_run': {
      const id = String(args.id ?? '')
      const run = library.agentRuns.find((item) => item.id === id && !item.deletedAt)
      if (!run) throw new RpcToolError(`No run with id ${id}`)
      return text({ run })
    }

    case 'record_verification': {
      const runId = typeof args.runId === 'string' ? args.runId.trim() : ''
      const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : ''
      if (!runId && !taskId) throw new RpcToolError('runId or taskId is required')
      const target = library.agentRuns
        .filter((run) => !run.deletedAt)
        .filter((run) => (runId ? run.id === runId : run.taskId === taskId))
        .reduce<(typeof library.agentRuns)[number] | null>(
          (latest, run) => (!latest || run.startedAt > latest.startedAt ? run : latest),
          null,
        )
      if (!target) {
        throw new RpcToolError(runId ? `No run with id ${runId}` : `No run for task ${taskId}`)
      }
      // 证据只收元数据：命令、退出码、测试计数、改动统计，正文一律丢弃。
      const verification = normalizeRunVerification({ ...args, source: 'agent', recordedAt: stamp })
      if (!verification) throw new RpcToolError('nothing to record: pass commands, tests or diff')
      const d = verification.diff
      const empty =
        verification.commands.length === 0 &&
        verification.tests === null &&
        (!d || (d.files === 0 && d.insertions === 0 && d.deletions === 0))
      if (empty) throw new RpcToolError('nothing to record: pass commands, tests or diff')

      await store.write((lib) => ({
        ...lib,
        agentRuns: lib.agentRuns.map((run) =>
          run.id === target.id ? { ...run, verification, updatedAt: stamp } : run,
        ),
      }))
      return text({ ok: true, runId: target.id, verification })
    }

    default:
      return null
  }
}
