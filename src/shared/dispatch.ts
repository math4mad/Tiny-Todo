/**
 * Stage 57 — 由卡片生成派单 prompt。
 *
 * 以前 `defaultPrompt` 是一段固定四步话术，agent 看不到这张卡片要什么、怎样
 * 才算做完、项目有哪些约定、上次为什么被退回。这里把四块拼成结构化 prompt：
 * 目标（标题 + 备注截断）、验收标准（checklist）、项目规则（AGENTS.MD 截断）、
 * 上次退回原因（reviewNote）。每一块都有长度上限，总长度也有上限，不整库倾倒。
 */
import type { Task } from './types'
import { splitAcceptance } from './review'

/** 每个块的长度上限（字符数），保证 prompt 可控。 */
export const DISPATCH_GOAL_LIMIT = 500
export const DISPATCH_ACCEPTANCE_LIMIT = 800
export const DISPATCH_RULE_LIMIT = 1000
export const DISPATCH_NOTE_LIMIT = 1200
export const DISPATCH_CUSTOM_LIMIT = 600
export const DISPATCH_PROMPT_LIMIT = 4000

/** 截断到 max，超出时保留前文并以省略号收尾。 */
export function clipText(text: string, max: number): string {
  const clean = text.replace(/\r\n/g, '\n').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

/** 项目规则（AGENTS.MD）截断；没有规则文件时返回空串，由模板给默认指引。 */
export function rulesExcerpt(rules: string | null | undefined, max = DISPATCH_RULE_LIMIT): string {
  if (!rules) return ''
  return clipText(rules, max)
}

export type DispatchTask = Pick<Task, 'title' | 'notes' | 'checklist' | 'reviewNote'>

export interface DispatchPromptInput {
  uri: string
  task: DispatchTask
  /** 项目规则文档正文（AGENTS.MD），会截断 */
  rules?: string | null
  /** 项目级自定义 prompt；为空时使用卡片生成的默认模板 */
  customPrompt?: string | null
  /** Stage 81 — human intervention summaries (target + why) from the timeline */
  interventions?: string[]
}

const DEFAULT_RULES = '先读项目里的 AGENTS.MD、README.md、Stage/init.md 与最近的 Stage 文档，按项目约定执行。'

function acceptanceBlock(task: DispatchTask): string {
  const { required, suggested } = splitAcceptance(task.checklist)
  const lines: string[] = []
  for (const item of required) lines.push(`- [${item.done ? 'x' : ' '}] ${clipText(item.title, 120)}（必须）`)
  for (const item of suggested) lines.push(`- [${item.done ? 'x' : ' '}] ${clipText(item.title, 120)}`)
  if (lines.length === 0) {
    return '卡片没有清单：按上面的目标自检，并在完成备注里说明如何验证。'
  }
  return clipText(lines.slice(0, 12).join('\n'), DISPATCH_ACCEPTANCE_LIMIT)
}

/**
 * 生成这次派单的完整 prompt。
 *
 * 自定义 prompt 仍是项目自己的话术，但卡片上下文（目标 / 验收标准 / 项目规则 /
 * 上次退回原因 / 交付要求）始终跟着走；没有自定义时用同一套结构从头生成。
 */
export function buildDispatchPrompt(input: DispatchPromptInput): string {
  const task = input.task
  const custom = clipText(input.customPrompt ?? '', DISPATCH_CUSTOM_LIMIT)
  const title = clipText(task.title ?? '', 120)
  const notes = clipText(task.notes ?? '', DISPATCH_GOAL_LIMIT)
  const rules = rulesExcerpt(input.rules)
  const rejection = clipText(task.reviewNote ?? '', DISPATCH_NOTE_LIMIT)
  const interventions = (input.interventions ?? [])
    .map((line) => clipText(line, 200))
    .filter(Boolean)
    .slice(0, 5)

  const sections: string[] = []
  if (custom) sections.push(custom)
  sections.push(`推进这张卡片：${input.uri}`)
  sections.push(`## 目标\n${[title, notes].filter(Boolean).join('\n') || '按卡片描述完成这项工作。'}`)
  sections.push(`## 验收标准\n${acceptanceBlock(task)}`)
  sections.push(`## 项目规则\n${rules || DEFAULT_RULES}`)
  if (rejection) sections.push(`## 上次退回原因\n${rejection}`)
  if (interventions.length > 0) {
    sections.push(`## 人工介入记录\n${clipText(interventions.join('\n'), 600)}`)
  }
  sections.push(
    [
      '## 交付要求',
      '1. 做最小的一步改动，能跑就跑一遍测试；',
      '2. 用 `record_verification` 回写跑过的命令、退出码、测试结果（失败测试用 `failures` 回报 name/file/line/message，不贴日志正文）与 diff 摘要；',
      '3. 阶段变化时用 `report_run_progress` 回报当前 state、正在做什么、下一步意图与风险（元数据即可，不必每次工具调用都报）；',
      '4. 在卡片备注写清改动，并在 `update_task` 里写 commit / branch / worktree / stageUri / machine / model（Stage 文档 URI 可在项目 Stages 页复制）；',
      '5. 不确定的地方先问，不要猜。',
    ].join('\n'),
  )
  return clipText(sections.join('\n\n'), DISPATCH_PROMPT_LIMIT)
}
