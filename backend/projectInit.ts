// Stage 33 — the filesystem half of "initialise a project in the app".
//
// The rules and the bytes live in `src/shared/projectInit.ts` (pure, unit
// tested); this module only looks at the disk, writes what is missing and, when
// asked, runs `git init`. It never overwrites an existing file: a folder that
// already has a README keeps it, and the plan says so.
import {
  basename,
  buildPlan,
  initFiles,
  initPrompt,
  type InitInput,
  type InitPlan,
  type InitResult,
} from '../src/shared/projectInit'
import type { Library } from '../src/shared/types'

const decoder = new TextDecoder()

async function statOf(path: string): Promise<{ exists: boolean; isDir: boolean }> {
  try {
    const stat = await tjs.stat(path)
    return { exists: true, isDir: stat.isDirectory }
  } catch {
    return { exists: false, isDir: false }
  }
}

async function listDir(path: string): Promise<string[]> {
  try {
    const names: string[] = []
    for await (const entry of await tjs.readDir(path)) names.push(entry.name)
    return names
  } catch {
    return []
  }
}

async function exists(path: string): Promise<boolean> {
  return (await statOf(path)).exists
}

export function expandHome(target: string, home: string): string {
  const trimmed = String(target ?? '').trim()
  if (trimmed === '~') return home
  if (trimmed.startsWith('~/')) return `${home}/${trimmed.slice(2)}`
  return trimmed.replace(/\/+$/, '')
}

async function isGitRepo(dir: string): Promise<boolean> {
  const stat = await statOf(`${dir}/.git`)
  return stat.exists
}

export interface PlanOptions {
  home: string
  library: Library
}

/** Dry run — what the dialog shows before anything is written. */
export async function planProjectInit(
  input: InitInput,
  options: PlanOptions,
): Promise<InitPlan> {
  const dir = expandHome(input.path, options.home)
  const stat = await statOf(dir)
  const existing = stat.isDir ? await listDir(dir) : []
  return buildPlan({ ...input, path: dir }, {
    dir,
    existing,
    folderExists: stat.exists,
    isDir: stat.isDir,
    isGitRepo: stat.isDir ? await isGitRepo(dir) : false,
    library: options.library,
  })
}

/** Write the missing files. Existing ones are reported in `skipped`. */
export async function runProjectInit(
  input: InitInput,
  options: PlanOptions,
): Promise<InitResult> {
  const plan = await planProjectInit(input, options)
  const base: InitResult = {
    ok: false,
    path: plan.path,
    key: plan.key,
    created: [],
    skipped: [],
    gitInitialised: false,
    prompt: initPrompt({
      path: plan.path,
      title: plan.title,
      key: plan.key,
      stack: input.stack,
      isGitRepo: plan.isGitRepo,
    }),
  }
  if (!plan.canInit) {
    const blocker = plan.conflicts.find((conflict) => conflict.severity === 'block')
    return { ...base, error: blocker?.message ?? '无法初始化' }
  }

  const created: string[] = []
  const skipped: string[] = []
  try {
    await tjs.makeDir(plan.path, { recursive: true })
    for (const file of initFiles({ ...input, path: plan.path }, plan)) {
      const target = `${plan.path}/${file.rel}`
      if (await exists(target)) {
        // never clobber: a folder that already has a README keeps it
        try {
          const current = file.content === '' ? '' : decoder.decode(await tjs.readFile(target))
          if (current !== file.content) skipped.push(file.rel)
          else skipped.push(file.rel)
        } catch {
          skipped.push(file.rel)
        }
        continue
      }
      await tjs.makeDir(target.replace(/\/[^/]+$/, ''), { recursive: true })
      await tjs.writeFile(target, file.content)
      created.push(file.rel)
    }
  } catch (error) {
    return { ...base, created, skipped, error: error instanceof Error ? error.message : String(error) }
  }

  let gitInitialised = false
  if (input.git && !(await isGitRepo(plan.path))) {
    try {
      const proc = tjs.spawn(['git', 'init', '--quiet'], {
        cwd: plan.path,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const status = await proc.wait()
      gitInitialised = status.exit_status === 0
    } catch {
      gitInitialised = false
    }
  }

  return {
    ...base,
    ok: true,
    created,
    skipped,
    gitInitialised,
    prompt: initPrompt({
      path: plan.path,
      title: plan.title,
      key: plan.key,
      stack: input.stack,
      isGitRepo: plan.isGitRepo || gitInitialised,
    }),
  }
}

/** A folder name the dialog can suggest when the user picks a path. */
export function suggestTitle(path: string): string {
  return basename(path)
}
