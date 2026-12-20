import { ArrowUpRight, BookOpen, Braces, Bot, FileText } from 'lucide-react'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { GithubIcon } from '../components/GithubIcon'

const REPO_URL = 'https://github.com/math4mad/Tiny-Todo'

const RESOURCES = [
  {
    icon: BookOpen,
    title: '使用教程',
    desc: '从安装、核心概念到 Proposals、MCP、同步与快捷键的中文上手路径。',
    href: './tutorial.html',
    linkLabel: '阅读教程',
    local: true,
  },
  {
    icon: Braces,
    title: 'TypeDoc API 文档',
    desc: 'src/shared/types.ts 的完整类型说明，由 TypeDoc 从 JSDoc 生成并随站点发布。',
    href: './api/index.html',
    linkLabel: '打开 API 文档',
    local: true,
  },
  {
    icon: FileText,
    title: 'llms.txt · Agent 索引',
    desc: '给外部 Agent 的入口：核心概念、MCP 工具、URI 与工作流；站点同时发布 README 与 docs/*.md 的 Markdown 直链，按需取页。',
    href: './llms.txt',
    linkLabel: '打开 llms.txt',
    local: true,
  },
  {
    icon: Bot,
    title: 'MCP 与 Agent 指南',
    desc: '如何在项目里接入 Tiny-Todo MCP 服务器，以及 agent 应遵守的约定（docs/for-agents.md）。',
    href: `${REPO_URL}/blob/main/docs/for-agents.md`,
    linkLabel: '查看指南',
    local: false,
  },
  {
    icon: GithubIcon,
    title: 'GitHub 仓库',
    desc: '源码、Stage 决策记录、Issue 与发布信息；欢迎 star 和提 PR。',
    href: REPO_URL,
    linkLabel: '前往仓库',
    local: false,
  },
]

/** 文档与资源入口：把教程、TypeDoc、MCP 指南和仓库放在同一屏。 */
export function Resources() {
  return (
    <section id="resources" className="anchor-offset relative mx-auto max-w-6xl px-5 py-20">
      <SectionHeading
        eyebrow="Resources"
        title="文档与入口"
        desc="所有入口都在同一个站点里，GitHub Actions 每次构建都会把 TypeDoc 一并发布到 gh-pages。"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {RESOURCES.map((resource, index) => {
          const Icon = resource.icon
          return (
            <Reveal key={resource.title} delay={index * 0.05}>
              <a
                href={resource.href}
                target={resource.local ? undefined : '_blank'}
                rel={resource.local ? undefined : 'noreferrer'}
                className="glass card-hover group flex h-full flex-col rounded-2xl p-5"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-white/10 to-white/[0.02] text-accent">
                    <Icon className="size-[18px]" />
                  </span>
                  <ArrowUpRight className="size-4 text-white/30 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-white">{resource.title}</h3>
                <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-white/55">
                  {resource.desc}
                </p>
                <span className="mt-4 text-[12px] font-medium text-accent">{resource.linkLabel} →</span>
              </a>
            </Reveal>
          )
        })}
      </div>

      <Reveal delay={0.1}>
        <div className="glass relative mt-10 overflow-hidden rounded-3xl px-6 py-10 text-center sm:px-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_200px_at_50%_0%,rgba(93,124,255,0.22),transparent)]"
          />
          <div className="relative">
            <FileText className="mx-auto size-6 text-accent" />
            <h3 className="mt-4 text-2xl font-semibold tracking-tight text-white">
              把下一件事，交给 Tiny-Todo
            </h3>
            <p className="mx-auto mt-2 max-w-xl text-[13px] leading-relaxed text-white/55">
              先把应用跑起来，再看一遍教程；需要让 Agent 参与时，打开 MCP 服务器就能开始。
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <a
                href="./tutorial.html"
                className="rounded-xl bg-white px-5 py-2.5 text-[13px] font-medium text-[#0b1020] transition-transform hover:-translate-y-0.5"
              >
                开始阅读教程
              </a>
              <a
                href="./api/index.html"
                className="glass rounded-xl px-5 py-2.5 text-[13px] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
              >
                API 文档
              </a>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  )
}
