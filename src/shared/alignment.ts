/**
 * Six-step stage ① (`/grill-with-docs`) alignment artifacts read model.
 *
 * Alignment outcomes live as pinned markdown memos on the stage ① card:
 * - `GLOSSARY · <topic>` — term table
 * - `ADR · <topic>` — decision records (one or more memos)
 * - `Open Questions · <topic>` — unresolved questions with a blocking flag
 *
 * Pure functions only; MCP `get_alignment` and the Proposal hint share the
 * same readiness rules. No new schema fields are involved.
 */
import type { Memo, Task } from './types'

/** Human-facing artifact labels; also used as `missing` entries. */
export const ALIGNMENT_ARTIFACT_LABELS = ['GLOSSARY', 'ADR', 'Open Questions'] as const

/** One of the three alignment artifact labels. */
export type AlignmentArtifactLabel = (typeof ALIGNMENT_ARTIFACT_LABELS)[number]

type AlignmentKind = 'glossary' | 'adr' | 'openQuestions'

const KIND_LABEL: Record<AlignmentKind, AlignmentArtifactLabel> = {
  glossary: 'GLOSSARY',
  adr: 'ADR',
  openQuestions: 'Open Questions',
}

/** One glossary row (`| 本项目叫法 | 含义 | 明确不用的叫法 |`). */
export interface AlignmentGlossaryTerm {
  term: string
  meaning: string
  avoid: string
}

/** One ADR block (`## ADR-1 ...` or `## D1 ...`) inside an ADR memo. */
export interface AlignmentDecision {
  id: string
  title: string
  decision: string
  alternatives: string
  cost: string
  status: string
  memoId: string
}

/** One open question row or bullet; `blocking` gates stage ②. */
export interface AlignmentOpenQuestion {
  id: string
  question: string
  blocking: boolean
  note: string
  memoId: string
}

/** A memo matched to an alignment artifact kind. */
export interface AlignmentArtifactRef {
  memoId: string
  title: string
  pinned: boolean
}

/** Parsed alignment report for a stage ① card. */
export interface AlignmentReport {
  ready: boolean
  missing: AlignmentArtifactLabel[]
  blockingQuestions: number
  artifacts: Record<AlignmentKind, AlignmentArtifactRef[]>
  glossary: AlignmentGlossaryTerm[]
  decisions: AlignmentDecision[]
  openQuestions: AlignmentOpenQuestion[]
}

/** Title-only presence check for the page, where memo bodies are summaries. */
export interface AlignmentPresence {
  ready: boolean
  missing: AlignmentArtifactLabel[]
  present: Record<AlignmentKey, boolean>
}

/** Short keys used by presence callers (camelCase). */
export type AlignmentKey = 'glossary' | 'adr' | 'openQuestions'

function memoKind(title: string): AlignmentKind | null {
  const text = title.trim()
  if (/^GLOSSARY\b/i.test(text)) return 'glossary'
  if (/^ADR\b/i.test(text)) return 'adr'
  if (/^Open\s+Questions?\b/i.test(text)) return 'openQuestions'
  return null
}

function bucketMemos(taskId: string, memos: Memo[]): Record<AlignmentKind, Memo[]> {
  const buckets: Record<AlignmentKind, Memo[]> = { glossary: [], adr: [], openQuestions: [] }
  for (const memo of memos) {
    if (memo.deletedAt || memo.taskId !== taskId) continue
    const kind = memoKind(memo.title)
    if (!kind) continue
    buckets[kind].push(memo)
  }
  for (const bucket of Object.values(buckets)) {
    bucket.sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        a.order - b.order ||
        a.createdAt.localeCompare(b.createdAt),
    )
  }
  return buckets
}

function tableCells(line: string): string[] | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|') || !trimmed.includes('|')) return null
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '')
  return inner.split('|').map((cell) => cell.trim())
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell.trim()))
}

function parseGlossary(memos: Memo[]): AlignmentGlossaryTerm[] {
  const terms: AlignmentGlossaryTerm[] = []
  for (const memo of memos) {
    for (const line of memo.body.split(/\r?\n/)) {
      const cells = tableCells(line)
      if (!cells || isSeparatorRow(cells)) continue
      const [term = '', meaning = '', avoid = ''] = cells
      if (!term) continue
      if (/叫法|术语|term/i.test(term) && /含义|定义|说明|meaning|definition|description/i.test(meaning)) {
        continue
      }
      terms.push({ term, meaning, avoid })
    }
  }
  return terms
}

function fieldValue(lines: string[], names: string[]): string {
  const values: string[] = []
  for (const line of lines) {
    const match = line.match(/^\s*[-*]\s*\*{0,2}([^*：:]+?)\*{0,2}\s*[:：]\s*(.*)$/)
    if (!match) continue
    const label = match[1].trim().toLowerCase()
    if (!names.some((name) => label === name.toLowerCase() || label.includes(name.toLowerCase()))) {
      continue
    }
    const value = match[2].trim()
    if (value) values.push(value)
  }
  return values.join(' ')
}

