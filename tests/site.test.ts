import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = path.join(ROOT, 'site')

/** 递归读取某目录下的所有文本文件，返回 `相对路径 → 内容`。 */
function readTree(dir: string): Map<string, string> {
  const files = new Map<string, string>()
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      for (const [key, value] of readTree(full)) files.set(path.join(entry.name, key), value)
    } else if (/\.(tsx?|css|html|svg)$/.test(entry.name)) {
      files.set(entry.name, readFileSync(full, 'utf8'))
    }
  }
  return files
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')) as T
}

describe('项目主页站点契约', () => {
  it('site 骨架文件齐全', () => {
    for (const file of [
      'site/index.html',
      'site/tutorial.html',
      'site/vite.config.ts',
      'site/tsconfig.json',
      'site/src/styles.css',
      'site/public/favicon.svg',
    ]) {
      expect(existsSync(path.join(ROOT, file)), `缺少 ${file}`).toBe(true)
    }
  })

  it('根 package.json 提供 site:* 脚本，site:build 先跑 docs 再构建', () => {
    const pkg = readJson<{ scripts?: Record<string, string> }>('package.json')
    expect(pkg.scripts?.['site:dev']).toContain('vite')
    expect(pkg.scripts?.['site:typecheck']).toContain('tsc -p site/tsconfig.json')
    expect(pkg.scripts?.['site:preview']).toContain('vite preview')
    const build = pkg.scripts?.['site:build'] ?? ''
    expect(build).toContain('npm run docs')
    expect(build).toContain('vite build')
    expect(build).toContain('site/tsconfig.json')
  })

  it('GitHub Actions 在 push main / 手动触发时发布 site/dist 到 gh-pages', () => {
    const workflowPath = path.join(ROOT, '.github/workflows/pages.yml')
    expect(existsSync(workflowPath)).toBe(true)
    const workflow = readFileSync(workflowPath, 'utf8')
    expect(workflow).toContain('workflow_dispatch')
    expect(workflow).toContain('branches: [main]')
    expect(workflow).toContain('contents: write')
    expect(workflow).toContain('npm ci')
    expect(workflow).toContain('npm run site:build')
    expect(workflow).toContain('peaceiris/actions-gh-pages@v4')
    expect(workflow).toContain('publish_dir: ./site/dist')
    expect(workflow).toContain('publish_branch: gh-pages')
    expect(workflow).toContain('force_orphan: true')
  })

  it('typedoc.json 增加返回主页与教程的 navigationLinks', () => {
    const config = readJson<{ navigationLinks?: Record<string, string> }>('typedoc.json')
    expect(config.navigationLinks?.['项目主页']).toBe('../index.html')
    expect(config.navigationLinks?.['使用教程']).toBe('../tutorial.html')
  })

  it('站点源码至少有三处 api/index.html 入口（导航 / 资源卡 / 教程）', () => {
    const source = readTree(path.join(SITE, 'src'))
    expect(source.size).toBeGreaterThan(0)
    const entryFiles = [...source.entries()]
      .filter(([, content]) => content.includes('api/index.html'))
      .map(([name]) => name)
    expect(entryFiles.length, `含 api/index.html 的文件：${entryFiles.join(', ')}`).toBeGreaterThanOrEqual(3)
  })

  it('落地页与教程覆盖需求要求的模块', () => {
    const landing = [...readTree(path.join(SITE, 'src/landing')).values()].join('\n')
    for (const text of ['使用教程', 'API 文档', 'GitHub', 'Proposals', 'MCP', '快速开始']) {
      expect(landing, `落地页缺少「${text}」`).toContain(text)
    }
    const tutorial = [...readTree(path.join(SITE, 'src/tutorial')).values()].join('\n')
    for (const text of [
      '安装与运行',
      '核心概念',
      '任务、清单与看板',
      'Proposals 与六步模板',
      'Memos 与 Markdown',
      'MCP 与 Agent',
      '存储、同步与 Git',
      '键盘快捷键',
      'TypeDoc API 文档',
      '站点构建与部署',
      '常见问题',
    ]) {
      expect(tutorial, `教程缺少章节「${text}」`).toContain(text)
    }
  })

  it('工作流静态页存在、进入站点构建，并被主页导航与落地页链接', () => {
    const workflowPath = path.join(SITE, 'workflow.html')
    expect(existsSync(workflowPath), '缺少 site/workflow.html').toBe(true)
    const workflow = readFileSync(workflowPath, 'utf8')
    for (const text of [
      '核心闭环',
      '聚合问题',
      '附属上下文',
      '编码过程',
      '写回结果报告',
      '提交信息',
      'Task · 任务卡片',
      'Proposal · 总卡片',
      '问题拷问（对齐',
      '/grill-with-docs',
      '/to-tickets',
      '/implement',
      '↳ Part of',
      'child n/m',
    ]) {
      expect(workflow, `工作流页缺少「${text}」`).toContain(text)
    }
    const viteConfig = readFileSync(path.join(SITE, 'vite.config.ts'), 'utf8')
    expect(viteConfig).toContain("workflow: path.resolve(SITE_ROOT, 'workflow.html')")
    const landing = [...readTree(path.join(SITE, 'src/landing')).values()].join('\n')
    expect(landing).toContain('./workflow.html')
    for (const text of ['从问题到提交', '聚合问题', '附属上下文', '外部 Agent 编码', '结果报告', '提交信息']) {
      expect(landing, `落地页缺少工作流说明「${text}」`).toContain(text)
    }
    const nav = readFileSync(path.join(SITE, 'src/components/Nav.tsx'), 'utf8')
    expect(nav).toContain('./workflow.html')
  })

  it('README 与 docs/for-agents.md 记录主页与 TypeDoc 站点入口', () => {
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8')
    expect(readme).toContain('https://math4mad.github.io/Tiny-Todo/')
    expect(readme).toContain('tutorial.html')
    const agents = readFileSync(path.join(ROOT, 'docs/for-agents.md'), 'utf8')
    expect(agents).toContain('npm run site:build')
    expect(agents).toContain('.github/workflows/pages.yml')
    expect(agents).toContain('gh-pages')
  })
})
