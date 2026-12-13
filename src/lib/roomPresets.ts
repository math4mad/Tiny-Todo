/**
 * P1-2 — 房间协作预设（五种模式模板）。
 *
 * 预设是「模板」而不是「调度器」：它声明席位规模、执行形态、是否需要复核、
 * 要求留下的产物，并把协作拆成一串有序的召唤步骤。真正的执行仍然复用
 * `backend/rooms.ts` 的 `summonRoom` 与黑板帖子，不引入 DAG、队列或新进程。
 *
 * 纯函数、无 React / tjs 依赖，桌面端、网页端与后端（MCP）共用同一份定义。
 */
import type {
  RoomPresetArtifactId,
  RoomPresetFlow,
  RoomPresetId,
  RoomPresetState,
} from '../shared/types'

/** 与 `ROOM_SUMMON_MAX_AGENTS` 保持一致：一次最多 4 个 Agent。 */
export const ROOM_PRESET_MAX_SEATS = 4

export interface RoomPresetArtifact {
  id: RoomPresetArtifactId
  /** 必交产物；只用于提示与验收清单，不阻断执行。 */
  required: boolean
}

export interface RoomPresetStep {
  /** 稳定 id，用于渲染步骤序号与测试断言。 */
  id: string
  /** 本步骤调用几个 Agent。 */
  seats: number
  /** `parallel` 一次并发召唤；`single` 单个 Agent，串行步骤靠它读取前一步的帖子。 */
  mode: 'single' | 'parallel'
  /** 追加到召唤 prompt 末尾的步骤指令（后端 prompt 本就是中文）。 */
  instruction: string
}

export interface RoomPresetDef {
  id: RoomPresetId
  seats: number
  flow: RoomPresetFlow
  review: boolean
  artifacts: RoomPresetArtifact[]
  steps: RoomPresetStep[]
}

const REVIEW_INSTRUCTION = '复核上一条回复：指出事实错误、遗漏的前提与风险，不要重写全文。'

/**
 * 五种模板。
 *
 * 席位按「参与 Agent 数」计（不含人类）；顺序由 `steps` 表达：
 * 并行 = 一步多 Agent，串行 = 每步 1 个且后一步能读到前一步的帖子。
 */
export const ROOM_PRESETS: RoomPresetDef[] = [
  {
    id: 'delegate',
    seats: 1,
    flow: 'single',
    review: false,
    artifacts: [{ id: 'decision', required: true }],
    steps: [
      {
        id: 'execute',
        seats: 1,
        mode: 'single',
        instruction: '直接完成任务，给出可执行的结论与关键依据；不要复述话题背景。',
      },
    ],
  },
  {
    id: 'parallel',
    seats: 3,
    flow: 'parallel',
    review: false,
    artifacts: [
      { id: 'comparison', required: true },
      { id: 'decision', required: false },
    ],
    steps: [
      {
        id: 'answers',
        seats: 3,
        mode: 'parallel',
        instruction: '独立回答这个问题，不要参考房间里其他 Agent 的结论；先给结论，再给依据。',
      },
    ],
  },
  {
    id: 'pipeline',
    seats: 3,
    flow: 'serial',
    review: false,
    artifacts: [
      { id: 'steps', required: true },
      { id: 'deliverable', required: true },
    ],
    steps: [
      {
        id: 'plan',
        seats: 1,
        mode: 'single',
        instruction: '第一步：拆解任务，给出步骤清单与每步的产出；只做规划，不展开实现。',
      },
      {
        id: 'build',
        seats: 1,
        mode: 'single',
        instruction: '第二步：按上一步的步骤清单推进，补齐关键细节与实现方案。',
      },
      {
        id: 'deliver',
        seats: 1,
        mode: 'single',
        instruction: '第三步：把前面的讨论汇总成可交付的最终产物，去掉过程性内容。',
      },
    ],
  },
  {
    id: 'review',
    seats: 3,
    flow: 'serial',
    review: true,
    artifacts: [
      { id: 'review', required: true },
      { id: 'decision', required: true },
    ],
    steps: [
      {
        id: 'draft',
        seats: 1,
        mode: 'single',
        instruction: '先给出你的初稿结论，并标明不确定之处。',
      },
      { id: 'critique', seats: 1, mode: 'single', instruction: REVIEW_INSTRUCTION },
      {
        id: 'final',
        seats: 1,
        mode: 'single',
        instruction: '结合复核意见给出最终结论，并说明采纳或拒绝了哪些修改。',
      },
    ],
  },
  {
    id: 'research',
    seats: 4,
    flow: 'parallel',
    review: true,
    artifacts: [
      { id: 'sources', required: true },
      { id: 'summary', required: true },
      { id: 'decision', required: false },
    ],
    steps: [
      {
        id: 'research',
        seats: 3,
        mode: 'parallel',
        instruction: '各自负责一个方面做调研：给出要点、证据来源与不确定项，不要与其他 Agent 重复。',
      },
      {
        id: 'synthesize',
        seats: 1,
        mode: 'single',
        instruction: '汇总并复核上面的调研：去重、标注分歧，给出结论与仍待验证的问题。',
      },
    ],
  },
]

