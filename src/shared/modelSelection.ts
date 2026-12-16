/**
 * Stage 61 — default-model chain: project override → host default → built-in.
 *
 * Pure helpers shared by the settings UI, backend dispatch and tests. The
 * values are machine-local defaults (never stored in the synced library).
 */
export type DefaultModelSource = 'project' | 'host' | 'builtIn' | 'none'

export const BUILTIN_DEFAULT_MODEL_ID = 'deepseek/deepseek-chat'

export interface ResolvedDefaultModel {
  modelId: string | null
  source: DefaultModelSource
}

export interface ModelDefaults {
  host: string | null
  /** projectId → model id; only projects with an explicit override are kept */
  projects: Record<string, string>
}

export interface DefaultModelInput {
  projectOverride?: string | null
  hostDefault?: string | null
  builtIn?: string | null
}

function cleanId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function resolveDefaultModel(input: DefaultModelInput): ResolvedDefaultModel {
  const project = cleanId(input.projectOverride)
  if (project) return { modelId: project, source: 'project' }
  const host = cleanId(input.hostDefault)
  if (host) return { modelId: host, source: 'host' }
  const builtIn = cleanId(input.builtIn)
  if (builtIn) return { modelId: builtIn, source: 'builtIn' }
  return { modelId: null, source: 'none' }
}

export function normalizeModelDefaults(raw: unknown): ModelDefaults {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const host = cleanId(typeof source.host === 'string' ? source.host : null)
  const projects: Record<string, string> = {}
  const rawProjects =
    source.projects && typeof source.projects === 'object' && !Array.isArray(source.projects)
      ? (source.projects as Record<string, unknown>)
      : {}
  for (const [projectId, value] of Object.entries(rawProjects)) {
    if (!projectId) continue
    const modelId = cleanId(typeof value === 'string' ? value : null)
    if (modelId) projects[projectId] = modelId
  }
  return { host, projects }
}

export interface ModelDefaultsPatch {
  host?: string | null
  /** set/clear one project's override */
  projectId?: string
  modelId?: string | null
}

export function applyModelDefaultsPatch(
  current: ModelDefaults,
  patch: ModelDefaultsPatch,
): ModelDefaults {
  const next: ModelDefaults = { host: current.host, projects: { ...current.projects } }
  if (patch.host !== undefined) next.host = cleanId(patch.host)
  if (typeof patch.projectId === 'string' && patch.projectId) {
    const modelId = cleanId(patch.modelId ?? null)
    if (modelId) next.projects[patch.projectId] = modelId
    else delete next.projects[patch.projectId]
  }
  return normalizeModelDefaults(next)
}
