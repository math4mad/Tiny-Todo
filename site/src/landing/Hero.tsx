import { ArrowRight, Braces, Command, Database, Sparkles, Waypoints } from 'lucide-react'
import { Reveal } from '../components/Reveal'
import { GithubIcon } from '../components/GithubIcon'
import boardShot from '../../../dev-snapshot/app-board.jpeg'

const REPO_URL = 'https://github.com/math4mad/Tiny-Todo'

const CHIPS = [
  { icon: Command, label: '⌘K 命令面板' },
  { icon: Database, label: '离线 SQLite' },
  { icon: Waypoints, label: 'Proposals 六步模板' },
  { icon: Sparkles, label: 'MCP 原生' },
]

/** 首屏：渐变标题 + 真实 App 截图放进 macOS 窗口框 + 三个主要入口。 */
export function Hero() {
  return (
    <section className="relative overflow-hidden pb-20 pt-16 sm:pt-24">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-[-280px] h-[560px] w-[920px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(93,124,255,0.34),transparent)] blur-2xl" />
        <div className="absolute right-[-160px] top-[180px] h-[420px] w-[420px] rounded-full bg-[radial-gradient(closest-side,rgba(88,214,255,0.22),transparent)] blur-2xl" />
        <div className="bg-grid absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_78%)]" />
      </div>

      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <Reveal>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11.5px] text-white/70 backdrop-blur">
              <span className="size-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
              TinyJS 桌面应用 · 本地优先 · AI 协作
            </div>
            <h1 className="mt-6 text-[40px] font-semibold leading-[1.12] tracking-tight text-white sm:text-[54px]">
              把今天的事，
              <br />
              <span className="text-gradient">放进一个会思考的工作台。</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60">
              Tiny-Todo 是常驻菜单栏的桌面待办：Things 风格清单、看板、Markdown 备忘录、
              Proposals 提案流程与 MCP 接口，全部围绕一份本地 SQLite 数据。离线可用，
              也能通过 Tailscale 在你自己的设备间同步。
            </p>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="./tutorial.html"
                className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#5b7cff] to-[#3fa9ff] px-5 py-2.5 text-[13.5px] font-medium text-white shadow-[0_12px_32px_-12px_rgba(93,124,255,0.9)] transition-transform hover:-translate-y-0.5"
              >
                阅读使用教程
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </a>
              <a
                href="./api/index.html"
                className="glass inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13.5px] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Braces className="size-4 text-accent" />
                TypeDoc API 文档
              </a>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13.5px] text-white/55 transition-colors hover:text-white"
              >
                <GithubIcon className="size-4" />
                GitHub
              </a>
            </div>
            <div className="mt-8 flex flex-wrap gap-2">
              {CHIPS.map(({ icon: Icon, label }) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/50"
                >
                  <Icon className="size-3 text-accent/80" />
                  {label}
                </span>
              ))}
            </div>
          </Reveal>
        </div>

        <Reveal delay={0.14} className="relative">
          <div className="glass relative rounded-2xl p-1.5 shadow-[0_40px_120px_-40px_rgba(80,110,255,0.55)]">
            <div className="flex items-center gap-1.5 px-2.5 py-2">
              <span className="size-2.5 rounded-full bg-[#ff5f57]" />
              <span className="size-2.5 rounded-full bg-[#febc2e]" />
              <span className="size-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-2 flex-1 truncate text-center font-mono text-[10px] text-white/35">
                Tiny-Todo — Board
              </span>
            </div>
            <div className="group overflow-hidden rounded-xl border border-white/5">
              <img
                src={boardShot}
                alt="Tiny-Todo Board 看板视图截图"
                className="w-full transform-gpu transition-transform duration-500 ease-out group-hover:scale-[1.05]"
              />
            </div>
          </div>

          <div className="glass absolute -bottom-5 -left-4 hidden items-center gap-2.5 rounded-xl px-3.5 py-2.5 shadow-xl sm:flex">
            <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-300">
              ✓
            </span>
            <div>
              <div className="text-[11.5px] font-medium text-white">看板 · 29 张卡片</div>
              <div className="text-[10px] text-white/45">离线可用 · 自动保存</div>
            </div>
          </div>
          <div className="glass absolute -right-3 -top-4 hidden items-center gap-2 rounded-xl px-3 py-2 shadow-xl sm:flex">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            <span className="font-mono text-[10.5px] text-white/65">MCP connected</span>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
