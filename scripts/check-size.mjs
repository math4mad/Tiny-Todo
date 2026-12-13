#!/usr/bin/env node
/**
 * Component size budget — every file under `src/components` stays at or below
 * 400 lines.
 *
 * A component that outgrows one screen of reading is hard to review, hard to
 * reason about and easy to regress. The rule is deliberately a budget, not a
 * style preference: a file over the line must be split (shell + panels + a
 * hook), like `academy/`, `rooms/` and `chat/` were.
 *
 * `LEGACY` lists files that predate the budget. They may stay above 400 lines,
 * but they may not grow: the recorded number is a ceiling, not a target. Once a
 * legacy file drops back under the budget, delete its entry — the script says
 * which ones can go.
 *
 *   node scripts/check-size.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TARGET = 'src/components'
const BUDGET = 400

/** Pre-budget files: `path -> ceiling`. Never raise a ceiling; split instead. */
const LEGACY = new Map([
  ['src/components/TaskRow.tsx', 550],
  ['src/components/GitTree.tsx', 514],
  ['src/components/DockAgent.tsx', 514],
  ['src/components/MemoEditor.tsx', 507],
  ['src/components/ProjectDocPanels.tsx', 486],
  ['src/components/LinkBoard.tsx', 471],
  ['src/components/BlackboardView.tsx', 413],
])

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

function lineCount(file) {
  const source = fs.readFileSync(file, 'utf8')
  const lines = source.split('\n')
  // A trailing newline must not count as an extra line.
  return source.endsWith('\n') ? lines.length - 1 : lines.length
}

const files = walk(path.join(ROOT, TARGET)).map((full) => ({
  rel: path.relative(ROOT, full).split(path.sep).join('/'),
  lines: lineCount(full),
}))

const violations = []
const grew = []
const shrinkCandidates = []
const stale = []

for (const file of files) {
  const ceiling = LEGACY.get(file.rel)
  if (ceiling === undefined) {
    if (file.lines > BUDGET) violations.push(file)
    continue
  }
  if (file.lines > ceiling) grew.push({ ...file, ceiling })
  else if (file.lines > BUDGET && file.lines < ceiling) {
    shrinkCandidates.push({ ...file, ceiling })
  } else if (file.lines <= BUDGET) stale.push(file)
}

for (const file of shrinkCandidates) {
  console.warn(
    `note  ${file.rel} is ${file.lines} lines (ceiling ${file.ceiling}) — lower the ceiling to ${file.lines}`,
  )
}
for (const file of stale) {
  console.warn(`note  ${file.rel} is ${file.lines} lines — remove it from LEGACY`)
}

const failed = [...violations, ...grew]
if (failed.length > 0) {
  console.error(`\nComponent size budget: ${BUDGET} lines per file (${TARGET})\n`)
  for (const file of violations) {
    console.error(`  ${file.rel}  ${file.lines} lines`)
  }
  for (const file of grew) {
    console.error(`  ${file.rel}  ${file.lines} lines (legacy ceiling ${file.ceiling}) — a legacy file grew`)
  }
  console.error(`
Split the component: keep the shell in place, move panels/dialogs into a
folder next to it and lift state + effects into a use*.ts hook.
`)
  process.exit(1)
}

console.log(`Component size budget: ${files.length} files checked, none over ${BUDGET} lines`)
