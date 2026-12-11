import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QUEUE_LIMIT,
  EXECUTION_BACKENDS,
  agentBlocker,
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
import { makeAgentModel, makeAgentProfile, makeAgentProvider } from './fixtures/agents'

/** Stage 40 — the guardrails every execution backend shares. */

const guard = guardrailsFor({ backend: 'pi', queueLimit: 2 })
const candidate = {
  taskRunning: false,
  taskQueued: false,
  projectRunning: 0,
  projectQueued: 0,
  blocker: null,
}

describe('capabilities', () => {
  it('declares all five backends', () => {
    expect(Object.keys(EXECUTION_BACKENDS).sort()).toEqual(
      ['agent', 'chatroom', 'model', 'opencode', 'pi', 'trae'].sort(),
    )
    expect(executionBackend('pi').capabilities).toMatchObject({
      streaming: true,
      permissions: true,
      sessionResume: true,
    })
    // an API agent has no gate, no session and no tools
    expect(executionBackend('agent').capabilities).toMatchObject({
      streaming: false,
      permissions: false,
      sessionResume: false,
      tools: false,
    })
  })
})

describe('guardrailsFor', () => {
  it('reads the project override before the global policy', () => {
    const guardrails = guardrailsFor({
      backend: 'pi',
      approval: { pi: 'trust' },
      projectPolicies: { proj_a: { pi: 'read' } },
      projectId: 'proj_a',
    })
    expect(guardrails.approval).toEqual({ mode: 'read', enforced: true })
  })

  it('falls back to confirm and marks the guard enforced for seats', () => {
    expect(guardrailsFor({ backend: 'opencode' }).approval).toEqual({ mode: 'confirm', enforced: true })
  })

  it('never pretends a backend without a gate can confirm', () => {
    const guardrails = guardrailsFor({ backend: 'agent' })
    expect(guardrails.approval.enforced).toBe(false)
    // not silently downgraded to trust-and-enforced: it is trust because there
    // is nothing to ask about
    expect(guardrails.approval.mode).toBe('trust')
  })

  it('carries billing and the queue limit', () => {
    const guardrails = guardrailsFor({ backend: 'agent', billingPolicy: 'strict', queueLimit: 3 })
    expect(guardrails.billing).toBe('strict')
    expect(guardrails.concurrency.queueLimit).toBe(3)
    expect(guardrailsFor({ backend: 'pi' }).concurrency.queueLimit).toBe(DEFAULT_QUEUE_LIMIT)
  })

  it('only promises session resume where the backend has it', () => {
    expect(guardrailsFor({ backend: 'pi' }).recovery.resumeSession).toBe(true)
    expect(guardrailsFor({ backend: 'trae' }).recovery.resumeSession).toBe(true)
    expect(guardrailsFor({ backend: 'chatroom' }).recovery.resumeSession).toBe(false)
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

describe('agentBlocker', () => {
  const model = makeAgentModel({ billing: 'free' })
  const provider = makeAgentProvider()
  const agent = makeAgentProfile({ role: 'worker', taskType: 'coding' })

  it('passes a healthy agent', () => {
    expect(agentBlocker(agent, model, provider)).toBeNull()
  })

  it('reports the first blocking reason, in panel order', () => {
    expect(agentBlocker(agent, null, provider)).toBe('NO_MODEL_BOUND')
    expect(agentBlocker(agent, { ...model, enabled: false }, provider)).toBe('MODEL_DISABLED')
    expect(agentBlocker(agent, model, null)).toBe('PROVIDER_MISSING')
    expect(agentBlocker({ ...agent, role: 'worker', taskType: 'review' }, model, provider)).toBe(
      'ROLE_TASK_NOT_ALLOWED',
    )
  })

  it('respects a strict billing policy for paid models', () => {
    const paid = makeAgentModel({ billing: 'paid' })
    expect(agentBlocker(agent, paid, provider, 'any')).toBeNull()
    expect(agentBlocker(agent, paid, provider, 'strict')).toBe('PAID_MODEL_NOT_ALLOWED_FOR_TASK')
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
