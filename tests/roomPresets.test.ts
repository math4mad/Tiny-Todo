import { describe, expect, it } from 'vitest'
import {
  ROOM_PRESETS,
  ROOM_PRESET_IDS,
  customizeRoomPreset,
  emptyRoomPreset,
  getRoomPreset,
  isRoomPresetArtifactId,
  isRoomPresetFlow,
  isRoomPresetId,
  normalizeRoomPresetState,
  presetRoomState,
  roomPresetAssignments,
  roomPresetPlan,
  roomPresetRequiredArtifacts,
  roomPresetSeatCount,
} from '../src/lib/roomPresets'

/**
 * P1-2 — 五种协作模板的纯逻辑测试。
 *
 * 这些断言同时是「模板配置说明」的可执行版本：席位、步骤、复核、产物
 * 一旦被改动而破坏结构，测试会先失败。
 */
describe('catalog', () => {
  it('ships exactly five presets with stable ids', () => {
    expect(ROOM_PRESET_IDS).toEqual(['delegate', 'parallel', 'pipeline', 'review', 'research'])
    expect(new Set(ROOM_PRESET_IDS).size).toBe(5)
    for (const id of ROOM_PRESET_IDS) expect(getRoomPreset(id)?.id).toBe(id)
  })

  it('keeps every preset within the 4-seat summon limit', () => {
    for (const preset of ROOM_PRESETS) {
      expect(preset.seats).toBeGreaterThanOrEqual(1)
      expect(preset.seats).toBeLessThanOrEqual(4)
      const seats = preset.steps.reduce((total, step) => total + step.seats, 0)
      expect(seats).toBe(preset.seats)
    }
  })

  it('expresses flow through step modes', () => {
    const parallel = getRoomPreset('parallel')
    expect(parallel?.flow).toBe('parallel')
    expect(parallel?.steps).toHaveLength(1)
    expect(parallel?.steps[0].mode).toBe('parallel')

    const pipeline = getRoomPreset('pipeline')
    expect(pipeline?.flow).toBe('serial')
    expect(pipeline?.steps.every((step) => step.mode === 'single')).toBe(true)
    expect(pipeline?.steps).toHaveLength(pipeline?.seats ?? 0)
  })

  it('marks review presets with a review step and 2+ seats', () => {
    for (const preset of ROOM_PRESETS.filter((item) => item.review)) {
      expect(preset.seats).toBeGreaterThanOrEqual(2)
      expect(preset.steps.some((step) => step.instruction.includes('复核'))).toBe(true)
    }
    expect(getRoomPreset('review')?.review).toBe(true)
    expect(getRoomPreset('research')?.review).toBe(true)
    expect(getRoomPreset('delegate')?.review).toBe(false)
  })

  it('requires at least one artifact per preset', () => {
    for (const preset of ROOM_PRESETS) {
      expect(preset.artifacts.some((artifact) => artifact.required)).toBe(true)
      for (const artifact of preset.artifacts) expect(isRoomPresetArtifactId(artifact.id)).toBe(true)
    }
  })

  it('rejects unknown ids and flows', () => {
    expect(isRoomPresetId('delegate')).toBe(true)
    expect(isRoomPresetId('solo')).toBe(false)
    expect(isRoomPresetId(null)).toBe(false)
    expect(isRoomPresetFlow('serial')).toBe(true)
    expect(isRoomPresetFlow('dag')).toBe(false)
    expect(isRoomPresetArtifactId('summary')).toBe(true)
    expect(isRoomPresetArtifactId('nope')).toBe(false)
  })
})

