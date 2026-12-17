import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QUEUE_LIMIT,
  EXECUTION_BACKENDS,
  blockedOutcome,
  decideAutopilotDrop,
  decideExecution,
  executionBackend,
  guardrailsFor,
  interruptedPatch,
  isStaleRunning,
  isTerminal,
  runPhase,
} from '../src/shared/execution'

/** Stage 40 — the guardrails the pi execution backend uses. */

const guard = guardrailsFor({ backend: 'pi', queueLimit: 2 })
const candidate = {
  taskRunning: false,
  taskQueued: false,
  projectRunning: 0,
  projectQueued: 0,
  blocker: null,
}

describe('capabilities', () => {
  it('declares the pi backend', () => {
    expect(Object.keys(EXECUTION_BACKENDS)).toEqual(['pi'])
    expect(executionBackend('pi').capabilities).toMatchObject({
      streaming: true,
      permissions: true,
      sessionResume: true,
      tools: true,
    })
  })
})

describe('guardrailsFor', () => {
  const policy = (input: { approval?: Record<string, 'read' | 'confirm' | 'trust'>; projectPolicies?: Record<string, Record<string, 'read' | 'confirm' | 'trust'>>; projectPolicy?: Record<string, { approval?: 'read' | 'confirm' | 'trust'; verification?: string }>; projectId?: string }) =>
    guardrailsFor({ backend: 'pi', ...input })

  it('reads the project override before the global policy', () => {
    const guardrails = guardrailsFor({
      backend: 'pi',
      approval: { pi: 'trust' },
      projectPolicies: { proj_a: { pi: 'read' } },
      projectId: 'proj_a',
    })
    expect(guardrails.approval).toEqual({ mode: 'read', enforced: true })
  })

  it('falls back to confirm and marks the guard enforced for pi', () => {
    expect(guardrailsFor({ backend: 'pi' }).approval).toEqual({ mode: 'confirm', enforced: true })
  })

  it('carries the queue limit and has no billing field', () => {
    expect(guardrailsFor({ backend: 'pi', queueLimit: 3 }).concurrency.queueLimit).toBe(3)
    expect(guardrailsFor({ backend: 'pi' }).concurrency.queueLimit).toBe(DEFAULT_QUEUE_LIMIT)
    expect('billing' in guardrailsFor({ backend: 'pi' })).toBe(false)
  })

  it('keeps the pi session resumable', () => {
    expect(guardrailsFor({ backend: 'pi' }).recovery.resumeSession).toBe(true)
  })

  it('prefers the unified project policy', () => {
    expect(policy({ projectId: 'proj_1', projectPolicy: { proj_1: { approval: 'trust' } }, approval: { pi: 'read' } }).approval.mode).toBe('trust')
    expect(policy({ projectId: 'proj_1', approval: { pi: 'read' } }).approval.mode).toBe('read')
  })
})

describe('decideExecution', () => {
  it('starts when nothing is in flight', () => {
    expect(decideExecution(candidate, guard)).toEqual({ kind: 'start' })
  })

  it('blocks on a readiness problem before anything else', () => {
    expect(
      decideExecution({ ...candidate, blocker: 'NO_LOCAL_REPO', taskRunning: true }, guard),
    ).toEqual({ kind: 'block', reason: 'NO_LOCAL_REPO' })
  })

  it('skips a task that is already running or queued', () => {
    expect(decideExecution({ ...candidate, taskRunning: true }, guard)).toEqual({
      kind: 'skip',
      reason: 'ALREADY_RUNNING',
    })
    expect(decideExecution({ ...candidate, taskQueued: true }, guard)).toEqual({
      kind: 'skip',
      reason: 'ALREADY_QUEUED',
    })
  })

  it('queues behind a busy project and drops past the limit', () => {
    const busy = { ...candidate, projectRunning: 1 }
    expect(decideExecution({ ...busy, projectQueued: 0 }, guard)).toEqual({ kind: 'queue', position: 1 })
    expect(decideExecution({ ...busy, projectQueued: 1 }, guard)).toEqual({ kind: 'queue', position: 2 })
    expect(decideExecution({ ...busy, projectQueued: 2 }, guard)).toEqual({
      kind: 'drop',
      reason: 'QUEUE_FULL',
    })
  })

  it('maps onto the four outcomes the autopilot queue speaks', () => {
    expect(decideAutopilotDrop(candidate, guard)).toBe('start')
    expect(decideAutopilotDrop({ ...candidate, projectRunning: 1 }, guard)).toBe('queue')
    expect(decideAutopilotDrop({ ...candidate, projectRunning: 1, projectQueued: 2 }, guard)).toBe('drop')
    expect(decideAutopilotDrop({ ...candidate, taskQueued: true }, guard)).toBe('skip')
  })
})

describe('lifecycle', () => {
  it('knows which phases are final', () => {
    expect(isTerminal(runPhase('running'))).toBe(false)
    expect(isTerminal(runPhase('queued'))).toBe(false)
    expect(isTerminal(runPhase('ok'))).toBe(true)
    expect(isTerminal(runPhase('error'))).toBe(true)
    expect(isTerminal(runPhase('canceled'))).toBe(true)
  })

  it('describes the restart recovery patch in one place', () => {
    const now = '2026-01-01T00:00:00.000Z'
    expect(interruptedPatch(now)).toEqual({
      status: 'error',
      error: 'interrupted (app restarted)',
      finishedAt: now,
    })
  })

  it('recognises a stale running row', () => {
    expect(isStaleRunning({ status: 'running', deletedAt: null })).toBe(true)
    expect(isStaleRunning({ status: 'running', deletedAt: '2026' })).toBe(false)
    expect(isStaleRunning({ status: 'ok', deletedAt: null })).toBe(false)
    expect(isStaleRunning(null)).toBe(false)
  })

  it('turns a non-agent blocker into an INTERNAL error code', () => {
    expect(blockedOutcome('NO_LOCAL_REPO')).toEqual({
      status: 'error',
      errorCode: 'INTERNAL',
      error: 'NO_LOCAL_REPO',
    })
    expect(blockedOutcome('NO_MODEL_BOUND')).toMatchObject({ errorCode: 'NO_MODEL_BOUND' })
  })
})
