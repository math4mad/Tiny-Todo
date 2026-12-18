/**
 * SKILL-ROUTE: the folder whose `data/skills.json` feeds the Skills browser and
 * the MCP `list_skills` catalog.
 */
import {
  hashSkillContent,
  normalizeCatalog,
  normalizeSkillMap,
  skillSectionSlice,
  type SkillMap,
  type SkillMapEntry,
  type SkillMapRoot,
  type SkillReadResult,
} from '../src/shared/skills'
import { decode } from './fsutil'

/** Where SKILL-ROUTE lives; overridable through the app store. */
const SKILL_ROUTE_DIR_KEY = 'skills.root'
let skillRouteDir = ''
/** Last catalog read off disk, handed to the MCP server too. */
let skillCatalog: ReturnType<typeof normalizeCatalog> | null = null

export async function resolveSkillRoute(app: TinyApp): Promise<void> {
  let configured = ''
  try {
    const saved = await app.store.get(SKILL_ROUTE_DIR_KEY)
    if (typeof saved === 'string') configured = saved
  } catch {
    // first run
  }
  if (!configured) {
    const paths = await app.paths()
    configured = `${paths.home}/Programming/SKILL-ROUTE`
  }
  skillRouteDir = configured
}

/**
 * Stage 26 — the roots scanned for `.ProjectTask/project.json`.
 *
 * Kept in the app store, not in the library: an absolute path belongs to the

/**
 * Read SKILL-ROUTE's scan output. Returns null when the directory (or its
 * `data/skills.json`) is missing so the page can fall back to its snapshot.
 */
export async function readSkillCatalog() {
  const file = `${skillRouteDir}/data/skills.json`
  try {
    const raw = JSON.parse(decode(await tjs.readFile(file)))
    const catalog = normalizeCatalog(raw, 'skill-route')
    skillCatalog = catalog
    return { catalog, path: file, root: skillRouteDir, error: null as string | null }
  } catch (error) {
    return {
      catalog: skillCatalog,
      path: file,
      root: skillRouteDir,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Read SKILL-ROUTE's derived `data/skill-map.json` (Agent routing map). Missing,
 * malformed or unsupported maps return `map: null` plus a readable error.
 */
export async function readSkillMap() {
  const file = `${skillRouteDir}/data/skill-map.json`
  try {
    const raw = JSON.parse(decode(await tjs.readFile(file)))
    const map = normalizeSkillMap(raw)
    return { map, path: file, root: skillRouteDir, error: null as string | null }
  } catch (error) {
    return {
      map: null as SkillMap | null,
      path: file,
      root: skillRouteDir,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

const DOC_LIMIT = 400_000

function pathInside(file: string, root: string): boolean {
  if (!root) return false
  const base = root.endsWith('/') ? root.slice(0, -1) : root
  return file === base || file.startsWith(`${base}/`)
}

/**
 * Read one SKILL.md (or one heading section) for MCP `read_skill`. Only paths
 * listed in the map roots / SKILL-ROUTE root are allowed; the current content
 * is hashed and compared with the map's source hash to report `stale`.
 */
export async function readSkillSection(
  skill: SkillMapEntry,
  roots: SkillMapRoot[],
  sectionTitle?: string,
): Promise<SkillReadResult> {
  const file = skill.path
  if (!file || !file.endsWith('.md')) throw new Error('Not a markdown file')
  const allowed = [...roots.map((root) => root.path), skillRouteDir].filter(Boolean)
  if (!allowed.some((root) => pathInside(file, root))) {
    throw new Error('Outside the scanned roots')
  }
  let bytes: Uint8Array
  try {
    bytes = await tjs.readFile(file)
  } catch (error) {
    throw new Error(
      `Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  const truncated = bytes.byteLength > DOC_LIMIT
  const fullRaw = decode(bytes)
  const raw = truncated ? decode(bytes.slice(0, DOC_LIMIT)) : fullRaw
  const fileHash = hashSkillContent(fullRaw)
  const sliced = skillSectionSlice(raw, sectionTitle)
  return {
    skill: { id: skill.id, name: skill.name, path: file },
    section: sliced.section,
    stale: fileHash !== skill.hash,
    hash: { map: skill.hash, file: fileHash },
    truncated,
    body: sliced.body,
    bytes: bytes.byteLength,
  }
}

/** Read one SKILL.md for the preview pane (bounded — skills can be huge). */
export async function readSkillDoc(path: string, home: string) {
  const allowed = [skillRouteDir, home].filter(Boolean)
  if (!path.endsWith('.md')) return { ok: false, path, body: '', truncated: false, error: 'Not a markdown file' }
  if (!allowed.some((root) => root && path.startsWith(root))) {
    return { ok: false, path, body: '', truncated: false, error: 'Outside the scanned roots' }
  }
  try {
    const bytes = await tjs.readFile(path)
    const truncated = bytes.byteLength > DOC_LIMIT
    const raw = decode(truncated ? bytes.slice(0, DOC_LIMIT) : bytes)
    // SKILL.md files start with YAML frontmatter; show the prose, not the metadata.
    const body = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.test(raw) ? raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '') : raw
    return { ok: true, path, body, truncated }
  } catch (error) {
    return {
      ok: false,
      path,
      body: '',
      truncated: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Point the catalog at another SKILL-ROUTE checkout. */
export function currentSkillRoot(): string {
  return skillRouteDir
}

export async function setSkillRoot(app: TinyApp, path: string): Promise<string> {
  const next = path.trim()
  if (!next) return skillRouteDir
  skillRouteDir = next
  await app.store.set(SKILL_ROUTE_DIR_KEY, next)
  return skillRouteDir
}
