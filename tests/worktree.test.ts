import { describe, expect, it } from 'vitest'
import {
  classifyWorktreeGitError,
  parseWorktreeList,
  worktreePathTail,
} from '../src/shared/worktrees'
import { linkedWorktreeMainPath, parseGitdirPointer } from '../src/shared/projectScan'

const PORCELAIN = [
  'worktree /repo',
  'HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'branch refs/heads/main',
  '',
  'worktree /repo-linked',
  'HEAD bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  'branch refs/heads/Agent-Self-Evolve',
  '',
  'worktree /repo-detached',
  'HEAD cccccccccccccccccccccccccccccccccccccccc',
  'detached',
  '',
  'worktree /repo-bare',
  'HEAD dddddddddddddddddddddddddddddddddddddddd',
  'bare',
  '',
  'worktree /repo-locked',
  'HEAD eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  'branch refs/heads/locked',
  'locked lock reason',
  '',
  'worktree /repo-missing',
  'HEAD ffffffffffffffffffffffffffffffffffffffff',
  'branch refs/heads/gone',
  'prunable gitdir file points to non-existent location',
  '',
].join('\n')

describe('parseWorktreeList', () => {
  it('parses main, linked, detached, bare, locked and prunable blocks', () => {
    const trees = parseWorktreeList(PORCELAIN)
    expect(trees).toHaveLength(6)
    expect(trees[0]).toMatchObject({ path: '/repo', branch: 'main', isMain: true })
    expect(trees[1]).toMatchObject({
      path: '/repo-linked',
      branch: 'Agent-Self-Evolve',
      isMain: false,
      dirty: false,
    })
    expect(trees[2]).toMatchObject({ path: '/repo-detached', branch: null, detached: true })
    expect(trees[3]).toMatchObject({ path: '/repo-bare', bare: true, branch: null })
    expect(trees[4]).toMatchObject({ locked: 'lock reason' })
    expect(trees[5]).toMatchObject({ prunable: true, branch: 'gone' })
  })

  it('ignores empty input and missing worktree lines', () => {
    expect(parseWorktreeList('')).toEqual([])
    expect(parseWorktreeList('HEAD abc\nbranch refs/heads/main\n')).toEqual([])
  })
})

describe('classifyWorktreeGitError', () => {
  it('maps git errors to structured worktree codes', () => {
    expect(
      classifyWorktreeGitError(
        "fatal: 'Agent-Self-Evolve' is already checked out at '/repo-linked'",
      ),
    ).toBe('branch_checked_out')
    expect(classifyWorktreeGitError("fatal: '/repo-new' already exists")).toBe('path_exists')
    expect(
      classifyWorktreeGitError(
        "fatal: '/repo-linked' contains modified or untracked files, use --force to delete it",
      ),
    ).toBe('dirty')
    expect(
      classifyWorktreeGitError('fatal: cannot remove a locked working tree, lock reason: busy'),
    ).toBe('locked')
    expect(classifyWorktreeGitError("fatal: '/x' is not a working tree")).toBe('not_found')
    expect(classifyWorktreeGitError('fatal: not a valid branch name: bad..name')).toBe(
      'branch_invalid',
    )
    expect(classifyWorktreeGitError('fatal: something else')).toBe('git_failed')
  })
})

describe('worktree path helpers', () => {
  it('keeps the last path segment for chip labels', () => {
    expect(worktreePathTail('/Users/me/Tiny-Todo/')).toBe('Tiny-Todo')
    expect(worktreePathTail('Tiny-PM')).toBe('Tiny-PM')
  })

  it('recognizes a linked worktree pointer and its main tree', () => {
    const pointer = parseGitdirPointer(
      'gitdir: /Users/mac/Programming/TinyJS/Tiny-Todo/.git/worktrees/Tiny-PM\n',
    )
    expect(pointer).toBe('/Users/mac/Programming/TinyJS/Tiny-Todo/.git/worktrees/Tiny-PM')
    expect(linkedWorktreeMainPath(pointer!)).toBe('/Users/mac/Programming/TinyJS/Tiny-Todo')
  })

  it('returns null for a normal .git directory or non-worktree gitdir', () => {
    expect(parseGitdirPointer('not a pointer')).toBeNull()
    expect(linkedWorktreeMainPath('/Users/me/repo/.git')).toBeNull()
    expect(linkedWorktreeMainPath('/Users/me/repo.git/worktrees/name')).toBeNull()
  })
})
