import { GithubIcon } from './GithubIcon'

const REPO_URL = 'https://github.com/math4mad/Tiny-Todo'

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: '站点',
    links: [
      { label: '项目主页', href: './index.html' },
      { label: '工作流图解', href: './workflow.html' },
      { label: '使用教程', href: './tutorial.html' },
      { label: '快捷键', href: './tutorial.html#shortcuts' },
      { label: 'API 文档（TypeDoc）', href: './api/index.html' },
    ],
  },
  {
    title: '文档',
    links: [
      { label: 'MCP 与 Agent', href: './tutorial.html#mcp' },
      { label: 'Proposals 六步模板', href: './tutorial.html#proposals' },
      { label: '站点构建与部署', href: './tutorial.html#deploy' },
      { label: 'README', href: `${REPO_URL}/blob/main/README.md` },
    ],
  },
  {
    title: '仓库',
    links: [
      { label: 'GitHub', href: REPO_URL },
      { label: 'docs/for-agents.md', href: `${REPO_URL}/blob/main/docs/for-agents.md` },
      { label: 'Stage 记录', href: `${REPO_URL}/tree/main/Stage` },
      { label: 'TypeDoc 配置', href: `${REPO_URL}/blob/main/typedoc.json` },
    ],
  },
]

/** 全站共用页脚：站点地图 + 仓库链接 + 发布说明。 */
export function Footer() {
  return (
    <footer className="border-t border-white/5 bg-[#04060b]">
      <div className="mx-auto max-w-6xl px-5 py-14">
        <div className="grid gap-10 md:grid-cols-[1.3fr_repeat(3,1fr)]">
          <div>
            <div className="flex items-center gap-2.5">
              <img src="./favicon.svg" alt="" className="size-7 rounded-lg" />
              <span className="text-[15px] font-semibold tracking-tight text-white">Tiny-Todo</span>
            </div>
            <p className="mt-3 max-w-xs text-[12.5px] leading-relaxed text-white/45">
              本地优先的桌面待办与 AI 协作工作台：清单、看板、Proposals、Memos 与 MCP，
              全部围绕一份你自己掌控的数据。
            </p>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] text-white/55 transition-colors hover:text-white"
            >
              <GithubIcon className="size-3.5" />
              math4mad/Tiny-Todo
            </a>
          </div>

          {COLUMNS.map((column) => (
            <div key={column.title}>
              <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/35">
                {column.title}
              </h3>
              <ul className="mt-3 space-y-2">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      target={link.href.startsWith('http') ? '_blank' : undefined}
                      rel={link.href.startsWith('http') ? 'noreferrer' : undefined}
                      className="text-[12.5px] text-white/55 transition-colors hover:text-white"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-white/5 pt-6 text-[11.5px] text-white/35 sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 Tiny-Todo · Built with TinyJS, React, Tailwind CSS &amp; Motion</span>
          <span>GitHub Actions → gh-pages · TypeDoc API 入口在导航「API 文档」</span>
        </div>
      </div>
    </footer>
  )
}
