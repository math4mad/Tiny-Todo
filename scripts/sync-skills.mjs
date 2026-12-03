#!/usr/bin/env node
/**
 * Bake the SKILL-ROUTE catalog into the app.
 *
 *   node scripts/sync-skills.mjs [--from <SKILL-ROUTE dir>]
 *
 * Reads `<dir>/data/skills.json` (the product of `node src/cli.mjs scan`),
 * slims it down to what the Skill browser needs, assigns every skill a stable
 * id, and writes `src/data/skill-catalog.json`.
 *
 * The live catalog is re-read from disk by the backend at runtime
 * (`skills:load`), so this snapshot is only the offline/browser fallback and
 * the thing that makes the app work on a machine without SKILL-ROUTE.
 */
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

const repoRoot = path.resolve(import.meta.dirname, '..')

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  return index > 0 ? process.argv[index + 1] : fallback
}

const from = path.resolve(
  arg('from', process.env.SKILL_ROUTE_DIR ?? path.join(os.homedir(), 'Programming/SKILL-ROUTE')),
)
const outFile = path.join(repoRoot, 'src/data/skill-catalog.json')

function slugify(input, fallback = '') {
  const slug = String(input)
    .trim()
    .toLowerCase()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return slug || fallback
}

function makeId(rootId, relDir) {
  return `sk_${slugify(`${rootId}-${relDir}`, 'skill')}`
}

export function slimCatalog(raw) {
  const categories = new Map((raw.results ?? []).map((r) => [r.name, r.category ?? null]))
  const seen = new Set()
  const skills = []

  for (const skill of raw.skills ?? []) {
    const relDir = String(skill.relDir ?? skill.name ?? '')
    const rootId = String(skill.rootId ?? 'repo')
    let id = makeId(rootId, relDir)
    let suffix = 2
    while (seen.has(id)) id = `${makeId(rootId, relDir)}-${suffix++}`
    seen.add(id)

    const category = categories.get(skill.name) ?? null
    skills.push({
      id,
      name: String(skill.name ?? relDir),
      description: String(skill.description ?? ''),
      rootId,
      relDir,
      path: String(skill.path ?? ''),
      bytes: Number(skill.bytes) || 0,
      mtime: String(skill.mtime ?? ''),
      hash: String(skill.hash ?? ''),
      copyCount: Number(skill.copyCount) || 1,
      headings: Array.isArray(skill.headings)
        ? skill.headings.map((h) => (typeof h === 'string' ? h : h.text)).filter(Boolean).slice(0, 60)
        : [],
      categoryId: String(category?.id ?? 'other'),
      categoryLabel: String(category?.label ?? category?.id ?? 'other'),
      source: String(category?.by ?? 'rules'),
    })
  }

  skills.sort(
    (a, b) =>
      a.categoryId.localeCompare(b.categoryId) ||
      a.name.localeCompare(b.name) ||
      a.relDir.localeCompare(b.relDir),
  )

  const groups = (raw.groups ?? []).map((group) => ({
    id: String(group.id),
    label: String(group.label ?? group.id),
    count: Number(group.count) || (Array.isArray(group.skills) ? group.skills.length : 0),
  }))

  return {
    scannedAt: String(raw.scannedAt ?? new Date().toISOString()),
    provider: String(raw.provider ?? 'rules'),
    degraded: Boolean(raw.degraded),
    groups,
    skills,
  }
}

async function main() {
  const source = path.join(from, 'data/skills.json')
  let raw
  try {
    raw = JSON.parse(await fs.readFile(source, 'utf8'))
  } catch (error) {
    console.error(`Cannot read ${source}: ${error.message}`)
    process.exitCode = 1
    return
  }

  const catalog = slimCatalog(raw)
  await fs.mkdir(path.dirname(outFile), { recursive: true })
  await fs.writeFile(`${outFile}`, `${JSON.stringify(catalog, null, 0)}\n`)
  console.log(
    `Wrote ${path.relative(repoRoot, outFile)} — ${catalog.skills.length} skills, ${catalog.groups.length} groups (${catalog.provider}${catalog.degraded ? ', degraded' : ''})`,
  )
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  await main()
}
