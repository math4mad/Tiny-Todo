import {
  Bot,
  Database,
  ListTodo,
  SquareKanban,
  StickyNote,
  Waypoints,
} from 'lucide-react'
import type { ComponentType } from 'react'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'

interface Feature {
  icon: ComponentType<{ className?: string }>
  tag: string
  title: string
  desc: string
  span: string
}

const FEATURES: Feature[] = [
  {
    icon: ListTodo,
    tag: 'Tasks',
    title: 'Things 风格清单',
    desc: 'Inbox / Today / Upcoming / Anytime / Someday / Logbook 六个视图。快速添加支持 #项目、@情境、!优先级与日期短语，输入一行就落库。',
    span: 'lg:col-span-2',
  },
  {
    icon: Waypoints,
    tag: 'Workflow',
    title: 'Proposals 与六步模板',
    desc: '把想法拆成提案、阶段卡与子提案；③ /to-tickets 拆出的子层独立成列，箭头只从父卡指向子提案。',
    span: '',
  },
  {
    icon: SquareKanban,
    tag: 'Board',
    title: '看板与拖拽',
    desc: '同一批任务在看板里流转，状态实时回写清单与提案完成度。',
    span: '',
  },
  {
    icon: StickyNote,
    tag: 'Notes',
    title: 'Markdown 备忘录',
    desc: '自研解析器支持任务列表、提示块、表格、目录与内部链接；写下 tiny-todo:// 链接就能跳回任务、项目或另一条备忘录。',
    span: 'lg:col-span-2',
  },
  {
    icon: Bot,
    tag: 'Agents',
    title: 'MCP 与 Agent 原生',
    desc: '内置本地 MCP 服务器，用标准工具读写任务、备忘录与项目，让代码助手直接参与你的待办流程。',
    span: '',
  },
  {
    icon: Database,
    tag: 'Local-first',
    title: '本地优先 + Tailnet 同步',
    desc: '数据落在本机 SQLite，随时可整体备份；通过 Tailscale 在 macOS / Windows / Linux 设备间同步，不依赖第三方云。',
    span: 'lg:col-span-2',
  },
]

/** 功能 bento 网格：每个卡片自带图标、标签与说明，首尾两张占两列保持节奏。 */
export function Features() {
  return (
    <section id="features" className="anchor-offset relative mx-auto max-w-6xl px-5 py-20">
      <SectionHeading
        eyebrow="Features"
        title="一个工作台，收下想法、任务与 Agent"
        desc="不是又一个清单 App：从随手记录到提案拆票，再到让 Agent 通过 MCP 接手，都在同一个桌面窗口里完成。"
      />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature, index) => {
          const Icon = feature.icon
          return (
            <Reveal key={feature.title} delay={index * 0.04} className={feature.span}>
              <article className="glass card-hover flex h-full flex-col rounded-2xl p-5">
                <div className="flex items-start justify-between">
                  <span className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-white/10 to-white/[0.02] text-accent">
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/30">
                    {feature.tag}
                  </span>
                </div>
                <h3 className="mt-5 text-[15.5px] font-semibold tracking-tight text-white">
                  {feature.title}
                </h3>
                <p className="mt-2 text-[13px] leading-relaxed text-white/55">{feature.desc}</p>
              </article>
            </Reveal>
          )
        })}
      </div>
    </section>
  )
}
