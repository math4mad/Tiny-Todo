import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROJECT_POLICY,
  normalizeProjectPolicyMap,
  projectPolicyFor,
  withProjectPolicy,
} from '../src/shared/projectPolicy'
import { guardrailsFor } from '../src/shared/execution'

/**
 * Stage 56 — 项目级统一策略。
 *
 * 一个项目一份 `ProjectPolicy`（approval + verification）：归一化只保留已知
 * 取值，缺省回落默认；执行守卫里统一项目策略优先级最高，改一次对整个项目生效。
 */

describe('ProjectPolicy 归一化与默认值', () => {
  it('没有配置时回落 confirm + required', () => {
    expect(projectPolicyFor({}, 'proj_1')).toEqual(DEFAULT_PROJECT_POLICY)
    expect(projectPolicyFor(undefined, null)).toEqual(DEFAULT_PROJECT_POLICY)
  })

  it('只保留已知的 approval / verification 取值', () => {
    const map = normalizeProjectPolicyMap({
      proj_1: { approval: 'trust', verification: 'optional' },
      proj_2: { approval: 'yolo', verification: 'maybe' },
      proj_3: 'nope',
      '': { approval: 'read' },
    })
    expect(map).toEqual({ proj_1: { approval: 'trust', verification: 'optional' } })
  })

  it('部分字段覆盖时其余字段保持默认', () => {
    const map = { proj_1: { verification: 'optional' as const } }
    expect(projectPolicyFor(map, 'proj_1')).toEqual({
      approval: 'confirm',
      verification: 'optional',
    })
  })
})

describe('withProjectPolicy — 改一次对整个项目生效', () => {
  it('只更新传入的字段，不原地修改输入', () => {
    const before = { proj_1: { approval: 'read' as const } }
    const next = withProjectPolicy(before, 'proj_1', { verification: 'optional' })
    expect(next).toEqual({ proj_1: { approval: 'read', verification: 'optional' } })
    expect(before).toEqual({ proj_1: { approval: 'read' } })
    expect(projectPolicyFor(next, 'proj_1')).toEqual({
      approval: 'read',
      verification: 'optional',
    })
  })

  it('修改不存在的项目时新建覆盖项', () => {
    const next = withProjectPolicy({}, 'proj_2', { approval: 'trust' })
    expect(next).toEqual({ proj_2: { approval: 'trust' } })
    expect(projectPolicyFor(next, 'proj_2')).toEqual({
      approval: 'trust',
      verification: 'required',
    })
  })
})

describe('guardrailsFor — 统一项目策略优先级', () => {
  it('项目统一 approval 覆盖旧的 per-seat 项目覆盖与全局策略', () => {
    const guard = guardrailsFor({
      backend: 'pi',
      projectId: 'proj_1',
      approval: { pi: 'read' },
      projectPolicies: { proj_1: { pi: 'confirm' } },
      projectPolicy: { proj_1: { approval: 'trust' } },
    })
    expect(guard.approval.mode).toBe('trust')
  })

  it('没有统一策略时回落到 per-seat 项目覆盖 → 全局 → confirm', () => {
    expect(
      guardrailsFor({
        backend: 'pi',
        projectId: 'proj_1',
        approval: { pi: 'read' },
        projectPolicies: { proj_1: { pi: 'confirm' } },
      }).approval.mode,
    ).toBe('confirm')
    expect(
      guardrailsFor({ backend: 'pi', projectId: 'proj_1', approval: { pi: 'read' } }).approval
        .mode,
    ).toBe('read')
    expect(guardrailsFor({ backend: 'pi', projectId: 'proj_1' }).approval.mode).toBe('confirm')
  })

  it('非 seat 后端不受项目策略影响', () => {
    const guard = guardrailsFor({
      backend: 'agent',
      projectId: 'proj_1',
      projectPolicy: { proj_1: { approval: 'read' } },
    })
    expect(guard.approval.mode).toBe('trust')
  })
})
