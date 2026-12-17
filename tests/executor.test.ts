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

/** The only executor is the pi seat: `seat:pi`. */

const catalogInput = (overrides: Partial<ExecutorCatalogInput> = {}): ExecutorCatalogInput => ({
  seats: [{ id: 'pi', label: 'pi', installed: true, attached: true }],
  ...overrides,
})

describe('executor ids', () => {
  it('round-trips the pi seat', () => {
    expect(executorId({ kind: 'seat', target: 'pi' })).toBe('seat:pi')
    expect(parseExecutorId('seat:pi')).toEqual({ kind: 'seat', target: 'pi' })
  })

  it('rejects anything else', () => {
    expect(parseExecutorId('pi')).toBeNull()
    expect(parseExecutorId('seat:opencode')).toBeNull()
    expect(parseExecutorId('agent:agent_x')).toBeNull()
    expect(parseExecutorId('')).toBeNull()
    expect(parseExecutorId(null)).toBeNull()
  })
})

describe('executorCatalog', () => {
  it('lists the pi seat with its backend', () => {
    const catalog = executorCatalog(catalogInput())
    expect(catalog.map((executor) => executor.id)).toEqual(['seat:pi'])
    expect(catalog[0]).toMatchObject({ kind: 'seat', backend: 'pi', blocker: null })
  })

  it('marks a missing seat instead of dropping it', () => {
    const catalog = executorCatalog(
      catalogInput({ seats: [{ id: 'pi', label: 'pi', installed: false, attached: true }] }),
    )
    expect(findExecutor(catalog, 'seat:pi')?.blocker).toBe('NO_SEAT')
  })

  it('defaults to the first executor that can actually run', () => {
    expect(defaultExecutor(executorCatalog(catalogInput()))?.id).toBe('seat:pi')
    const blocked = executorCatalog(
      catalogInput({ seats: [{ id: 'pi', label: 'pi', installed: false, attached: true }] }),
    )
    expect(defaultExecutor(blocked)).toBeNull()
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
  })

  it('keeps a stale binding and reports why it cannot run', () => {
    const missing = executorCatalog(
      catalogInput({ seats: [{ id: 'pi', label: 'pi', installed: false, attached: true }] }),
    )
    expect(resolveExecutor('seat:pi', missing)?.blocker).toBe('NO_SEAT')
  })

  it('is null for an empty or unreadable binding', () => {
    expect(resolveExecutor(null, catalog)).toBeNull()
    expect(resolveExecutor('nonsense', catalog)).toBeNull()
    expect(resolveExecutor('seat:opencode', catalog)).toBeNull()
  })
})

describe('capabilities', () => {
  it('reports what the pi backend can do', () => {
    expect(executorCapabilities({ backend: 'pi' })).toMatchObject({ streaming: true, tools: true })
  })
})
