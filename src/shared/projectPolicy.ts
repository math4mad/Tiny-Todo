// Stage 56 — 一个项目一份策略。
//
// 以前「seat 能自作主张到什么程度」（ApprovalMode）和「验收要不要证据」是两套
// 独立配置：前者挂在每个 seat 上，后者散落在验收面板的口径里。项目一多，
// 改一次要挨个 seat 点一遍，还容易改漏。
//
// 这里把两者合并成 `ProjectPolicy`：
//   approval      read / confirm / trust —— 项目里所有执行后端共用一档
//   verification  required / optional   —— Done 前是否必须有运行证据
//
// 存的是「项目 → 覆盖项」，没写的字段回落到默认（confirm + required）。
import type { ApprovalMode } from './execution'

/** Done 之前是否必须有运行证据；optional 只允许人工显式签字。 */
export type VerificationRequirement = 'required' | 'optional'

export const VERIFICATION_REQUIREMENTS: readonly VerificationRequirement[] = [
  'required',
  'optional',
] as const

export const APPROVAL_MODES: readonly ApprovalMode[] = ['read', 'confirm', 'trust'] as const

export interface ProjectPolicy {
  approval: ApprovalMode
  verification: VerificationRequirement
}

export const DEFAULT_PROJECT_POLICY: ProjectPolicy = {
  approval: 'confirm',
  verification: 'required',
}

/** projectId → 只存改过的字段，缺省走默认档位。 */
export type ProjectPolicyMap = Record<string, Partial<ProjectPolicy>>

export function isVerificationRequirement(value: unknown): value is VerificationRequirement {
  return value === 'required' || value === 'optional'
}

export function isApprovalMode(value: unknown): value is ApprovalMode {
  return value === 'read' || value === 'confirm' || value === 'trust'
}

/** 只保留已知 projectId / 已知取值；空项目条目丢掉。 */
export function normalizeProjectPolicyMap(raw: unknown): ProjectPolicyMap {
  if (!raw || typeof raw !== 'object') return {}
  const out: ProjectPolicyMap = {}
  for (const [projectId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!projectId || !value || typeof value !== 'object') continue
    const entry: Partial<ProjectPolicy> = {}
    const record = value as Record<string, unknown>
    if (isApprovalMode(record.approval)) entry.approval = record.approval
    if (isVerificationRequirement(record.verification)) entry.verification = record.verification
    if (Object.keys(entry).length) out[projectId] = entry
  }
  return out
}

/** 一个项目生效的完整策略：项目覆盖 → 默认档位。 */
export function projectPolicyFor(
  map: ProjectPolicyMap | undefined | null,
  projectId: string | null | undefined,
): ProjectPolicy {
  const local = projectId ? map?.[projectId] : undefined
  return {
    approval: isApprovalMode(local?.approval)
      ? local.approval
      : DEFAULT_PROJECT_POLICY.approval,
    verification: isVerificationRequirement(local?.verification)
      ? local.verification
      : DEFAULT_PROJECT_POLICY.verification,
  }
}

/** 更新一个项目的一档策略（不原地改传入 map）。 */
export function withProjectPolicy(
  map: ProjectPolicyMap | undefined,
  projectId: string,
  patch: Partial<ProjectPolicy>,
): ProjectPolicyMap {
  const merged = { ...(map ?? {}) }
  const current = projectPolicyFor(map, projectId)
  const next: Partial<ProjectPolicy> = {}
  const approval = patch.approval ?? (map?.[projectId]?.approval ? current.approval : undefined)
  const verification =
    patch.verification ?? (map?.[projectId]?.verification ? current.verification : undefined)
  if (approval) next.approval = approval
  if (verification) next.verification = verification
  if (Object.keys(next).length) merged[projectId] = next
  else delete merged[projectId]
  return merged
}
