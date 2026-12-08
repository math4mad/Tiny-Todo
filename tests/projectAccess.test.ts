import { describe, expect, it } from 'vitest'
import { isKnownRepo } from '../backend/projectAccess'
import { emptyLibrary, type Library } from '../src/shared/types'

function withProject(overrides: Partial<Library['projects'][number]> = {}): Library {
  const library = emptyLibrary()
  library.projects.push({
    id: 'proj_1',
    key: 'tinytodo',
    title: 'TinyTodo',
    notes: '',
    color: '#0a84ff',
    area: null,
    repo: { kind: 'local', target: '/Users/me/Tiny-Todo' },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    deletedAt: null,
    ...overrides,
  })
  return library
}

describe('project api access', () => {
  it('allows a repo the library already points at', () => {
    expect(isKnownRepo(withProject(), 'local', '/Users/me/Tiny-Todo')).toBe(true)
  })

  it('refuses paths that were never registered', () => {
    expect(isKnownRepo(withProject(), 'local', '/etc')).toBe(false)
    expect(isKnownRepo(withProject(), 'local', '/Users/me/Tiny-Todo/../..')).toBe(false)
    expect(isKnownRepo(withProject(), 'local', '   ')).toBe(false)
    expect(isKnownRepo(emptyLibrary(), 'local', '/Users/me/Tiny-Todo')).toBe(false)
  })

  it('matches the repo kind, not just the path', () => {
    expect(isKnownRepo(withProject(), 'remote', '/Users/me/Tiny-Todo')).toBe(false)
  })

  it('ignores deleted projects', () => {
    expect(
      isKnownRepo(withProject({ deletedAt: new Date().toISOString() }), 'local', '/Users/me/Tiny-Todo'),
    ).toBe(false)
  })

  it('accepts remote checkouts once registered', () => {
    const library = withProject({ repo: { kind: 'remote', target: 'https://github.com/me/x.git' } })
    expect(isKnownRepo(library, 'remote', 'https://github.com/me/x.git')).toBe(true)
    expect(isKnownRepo(library, 'local', 'https://github.com/me/x.git')).toBe(false)
  })
})