describe('normalizeRoomPresetState', () => {
  it('falls back to a custom single-seat template', () => {
    expect(normalizeRoomPresetState(undefined)).toEqual(emptyRoomPreset())
    expect(normalizeRoomPresetState({})).toEqual(emptyRoomPreset())
  })

  it('trusts the catalog while the room still follows a preset', () => {
    expect(normalizeRoomPresetState({ presetId: 'research', seats: 1 })).toEqual(
      presetRoomState('research'),
    )
    expect(normalizeRoomPresetState({ presetId: 'unknown' })).toEqual(emptyRoomPreset())
  })

  it('clamps seats and dedupes artifacts for custom templates', () => {
    expect(normalizeRoomPresetState({ seats: 0 }).seats).toBe(1)
    expect(normalizeRoomPresetState({ seats: 99 }).seats).toBe(4)
    expect(normalizeRoomPresetState({ seats: 2.6 }).seats).toBe(3)
    expect(normalizeRoomPresetState({ seats: 'x' }).seats).toBe(1)
    expect(
      normalizeRoomPresetState({ artifacts: ['decision', 'decision', 'nope', 3] }).artifacts,
    ).toEqual(['decision'])
  })

  it('forces two seats when review is enabled', () => {
    const preset = normalizeRoomPresetState({ seats: 1, review: true })
    expect(preset.review).toBe(true)
    expect(preset.seats).toBe(2)
  })

  it('keeps a valid flow and rejects junk', () => {
    expect(normalizeRoomPresetState({ flow: 'serial' }).flow).toBe('serial')
    expect(normalizeRoomPresetState({ flow: 'dag' }).flow).toBe('single')
  })
})

describe('roomPresetPlan', () => {
  it('reads the catalog for preset rooms', () => {
    const plan = roomPresetPlan(presetRoomState('pipeline'))
    expect(plan.seats).toBe(3)
    expect(plan.steps.map((step) => step.id)).toEqual(['plan', 'build', 'deliver'])
    expect(plan.artifacts).toEqual(['steps', 'deliverable'])
  })

  it('expands a custom parallel template into one parallel step', () => {
    const plan = roomPresetPlan({ presetId: null, seats: 3, flow: 'parallel', review: false, artifacts: [] })
    expect(plan.steps).toHaveLength(1)
    expect(plan.steps[0]).toMatchObject({ seats: 3, mode: 'parallel' })
  })

  it('expands a custom serial template into one step per seat', () => {
    const plan = roomPresetPlan({ presetId: null, seats: 3, flow: 'serial', review: false, artifacts: [] })
    expect(plan.steps).toHaveLength(3)
    expect(plan.steps.every((step) => step.seats === 1 && step.mode === 'single')).toBe(true)
  })

  it('reserves the last seat for review in custom templates', () => {
    const plan = roomPresetPlan({ presetId: null, seats: 3, flow: 'serial', review: true, artifacts: [] })
    expect(plan.steps).toHaveLength(3)
    expect(plan.steps[2].id).toBe('custom-review')
  })

  it('counts seats and required artifacts', () => {
    expect(roomPresetSeatCount(presetRoomState('research'))).toBe(4)
    expect(roomPresetRequiredArtifacts(presetRoomState('research'))).toEqual(['sources', 'summary'])
    expect(roomPresetRequiredArtifacts(emptyRoomPreset())).toEqual([])
  })
})

describe('customizeRoomPreset', () => {
  it('detaches the preset but keeps its ability', () => {
    const custom = customizeRoomPreset(presetRoomState('review'))
    expect(custom.presetId).toBeNull()
    expect(custom).toEqual({
      presetId: null,
      seats: 3,
      flow: 'serial',
      review: true,
      artifacts: ['review', 'decision'],
    })
    expect(roomPresetPlan(custom).steps).toHaveLength(3)
  })

  it('is idempotent for already custom templates', () => {
    expect(
      customizeRoomPreset({ presetId: null, seats: 2, flow: 'parallel', review: false, artifacts: [] }),
    ).toEqual({ presetId: null, seats: 2, flow: 'parallel', review: false, artifacts: [] })
  })
})

describe('roomPresetAssignments', () => {
  it('hands agents out in step order', () => {
    const assignments = roomPresetAssignments(presetRoomState('research'), ['a', 'b', 'c', 'd', 'e'])
    expect(assignments.map((item) => item.agentIds)).toEqual([['a', 'b', 'c'], ['d']])
    expect(assignments[1].step.id).toBe('synthesize')
  })

  it('stops when the pool is too small and ignores duplicates', () => {
    expect(roomPresetAssignments(presetRoomState('research'), ['a', 'a', 'b'])).toEqual([])
    expect(roomPresetAssignments(presetRoomState('pipeline'), ['a', 'b'])).toHaveLength(2)
    expect(roomPresetAssignments(presetRoomState('delegate'), ['a', 'b'])).toEqual([
      { step: expect.objectContaining({ id: 'execute' }), agentIds: ['a'] },
    ])
  })
})
