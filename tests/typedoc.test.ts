import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TYPES_FILE = path.join(ROOT, 'src/shared/types.ts')

const EXPORT_DECL =
  /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|class|interface|type|enum)\b/

/**
 * 找到 `src/shared/types.ts` 里所有顶层导出声明，并检查它前面是否紧挨着
 * 一个独立的 `/** … * /` JSDoc 块（空行也会让 TypeDoc 认为注释不属于该声明）。
 */
function exportsMissingJsdoc(source: string): string[] {
  const lines = source.split('\n')
  const missing: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!EXPORT_DECL.test(line)) continue
    const name = line.match(/^export\s+(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/)?.[1] ?? line.trim()
    const prev = i - 1
    let hasJsdoc = false
    if (prev >= 0 && lines[prev].trim().endsWith('*/')) {
      let start = prev
      while (start >= 0 && !lines[start].includes('/*')) start -= 1
      if (start >= 0 && lines[start].includes('/**')) hasJsdoc = true
    }
    if (!hasJsdoc) missing.push(`${i + 1}: ${name}`)
  }
  return missing
}

describe('typedoc 文档链路', () => {
  it('src/shared/types.ts 的每个顶层导出声明前都有 JSDoc', () => {
    const source = readFileSync(TYPES_FILE, 'utf8')
    const missing = exportsMissingJsdoc(source)
    expect(missing, `缺少 JSDoc 的导出声明：\n${missing.join('\n')}`).toEqual([])
  })

  it('typedoc.json 指向数据模型入口并输出到 docs/api', () => {
    const configPath = path.join(ROOT, 'typedoc.json')
    expect(existsSync(configPath)).toBe(true)
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
      entryPoints?: string[]
      out?: string
      tsconfig?: string
    }
    expect(config.entryPoints).toContain('src/shared/types.ts')
    expect(config.out?.replace(/\/+$/, '')).toBe('docs/api')
    expect(config.tsconfig).toBe('tsconfig.app.json')
    expect(existsSync(path.join(ROOT, 'tsconfig.app.json'))).toBe(true)
  })

  it('package.json 提供 docs 脚本并锁定 TypeDoc 与 TS 6 别名', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(pkg.scripts?.docs).toContain('typedoc')
    expect(pkg.scripts?.docs).toContain('scripts/typedoc-register.mjs')
    expect(pkg.devDependencies?.typedoc).toBe('0.28.20')
    expect(pkg.devDependencies?.['typescript-docs']).toBe('npm:typescript@6.0.3')
    expect(existsSync(path.join(ROOT, 'scripts/typedoc-register.mjs'))).toBe(true)
    expect(existsSync(path.join(ROOT, 'scripts/typedoc-loader.mjs'))).toBe(true)
  })

  it('.gitignore 忽略生成物 docs/api', () => {
    const ignore = readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
    expect(ignore.split('\n').map((line) => line.trim())).toContain('docs/api/')
  })
})