export const ROOM_PRESET_IDS: RoomPresetId[] = ROOM_PRESETS.map((preset) => preset.id)

const FLOWS: RoomPresetFlow[] = ['single', 'parallel', 'serial']
const ARTIFACT_IDS: RoomPresetArtifactId[] = [
  'decision',
  'comparison',
  'steps',
  'deliverable',
  'review',
  'sources',
  'summary',
]

export function isRoomPresetId(value: unknown): value is RoomPresetId {
  return typeof value === 'string' && ROOM_PRESET_IDS.includes(value as RoomPresetId)
}

export function isRoomPresetFlow(value: unknown): value is RoomPresetFlow {
  return typeof value === 'string' && FLOWS.includes(value as RoomPresetFlow)
}

export function isRoomPresetArtifactId(value: unknown): value is RoomPresetArtifactId {
  return typeof value === 'string' && ARTIFACT_IDS.includes(value as RoomPresetArtifactId)
}

export function getRoomPreset(id: RoomPresetId | null | undefined): RoomPresetDef | null {
  if (!id) return null
  return ROOM_PRESETS.find((preset) => preset.id === id) ?? null
}

function clampSeats(value: unknown, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  return Math.min(ROOM_PRESET_MAX_SEATS, Math.max(1, number))
}

function artifactIdOf(value: unknown): RoomPresetArtifactId | null {
  return typeof value === 'string' && ARTIFACT_IDS.includes(value as RoomPresetArtifactId)
    ? (value as RoomPresetArtifactId)
    : null
}

/** 自定义模板的初始值：单人、无复核、无产物要求。 */
export function emptyRoomPreset(): RoomPresetState {
  return { presetId: null, seats: 1, flow: 'single', review: false, artifacts: [] }
}

/** 目录定义的快照；切换模板与「转自定义」都用它取数。 */
export function presetRoomState(id: RoomPresetId): RoomPresetState {
  const def = getRoomPreset(id)
  if (!def) return emptyRoomPreset()
  return {
    presetId: def.id,
    seats: def.seats,
    flow: def.flow,
    review: def.review,
    artifacts: def.artifacts.map((artifact) => artifact.id),
  }
}

/**
 * 归一化持久化的模板字段。
 *
 * 仍是目录预设时以目录为准（模板升级自动生效）；已是自定义时以存储值为准
 * （用户的改动不会被目录演化覆盖）。复核至少需要 2 个席位。
 */
export function normalizeRoomPresetState(raw: unknown): RoomPresetState {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const presetId = isRoomPresetId(source.presetId) ? source.presetId : null
  if (presetId) return presetRoomState(presetId)

  const fallback = emptyRoomPreset()
  const seats = clampSeats(source.seats, fallback.seats)
  const flow = FLOWS.includes(source.flow as RoomPresetFlow)
    ? (source.flow as RoomPresetFlow)
    : fallback.flow
  const review = typeof source.review === 'boolean' ? source.review : fallback.review
  const artifacts = Array.isArray(source.artifacts)
    ? [...new Set(source.artifacts.map(artifactIdOf).filter(Boolean))] as RoomPresetArtifactId[]
    : fallback.artifacts

  return { presetId: null, seats: review ? Math.max(2, seats) : seats, flow, review, artifacts }
}

