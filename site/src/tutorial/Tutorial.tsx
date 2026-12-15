import { Nav } from '../components/Nav'
import { Footer } from '../components/Footer'
import { Toc, type TocItem } from './Toc'
import { ChaptersBasics } from './ChaptersBasics'
import { ChaptersWorkflow } from './ChaptersWorkflow'
import { ChaptersReference } from './ChaptersReference'

const TOC: TocItem[] = [
  { id: 'install', title: '安装与运行' },
  { id: 'concepts', title: '核心概念' },
  { id: 'tasks', title: '任务、清单与看板' },
  { id: 'proposals', title: 'Proposals 与六步模板' },
  { id: 'memos', title: 'Memos 与 Markdown' },
  { id: 'mcp', title: 'MCP 与 Agent' },
  { id: 'sync', title: '存储、同步与 Git' },
  { id: 'shortcuts', title: '键盘快捷键' },
  { id: 'typedoc', title: 'TypeDoc API 文档' },
  { id: 'deploy', title: '站点构建与部署' },
  { id: 'faq', title: '常见问题' },
]

/** 使用教程页：左侧目录 + 右侧 11 章正文，顶部复用全站导航。 */
export function Tutorial() {
  return (
    <div className="min-h-screen overflow-x-hidden">
      <Nav active="tutorial" />
      <main>
        <div className="relative border-b border-white/5">
          <div aria-hidden className="bg-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(60%_100%_at_50%_0%,black,transparent)]" />
          <div className="relative mx-auto max-w-6xl px-5 py-14">
            <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">使用教程</div>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              从第一条任务，到发布你自己的站点
            </h1>
            <p className="mt-3 max-w-2xl text-[13.5px] leading-relaxed text-white/55">
              这份教程按真实使用路径组织：先跑起来，再理解核心概念与 Proposals 六步模板，
              然后接入 MCP 与 Agent，最后看 TypeDoc 与 GitHub Pages 发布流程。
            </p>
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 lg:grid-cols-[220px_minmax(0,1fr)]">
          <Toc items={TOC} />
          <div className="min-w-0">
            <ChaptersBasics />
            <ChaptersWorkflow />
            <ChaptersReference />
          </div>
        </div>
      </main>
      <Footer />
    </div>
  )
}