function parseAdrMemo(memo: Memo): AlignmentDecision[] {
  const decisions: AlignmentDecision[] = []
  const lines = memo.body.split(/\r?\n/)
  let current: { id: string; title: string; lines: string[] } | null = null

  const flush = () => {
    if (!current) return
    const decision = fieldValue(current.lines, ['决策', 'decision'])
    const alternatives = fieldValue(current.lines, ['备选', '被否方案', '备选方案', 'alternatives', 'rejected'])
    const cost = fieldValue(current.lines, ['代价', '成本', 'cost'])
    const status = fieldValue(current.lines, ['状态', 'status']) || 'accepted'
    if (decision || current.title) {
      decisions.push({
        id: current.id,
        title: current.title,
        decision,
        alternatives,
        cost,
        status,
        memoId: memo.id,
      })
    }
    current = null
  }

  for (const line of lines) {
    const heading = line.match(/^#{2,4}\s+(ADR[-\s]?\d+|D\d+)\b[\s.:：-]*(.*)$/i)
    if (heading) {
      flush()
      current = {
        id: heading[1].toUpperCase().replace(/\s+/g, ''),
        title: heading[2].trim(),
        lines: [],
      }
      continue
    }
    if (/^#{1,4}\s+/.test(line)) {
      flush()
      continue
    }
    if (current) current.lines.push(line)
  }
  flush()
  return decisions
}

function parseBlocking(value: string): boolean {
  const text = value.trim().toLowerCase()
  if (!text) return false
  if (/^(否|不阻塞|非阻塞|no\b|false\b|0\b|n\b)/.test(text)) return false
  if (/^(是|阻塞|yes\b|true\b|1\b|y\b)/.test(text)) return true
  if (/不阻塞|非阻塞|non-?blocking|deferred|延后/.test(text)) return false
  return /阻塞|blocking/.test(text)
}

function parseOpenQuestionMemo(memo: Memo): AlignmentOpenQuestion[] {
  const questions: AlignmentOpenQuestion[] = []
  const lines = memo.body.split(/\r?\n/)
  let header: string[] | null = null
  let index = 0

  for (const line of lines) {
    const cells = tableCells(line)
    if (!cells || isSeparatorRow(cells)) continue
    if (!header) {
      if (cells.some((cell) => /问题|question/i.test(cell))) header = cells
      continue
    }
    const idIndex = header.findIndex((cell) => /^#|编号|id\b/i.test(cell))
    const questionIndex = header.findIndex((cell) => /问题|question/i.test(cell))
    const blockingIndex = header.findIndex((cell) => /阻塞|blocking/i.test(cell))
    const noteIndex = header.findIndex((cell) => /建议|处理|note/i.test(cell))
    const question = questionIndex >= 0 ? cells[questionIndex] ?? '' : cells.slice(1).join(' · ')
    if (!question) continue
    index += 1
    const rawId = idIndex >= 0 ? cells[idIndex] ?? '' : ''
    questions.push({
      id: rawId || `Q${index}`,
      question,
      blocking: blockingIndex >= 0 ? parseBlocking(cells[blockingIndex] ?? '') : false,
      note: noteIndex >= 0 ? cells[noteIndex] ?? '' : '',
      memoId: memo.id,
    })
  }
  if (questions.length > 0) return questions

  for (const line of lines) {
    const match = line.match(/^\s*[-*]\s*(Q\d+)\b[\s.:：-]*(.*)$/i)
    if (!match) continue
    const text = match[2].trim()
    if (!text) continue
    questions.push({
      id: match[1].toUpperCase(),
      question: text,
      blocking: /阻塞|blocking/i.test(text) && !/不阻塞|非阻塞|non-?blocking/i.test(text),
      note: '',
      memoId: memo.id,
    })
  }
  return questions
}

/** Parse all alignment artifacts of a stage ① card. Requires memo bodies. */
export function alignmentReport(task: Task, memos: Memo[]): AlignmentReport {
  const buckets = bucketMemos(task.id, memos)
  const glossary = parseGlossary(buckets.glossary)
  const decisions = buckets.adr.flatMap(parseAdrMemo)
  const openQuestions = buckets.openQuestions.flatMap(parseOpenQuestionMemo)

  const missing: AlignmentArtifactLabel[] = []
  if (!buckets.glossary.some((memo) => memo.pinned) || glossary.length === 0) {
    missing.push(KIND_LABEL.glossary)
  }
  if (!buckets.adr.some((memo) => memo.pinned) || decisions.length === 0) {
    missing.push(KIND_LABEL.adr)
  }
  if (!buckets.openQuestions.some((memo) => memo.pinned)) {
    missing.push(KIND_LABEL.openQuestions)
  }
  const blockingQuestions = openQuestions.filter((item) => item.blocking).length
  const refs = (list: Memo[]): AlignmentArtifactRef[] =>
    list.map((memo) => ({ memoId: memo.id, title: memo.title, pinned: memo.pinned }))

  return {
    ready: missing.length === 0 && blockingQuestions === 0,
    missing,
    blockingQuestions,
    artifacts: {
      glossary: refs(buckets.glossary),
      adr: refs(buckets.adr),
      openQuestions: refs(buckets.openQuestions),
    },
    glossary,
    decisions,
    openQuestions,
  }
}

/**
 * Title/pinned-only presence check: safe for the page, which receives memo
 * summaries (`bodyLoaded: false`) rather than full markdown.
 */
export function alignmentPresence(task: Task, memos: Memo[]): AlignmentPresence {
  const buckets = bucketMemos(task.id, memos)
  const present: Record<AlignmentKey, boolean> = {
    glossary: buckets.glossary.some((memo) => memo.pinned),
    adr: buckets.adr.some((memo) => memo.pinned),
    openQuestions: buckets.openQuestions.some((memo) => memo.pinned),
  }
  const missing = ALIGNMENT_ARTIFACT_LABELS.filter((label) => {
    if (label === 'GLOSSARY') return !present.glossary
    if (label === 'ADR') return !present.adr
    return !present.openQuestions
  })
  return { ready: missing.length === 0, missing, present }
}