export function isCustomRoomPreset(state: RoomPresetState): boolean {
  return state.presetId === null
}

/** 把当前模板固化成自定义：之后目录怎么改都与这个房间无关。 */
export function customizeRoomPreset(state: RoomPresetState): RoomPresetState {
  const plan = roomPresetPlan(state)
  return {
    presetId: null,
    seats: plan.seats,
    flow: plan.flow,
    review: plan.review,
    artifacts: plan.artifacts,
  }
}

export interface RoomPresetPlan {
  seats: number
  flow: RoomPresetFlow
  review: boolean
  artifacts: RoomPresetArtifactId[]
  steps: RoomPresetStep[]
}

/** 自定义模板的执行计划：按 flow 展开成可执行步骤。 */
function customPlan(state: RoomPresetState): RoomPresetPlan {
  const seats = clampSeats(state.seats, 1)
  const flow = FLOWS.includes(state.flow) ? state.flow : 'single'
  const review = state.review === true && seats >= 2
  const workerSeats = review ? seats - 1 : seats
  const steps: RoomPresetStep[] = []

  if (flow === 'parallel') {
    steps.push({ id: 'custom-parallel', seats: workerSeats, mode: 'parallel', instruction: '' })
  } else if (flow === 'serial') {
    for (let index = 0; index < workerSeats; index += 1) {
      steps.push({ id: `custom-serial-${index + 1}`, seats: 1, mode: 'single', instruction: '' })
    }
  } else {
    steps.push({ id: 'custom-single', seats: 1, mode: 'single', instruction: '' })
  }

  if (review) {
    steps.push({ id: 'custom-review', seats: 1, mode: 'single', instruction: REVIEW_INSTRUCTION })
  }

  return { seats, flow, review, artifacts: state.artifacts, steps }
}

/** 渲染与执行共用：目录预设读目录，自定义读存储值。 */
export function roomPresetPlan(state: RoomPresetState): RoomPresetPlan {
  const def = getRoomPreset(state.presetId)
  if (!def) return customPlan(state)
  return {
    seats: def.seats,
    flow: def.flow,
    review: def.review,
    artifacts: def.artifacts.map((artifact) => artifact.id),
    steps: def.steps,
  }
}

/** 整个模板一共要几个不同的 Agent 席位。 */
export function roomPresetSeatCount(state: RoomPresetState): number {
  return roomPresetPlan(state).steps.reduce((total, step) => total + step.seats, 0)
}

/** 必交产物（用于面板上的验收清单）。 */
export function roomPresetRequiredArtifacts(state: RoomPresetState): RoomPresetArtifactId[] {
  const def = getRoomPreset(state.presetId)
  if (def) {
    return def.artifacts.filter((artifact) => artifact.required).map((artifact) => artifact.id)
  }
  return []
}

/**
 * 把 Agent 池切成每个步骤要用的那一段。
 *
 * 步骤按顺序消费席位：并行步骤并发使用本段，串行步骤每步往后挪一位，
 * 因此后一步的 prompt 天然能读到前一步刚写进黑板的帖子。
 */
export function roomPresetAssignments(
  state: RoomPresetState,
  agentIds: string[],
): { step: RoomPresetStep; agentIds: string[] }[] {
  const pool = [...new Set(agentIds.filter(Boolean))]
  const assignments: { step: RoomPresetStep; agentIds: string[] }[] = []
  let cursor = 0
  for (const step of roomPresetPlan(state).steps) {
    const slice = pool.slice(cursor, cursor + step.seats)
    if (slice.length < step.seats) break
    assignments.push({ step, agentIds: slice })
    cursor += step.seats
  }
  return assignments
}
