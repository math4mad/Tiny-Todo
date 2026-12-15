import { ArrowRight, BookOpen, Rocket, Terminal } from 'lucide-react'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { CodeBlock } from '../components/CodeBlock'

const QUICK_START = `git clone https://github.com/math4mad/Tiny-Todo.git
cd Tiny-Todo
npm install
tinyjs dev        # 原生桌面窗口；浏览器预览用 npm run dev`

const STEPS = [
  {
    icon: Terminal,
    title: '准备环境',
    desc: 'Node.js 24+、npm，以及 tinyjs CLI（TinyJS 桌面壳）。无需数据库服务，数据落在本机。',
  },
  {
    icon: Rocket,
    title: '启动应用',
    desc: 'tinyjs dev 打开原生窗口；也可以 npm run dev 在浏览器里预览前端，改代码即时热更新。',
  },
  {
    icon: BookOpen,
    title: '按教程上手',
    desc: '从第一条任务到用 MCP 接入 Agent，教程按场景拆好了步骤与可复制命令。',
  },
]

/** 快速开始：三步说明 + 可复制命令 + 指向完整教程。 */
export function QuickStart() {
  return (
    <section id="quickstart" className="anchor-offset relative py-20">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading
          eyebrow="Quick start"
          title="几分钟内跑起来"
          desc="本地优先意味着没有注册和云端初始化：clone、安装、启动，你的工作台就已经在桌面上了。"
        />

        <div className="grid gap-6 lg:grid-cols-[1fr_1.05fr]">
          <Reveal className="space-y-4">
            {STEPS.map((step, index) => {
              const Icon = step.icon
              return (
                <div key={step.title} className="glass card-hover flex gap-4 rounded-2xl p-4.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <h3 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                      <span className="font-mono text-[11px] text-white/35">0{index + 1}</span>
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/55">
                      {step.desc}
                    </p>
                  </div>
                </div>
              )
            })}
          </Reveal>

          <Reveal delay={0.08} className="space-y-4">
            <CodeBlock code={QUICK_START} label="quickstart" />
            <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
              <div>
                <div className="text-[12.5px] font-medium text-white">还需要更细的步骤？</div>
                <div className="mt-0.5 text-[11.5px] text-white/45">
                  教程覆盖任务、看板、Proposals、Memos、MCP、同步与部署。
                </div>
              </div>
              <a
                href="./tutorial.html#install"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[12px] text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                打开使用教程
                <ArrowRight className="size-3.5" />
              </a>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
