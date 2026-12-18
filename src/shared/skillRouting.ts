/**
 * Deterministic Skill Map routing (no model call, no IO).
 *
 * `routeSkills(map, query, opts)` turns a task/question into a compact top-K
 * list of skills plus matched SKILL.md section anchors. It is the pure core
 * behind the MCP `route_skills` tool; tests pin its ordering and response
 * shape.
 */
import type { SkillMap, SkillMapEntry, SkillSection } from './skills'

export type SkillScope = 'all' | 'project'

export interface RouteSkillsOptions {
  k?: number
  scope?: SkillScope
  /** Skill ids attached to the project (live SkillLinks); empty = no boost. */
  attachedIds?: Iterable<string>
}

export interface RoutedSkill {
  id: string
  name: string
  category: string
  categoryLabel: string
  path: string
  attached: boolean
  score: number
  reason: string
  sections: SkillSection[]
}

export interface RouteSkillsOutput {
  query: string
  scope: SkillScope
  scannedAt: string
  total: number
  count: number
  results: RoutedSkill[]
}

const ASCII_TOKEN = /[a-z0-9+#._-]+/g
const CJK_RUN = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g

/** Tokenize a query for deterministic substring scoring. */
export function tokenizeSkillQuery(query: string): string[] {
  const lower = query.trim().toLowerCase()
  if (!lower) return []
  const tokens = new Set<string>()
  for (const token of lower.match(ASCII_TOKEN) ?? []) {
    if (token.length >= 2) tokens.add(token)
  }
  for (const run of lower.match(CJK_RUN) ?? []) {
    tokens.add(run)
    if (run.length > 1) {
      for (let i = 0; i < run.length - 1; i++) tokens.add(run.slice(i, i + 2))
    }
  }
  return [...tokens]
}

export function clampRouteK(k: unknown): number {
  if (k === undefined || k === null || k === '') return 3
  const n = Number(k)
  if (!Number.isFinite(n)) return 3
  return Math.min(5, Math.max(1, Math.trunc(n)))
}

function hitTokens(tokens: string[], haystack: string): string[] {
  const lower = haystack.toLowerCase()
  return tokens.filter((token) => lower.includes(token))
}

function scoreSkill(
  skill: SkillMapEntry,
  tokens: string[],
  phrase: string,
  attached: boolean,
): { score: number; reason: string; sections: SkillSection[] } | null {
  const nameLower = skill.name.toLowerCase()
  const reasons: string[] = []
  let score = 0

  if (phrase) {
    if (phrase === nameLower) {
      score += 12
      reasons.push('name exact')
    } else if (phrase.length >= 2 && nameLower.includes(phrase)) {
      score += 8
      reasons.push('name contains')
    }
  }
  const nameHits = hitTokens(tokens, skill.name)
  score += nameHits.length * 4
  if (nameHits.length > 0 && !reasons.some((r) => r.startsWith('name'))) {
    reasons.push(`name: ${nameHits.slice(0, 3).join(' ')}`)
  }

  const categoryHits = tokens.filter(
    (token) =>
      skill.categoryId.toLowerCase().includes(token) ||
      skill.categoryLabel.toLowerCase().includes(token),
  )
  score += categoryHits.length * 3
  if (categoryHits.length > 0) reasons.push(`category: ${categoryHits.slice(0, 2).join(' ')}`)

  const descriptionHits = hitTokens(tokens, skill.description)
  score += Math.min(descriptionHits.length, 5)
  if (descriptionHits.length > 0) reasons.push(`description: ${descriptionHits.length}`)

  const matchedSections = skill.sections.filter((section) =>
    tokens.some((token) => section.title.toLowerCase().includes(token)),
  )
  if (matchedSections.length > 0) {
    score += Math.min(matchedSections.length, 3) * 2
    const extra = matchedSections.length > 1 ? ` +${matchedSections.length - 1}` : ''
    reasons.push(`heading: ${matchedSections[0].title}${extra}`)
  }

  const pathHits = tokens.filter(
    (token) =>
      skill.relDir.toLowerCase().includes(token) || skill.path.toLowerCase().includes(token),
  )
  score += Math.min(pathHits.length, 2)
  if (pathHits.length > 0) reasons.push(`path: ${Math.min(pathHits.length, 2)}`)

  if (score <= 0) return null
  if (attached) {
    score += 3
    reasons.push('attached')
  }
  return {
    score,
    reason: reasons.join('; ') || 'match',
    sections: matchedSections.slice(0, 3),
  }
}

/** Route a query to the top-K skills of a normalized Skill Map. */
export function routeSkills(
  map: SkillMap,
  query: string,
  options: RouteSkillsOptions = {},
): RouteSkillsOutput {
  const scope: SkillScope = options.scope === 'project' ? 'project' : 'all'
  const k = clampRouteK(options.k)
  const attached = new Set(options.attachedIds ?? [])
  const phrase = query.trim().toLowerCase()
  const tokens = tokenizeSkillQuery(query)

  if (!phrase) {
    return {
      query: '',
      scope,
      scannedAt: map.scannedAt,
      total: map.skills.length,
      count: 0,
      results: [],
    }
  }

  const candidates = map.skills.filter(
    (skill) => scope !== 'project' || attached.has(skill.id),
  )
  const routed: RoutedSkill[] = []
  for (const skill of candidates) {
    const isAttached = attached.has(skill.id)
    const scored = scoreSkill(skill, tokens, phrase, isAttached)
    if (!scored) continue
    routed.push({
      id: skill.id,
      name: skill.name,
      category: skill.categoryId,
      categoryLabel: skill.categoryLabel,
      path: skill.path,
      attached: isAttached,
      score: scored.score,
      reason: scored.reason,
      sections: scored.sections,
    })
  }

  routed.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.attached) - Number(a.attached) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  )
  const results = routed.slice(0, k)

  return {
    query: query.trim(),
    scope,
    scannedAt: map.scannedAt,
    total: map.skills.length,
    count: results.length,
    results,
  }
}
