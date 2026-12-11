import { describe, expect, it } from 'vitest'
import {
  defaultExecutor,
  executorCapabilities,
  executorCatalog,
  executorId,
  findExecutor,
  parseExecutorId,
  resolveExecutor,
  type ExecutorCatalogInput,
} from '../src/shared/executor'
import { makeAgentModel, makeAgentProfile, makeAgentProvider } from './fixtures/agents'

/** Stage 41 — one "who does the work" binding: `seat:pi` / `agent:agent_x`. */

const catalogInput = (overrides: Partial<ExecutorCatalogInput> = {}): ExecutorCatalogInput => ({
  seats: [
    { id: 'pi', label: 'pi', installed: true, attached: true },
    { id: 'opencode', label: 'opencode', installed: false, attached: true },
  ],
  agents: [makeAgentProfile({ id: 'agent_ok', name: 'Owly' })],
  models: [makeAgentModel()],
  providers: [makeAgentProvider()],
  ...overrides,
})

describe('executor ids', () => {
  it('round-trips', () => {
    expect(executorId({ kind: 'seat', target: 'pi' })).toBe('seat:pi')
    expect(executorId({ kind: 'agent', target: 'agent_x' })).toBe('agent:agent_x')
    expect(parseExecutorId('seat:pi')).toEqual({ kind: 'seat', target: 'pi' })
    expect(parseExecutorId('agent:agent_x')).toEqual({ kind: 'agent', target: 'agent_x' })
  })

  it('rejects anything it does not know', () => {
    expect(parseExecutorId('pi')).toBeNull()
    expect(parseExecutorId('seat:claude')).toBeNull()
    expect(parseExecutorId('agent:')).toBeNull()
    expect(parseExecutorId('')).toBeNull()
    expect(parseExecutorId(null)).toBeNull()
  })

  it('keeps ids with dots and dashes intact', () => {
    expect(parseExecutorId('agent:agent.a-b_1')).toEqual({ kind: 'agent', target: 'agent.a-b_1' })
  })
})

describe('executorCatalog', () => {
  it('lists seats first, then agents, each with its own backend', () => {
    const catalog = executorCatalog(catalogInput())
    expect(catalog.map((executor) => executor.id)).toEqual(['seat:pi', 'seat:opencode', 'agent:agent_ok'])
    expect(catalog[0]).toMatchObject({ kind: 'seat', backend: 'pi', blocker: null })
    expect(catalog[2]).toMatchObject({ kind: 'agent', backend: 'agent', blocker: null, label: 'Owly' })
  })

  it('marks a missing seat and an unusable agent instead of dropping them', () => {
    const catalog = executorCatalog(
      catalogInput({
        agents: [
          makeAgentProfile({ id: 'agent_nomodel', modelId: null }),
          makeAgentProfile({ id: 'agent_off', enabled: false }),
        ],
      }),
    )
    expect(findExecutor(catalog, 'seat:opencode')?.blocker).toBe('NO_SEAT')
    expect(findExecutor(catalog, 'agent:agent_nomodel')?.blocker).toBe('NO_MODEL_BOUND')
    expect(findExecutor(catalog, 'agent:agent_off')?.blocker).toBe('MODEL_DISABLED')
  })

  it('hides deleted agents and enforces the strict billing policy', () => {
    const catalog = executorCatalog(
      catalogInput({
        agents: [
          makeAgentProfile({ id: 'agent_paid', modelId: 'prov_test/paid' }),
          makeAgentProfile({ id: 'agent_gone', deletedAt: '2026-01-01T00:00:00.000Z' }),
        ],
        models: [makeAgentModel({ id: 'prov_test/paid', billing: 'paid' })],
        billingPolicy: 'strict',
      }),
    )
    expect(catalog.map((executor) => executor.id)).not.toContain('agent:agent_gone')
    expect(findExecutor(catalog, 'agent:agent_paid')?.blocker).toBe('PAID_MODEL_NOT_ALLOWED_FOR_TASK')
    expect(findExecutor(catalog, 'agent:agent_paid')?.billing).toBe('paid')
  })

  it('defaults to the first executor that can actually run', () => {
    const catalog = executorCatalog(catalogInput())
    expect(defaultExecutor(catalog)?.id).toBe('seat:pi')
    const blocked = executorCatalog(
      catalogInput({ seats: [{ id: 'pi', label: 'pi', installed: false, attached: true }] }),
    )
    expect(defaultExecutor(blocked)?.id).toBe('agent:agent_ok')
  })
})

describe('resolveExecutor', () => {
  const catalog = executorCatalog(catalogInput())

  it('resolves a live binding', () => {
    expect(resolveExecutor('seat:pi', catalog)).toMatchObject({
      id: 'seat:pi',
      backend: 'pi',
      label: 'pi',
      blocker: null,
    })
    expect(resolveExecutor('agent:agent_ok', catalog)).toMatchObject({
      backend: 'agent',
      label: 'Owly',
    })
  })

  it('keeps a stale binding and reports why it cannot run', () => {
    expect(resolveExecutor('agent:agent_deleted', catalog)).toMatchObject({
      id: 'agent:agent_deleted',
      blocker: 'NO_MODEL_BOUND',
    })
    expect(resolveExecutor('seat:opencode', catalog)?.blocker).toBe('NO_SEAT')
  })

  it('is null for an empty or unreadable binding', () => {
    expect(resolveExecutor(null, catalog)).toBeNull()
    expect(resolveExecutor('nonsense', catalog)).toBeNull()
  })
})

describe('capabilities', () => {
  it('reports what the bound backend can do', () => {
    expect(executorCapabilities({ backend: 'pi' })).toMatchObject({ streaming: true, tools: true })
    expect(executorCapabilities({ backend: 'agent' })).toMatchObject({ streaming: false, tools: false })
  })
})
