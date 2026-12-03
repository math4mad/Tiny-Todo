/**
 * Skill catalog access for the page.
 *
 * Desktop: the backend re-reads SKILL-ROUTE's `data/skills.json` from disk, so
 * a `node src/cli.mjs scan` in that repo shows up as soon as the browser
 * refreshes. Browser dev (or a machine without SKILL-ROUTE): the bundled
 * snapshot in `src/data/skill-catalog.json` is used instead.
 */
import bundled from '@/data/skill-catalog.json'
import { normalizeCatalog, type SkillCatalog, type SkillEntry } from '@/shared/skills'
import { call, isDesktop } from './bridge'

export interface SkillDoc {
  ok: boolean
  path: string
  body: string
  truncated: boolean
  error?: string
}

export const bundledCatalog: SkillCatalog = normalizeCatalog(bundled, 'bundled')

let cache: SkillCatalog | null = null
let inflight: Promise<SkillCatalog> | null = null

export function currentSkillCatalog(): SkillCatalog {
  return cache ?? bundledCatalog
}

export async function loadSkillCatalog(force = false): Promise<SkillCatalog> {
  if (!force && cache) return cache
  if (!isDesktop) {
    cache = bundledCatalog
    return cache
  }
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const result = await call<{ catalog: SkillCatalog | null; error?: string }>('skills:load')
      const catalog = result?.catalog ? normalizeCatalog(result.catalog, 'skill-route') : null
      cache = catalog && catalog.skills.length > 0 ? catalog : bundledCatalog
    } catch {
      cache = bundledCatalog
    } finally {
      inflight = null
    }
    return cache as SkillCatalog
  })()

  return inflight
}

/** Full SKILL.md source for the preview. Desktop only — it lives on disk. */
export async function loadSkillDoc(skill: SkillEntry): Promise<SkillDoc> {
  if (isDesktop) {
    try {
      const result = await call<SkillDoc>('skills:doc', { path: skill.path })
      if (result?.ok) return result
      return { ok: false, path: skill.path, body: '', truncated: false, error: result?.error ?? 'Unreadable' }
    } catch (error) {
      return {
        ok: false,
        path: skill.path,
        body: '',
        truncated: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
  return {
    ok: false,
    path: skill.path,
    body: '',
    truncated: false,
    error: 'Preview needs the desktop app — in the browser only the catalog snapshot is available.',
  }
}

/** Forget the cache (used by the “Refresh catalog” action). */
export function invalidateSkillCatalog(): void {
  cache = null
}
