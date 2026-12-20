import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MCP_TOOL_FAMILIES, MCP_TOOL_METADATA } from '../src/shared/mcpTools'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE_BASE = 'https://math4mad.github.io/Tiny-Todo/'
const llms = readFileSync(path.join(ROOT, 'llms.txt'), 'utf8')
const cookbook = readFileSync(path.join(ROOT, 'docs/agent-cookbook.md'), 'utf8')

describe('llms.txt agent 入口索引', () => {
  it('根目录提供 llms.txt，覆盖索引、核心概念、工作流与护栏', () => {
    expect(existsSync(path.join(ROOT, 'llms.txt'))).toBe(true)
    expect(llms.startsWith('# Tiny-Todo\n')).toBe(true)
    for (const heading of [
      '## Start here',
      '## Core concepts',
      '## Documentation',
      '## Agent workflows',
      '## MCP server',
      '## URIs and deep links',
      '## Guardrails',
      '## Verification commands',
    ]) {
      expect(llms, `llms.txt 缺少 ${heading}`).toContain(heading)
    }
    for (const concept of [
      '**Review gate**',
      '**Research**',
      '**Stage**',
      'tiny-todo://projects/<key>/tasks/<taskId>',
      '`sourceTaskId` / `sourceMemoId`',
      '`stageUri`',
      '`encodeURIComponent(filename)`',
      '`get_alignment { proposal }`',
      '`record_verification`',
      '`report_run_progress`',
      '`capabilities {}`',
    ]) {
      expect(llms, `llms.txt 缺少核心概念 ${concept}`).toContain(concept)
    }
  })

  it('站点 Markdown 直链都对应仓库真实文件（README / docs / llms.txt）', () => {
    const links = [...llms.matchAll(/\]\((https:\/\/math4mad\.github\.io\/Tiny-Todo\/[^)]+)\)/g)].map(
      (match) => match[1],
    )
    expect(links.length).toBeGreaterThan(8)
    for (const href of links) {
      if (!href.startsWith(SITE_BASE)) continue
      const rel = decodeURIComponent(href.slice(SITE_BASE.length).split('#')[0])
      if (rel === 'api/index.html') continue // TypeDoc 生成物，构建时产出
      if (rel === 'llms.txt') {
        expect(existsSync(path.join(ROOT, 'llms.txt'))).toBe(true)
        continue
      }
      expect(rel === 'README.md' || rel.startsWith('docs/'), `意外站点路径 ${href}`).toBe(true)
      expect(existsSync(path.join(ROOT, rel)), `${href} 对应 ${rel} 不存在`).toBe(true)
    }
    for (const doc of ['docs/agent-cookbook.md', 'docs/for-agents.md', 'docs/routes.md']) {
      expect(llms).toContain(`${SITE_BASE}${doc}`)
    }
  })

  it('llms.txt 的 MCP 工具清单与注册表一致（63 工具 / 11 families）', () => {
    const tools = Object.keys(MCP_TOOL_METADATA)
    expect(llms).toContain(`${tools.length} tools in ${MCP_TOOL_FAMILIES.length} families`)
    for (const tool of tools) {
      expect(llms, `llms.txt 缺少工具 ${tool}`).toContain(`\`${tool}\``)
    }
    for (const family of MCP_TOOL_FAMILIES) {
      expect(llms, `llms.txt 缺少 family ${family}`).toContain(`\`${family}\``)
    }
  })

  it('站点构建把 llms.txt / README / docs/*.md 复制到 dist，并纳入 workflow 触发路径', () => {
    const vite = readFileSync(path.join(ROOT, 'site/vite.config.ts'), 'utf8')
    for (const token of ["'llms.txt'", "'README.md'", "'docs'", ".endsWith('.md')", "'llms.txt'"]) {
      expect(vite, `site/vite.config.ts 缺少 ${token}`).toContain(token)
    }
    const workflow = readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8')
    for (const trigger of ["'llms.txt'", "'README.md'", "'docs/**/*.md'"]) {
      expect(workflow, `pages.yml paths 缺少 ${trigger}`).toContain(trigger)
    }
    const resources = readFileSync(path.join(ROOT, 'site/src/landing/Resources.tsx'), 'utf8')
    expect(resources).toContain("href: './llms.txt'")
    expect(resources).toContain('llms.txt · Agent 索引')
  })

  it('agent-cookbook 覆盖主要工作流，且相对链接都指向存在的文件', () => {
    for (const text of [
      '调研任务：来源 → finding → 报告 → follow-up',
      '六步提案：阶段 ① 对齐写回',
      '执行与验收：派单 → 进度 → 验证证据 → 人工验收 → Stage 回写',
      '人在环路：结构化提问与评审评论',
      '技能路由：`route_skills` / `read_skill`',
      '项目接入与文件夹契约',
      '写入安全与失败处理',
      '在 Tiny-Todo 仓库内工作',
      'create_task',
      '`get_alignment`',
      '`ready: true`',
      '`review: true`',
      '`record_verification`',
      '`report_run_progress`',
      '`ask_human`',
      '`Stage/StageN.md`',
      '`stageUri`',
    ]) {
      expect(cookbook, `agent-cookbook 缺少 ${text}`).toContain(text)
    }
    const relativeLinks = [...cookbook.matchAll(/\]\((\.[^)#]+)\)/g)].map((match) => match[1])
    expect(relativeLinks.length).toBeGreaterThan(3)
    for (const href of relativeLinks) {
      const target = path.resolve(ROOT, 'docs', decodeURIComponent(href))
      expect(existsSync(target), `cookbook 相对链接 ${href} 不存在`).toBe(true)
    }
  })

  it('README 与 docs/for-agents 记录 llms.txt 索引和站点 Markdown 直链', () => {
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8')
    expect(readme).toContain('llms.txt')
    expect(readme).toContain('docs/agent-cookbook.md')
    const agents = readFileSync(path.join(ROOT, 'docs/for-agents.md'), 'utf8')
    expect(agents).toContain('llms.txt')
    expect(agents).toContain('docs/agent-cookbook.md')
    expect(agents).toContain('Families (11)')
    // 所有顶层 docs/*.md 都会被站点发布（索引可选列全部）
    const topDocs = readdirSync(path.join(ROOT, 'docs')).filter((name) => name.endsWith('.md'))
    expect(topDocs).toContain('agent-cookbook.md')
    expect(topDocs.length).toBeGreaterThanOrEqual(10)
  })
})
