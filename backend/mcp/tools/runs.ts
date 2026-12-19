/** MCP tool domain: pi run history, progress self-report and verification evidence. */
import { normalizeRunVerification } from '../../../src/shared/library'
import { mergeAgentIntoVerification } from '../../../src/shared/runManifest'
import { normalizeRunProgress, RUN_PROGRESS_STATES } from '../../../src/shared/runProgress'
import { buildTaskPlanLedger } from '../../../src/shared/planLedger'
import { findProject, findTaskRef, text } from '../present'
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
    name: 'list_resolutions',
    title: 'List resolution records',
    description:
      'Durable decisions from the human inbox: accepted or returned reviews and proposal closes, with the grade, evidence metadata and short note. Filter by taskId, proposalId or project.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        proposalId: { type: 'string' },
        project: { type: 'string', description: 'Project title, key or tiny-todo:// link' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'report_run_progress',
    title: 'Report run progress',
    description:
      'Stage 80 — let the agent self-report what it is doing, its intent and next risks. Metadata only (short strings, max 5 risks). Pass runId, or taskId to attach to that card’s latest run. Call it when the run changes phase (exploring / editing / testing / blocked / finishing); no need to report on every tool call.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        taskId: { type: 'string', description: "attach to this card's latest run" },
        state: { type: 'string', enum: [...RUN_PROGRESS_STATES] },
        doing: { type: 'string', description: 'short line: what is happening now' },
        intent: { type: 'string', description: 'short line: what it plans to do next' },
        nextRisks: {
          type: 'array',
          items: { type: 'string' },
          description: 'up to 5 short risk lines',
        },
      },
      required: ['state'],
    },
  },
  {
    name: 'get_plan_ledger',
    title: 'Read plan ledger',
    description:
      'Read one task’s plan ledger: conceptual checklist steps, executed runs/evidence summary, divergence map with triggers/resolutions, and human interventions. Read-only derived read model.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Task id or tiny-todo:// link' },
      },
      required: ['task'],
    },
  },
  {
    name: 'record_verification',
    title: 'Record run evidence',
    description:
      "Attach verification evidence to a run: the commands you ran, their exit codes, test counts, failed-test locators and diff stats. Metadata only — no output bodies, stack traces or logs. Pass `failures` (at most 10: name plus optional file, line and one-line message) when tests fail; the review panel also uses them for the rework template. Pass `runId`, or `taskId` to attach to that card's latest run. This is what the review panel shows instead of your self-report.",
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
        failures: {
          type: 'array',
          description:
            'Failed tests (metadata only, max 10): name + optional file, line and one-line message; no stack traces or logs.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Failed test name' },
              file: { type: 'string', description: 'Test file path (optional)' },
              line: { type: 'number', description: 'Failing line number (optional)' },
              message: { type: 'string', description: 'One-line failure summary (optional)' },
            },
            required: ['name'],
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
          progress: run.progress ?? null,
          verification: run.verification,
          output: run.output.slice(0, 500),
        }))
      return text({ count: runs.length, runs })
    }

    case 'list_resolutions': {
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
      let resolutions = library.resolutions.filter((record) => !record.deletedAt)
      if (typeof args.taskId === 'string' && args.taskId) {
        resolutions = resolutions.filter((record) => record.taskId === args.taskId)
      }
      if (typeof args.proposalId === 'string' && args.proposalId) {
        resolutions = resolutions.filter((record) => record.proposalId === args.proposalId)
      }
      if (typeof args.project === 'string' && args.project) {
        const project = findProject(library, args.project)
        if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
        resolutions = resolutions.filter((record) => record.projectId === project.id)
      }
      resolutions = [...resolutions]
        .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt) || a.id.localeCompare(b.id))
        .slice(0, limit)
      return text({ count: resolutions.length, resolutions })
    }

    case 'get_run': {
      const id = String(args.id ?? '')
      const run = library.agentRuns.find((item) => item.id === id && !item.deletedAt)
      if (!run) throw new RpcToolError(`No run with id ${id}`)
      return text({ run })
    }

    case 'report_run_progress': {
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
      const progress = normalizeRunProgress(
        {
          state: args.state,
          doing: args.doing,
          intent: args.intent,
          nextRisks: args.nextRisks,
          updatedAt: stamp,
        },
        stamp,
      )
      if (!progress) {
        throw new RpcToolError(
          `state is required and must be one of: ${RUN_PROGRESS_STATES.join(', ')}`,
        )
      }
      await store.write((lib) => ({
        ...lib,
        agentRuns: lib.agentRuns.map((run) =>
          run.id === target.id ? { ...run, progress, updatedAt: stamp } : run,
        ),
      }))
      return text({ ok: true, runId: target.id, progress })
    }

    case 'get_plan_ledger': {
      const ref = String(args.task ?? '').trim()
      if (!ref) throw new RpcToolError('task is required')
      const task = findTaskRef(library, ref)
      if (!task) throw new RpcToolError(`No to-do matching “${ref}”`)
      const ledger = buildTaskPlanLedger(library, task.id)
      if (!ledger) throw new RpcToolError(`No to-do matching “${ref}”`)
      return text({ ledger })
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
        verification.failures.length === 0 &&
        (!d || (d.files === 0 && d.insertions === 0 && d.deletions === 0))
      if (empty) throw new RpcToolError('nothing to record: pass commands, tests, failures or diff')

      const merged = mergeAgentIntoVerification(target.verification ?? null, verification)
      await store.write((lib) => ({
        ...lib,
        agentRuns: lib.agentRuns.map((run) =>
          run.id === target.id ? { ...run, verification: merged, updatedAt: stamp } : run,
        ),
      }))
      return text({ ok: true, runId: target.id, verification: merged })
    }

    default:
      return null
  }
}
