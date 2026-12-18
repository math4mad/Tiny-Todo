import {
  ArrowRight,
  Bot,
  CircleCheck,
  ClipboardList,
  FileText,
  GitCommitHorizontal,
  Link2,
  ListTodo,
  StickyNote,
  Waypoints,
} from 'lucide-react'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'

const FLOW = [
  {
    icon: ClipboardList,
    step: '01',
    title: '聚合问题',
    desc: 'Task 的标题 + notes，或 Proposal 的 goal：把问题写成交给 Agent 的提示词。',
  },
  {
    icon: Link2,
    step: '02',
    title: '附属上下文',
    desc: '项目、标签、日期、checklist、memo 与 tiny-todo:// 链接一起挂在卡片上。',
  },
  {
    icon: Bot,
    step: '03',
    title: '外部 Agent 编码',
    desc: 'Agent 在编程环境里读仓库、改代码、跑测试；Tiny-Todo 不替它写代码。',
  },
  {
    icon: StickyNote,
    step: '04',
    title: '写回结果报告',
    desc: '经 MCP 写回验证结果、Review、Retro memo，并更新 checklist 与状态。',
  },
  {
    icon: GitCommitHorizontal,
    step: '05',
    title: '写回提交信息',
    desc: 'commit / machine / model 回填任务卡，Git 标签页按 sha 关联提交。',
  },
]

const LEVELS = [
  {
    icon: ListTodo,
    key: '1 · Task',
    title: '单任务卡片',
    desc: '适合边界清晰的单个任务。提示词、上下文、结果报告与提交信息都在同一张卡上，走完一轮任务闭环。',
    href: './workflow.html#task',
    accent: 'text-sky-300',
  },
  {
    icon: Waypoints,
    key: '2 · Proposals',
    title: '聚合任务卡片',
    desc: '复杂任务的总卡片：拆成多张 Task 分别执行，每步各有自己的结果报告与提交信息，总卡片实时聚合显示进度。',
    href: './workflow.html#proposal',
    accent: 'text-amber-300',
  },
  {
    icon: FileText,
    key: '3 · 六步模板',
    title: '先拷问，再分解',
    desc: '基于 Matt Pocock Skills 的 Main Flow，在 Proposals 之上增加问题拷问（对齐过程），再写 Spec、拆票、实现、双轴评审与复盘。',
    href: './workflow.html#flow',
    accent: 'text-violet-300',
  },
]

/** 落地页工作流区块：五步核心闭环 + 三种粒度入口，指向完整静态图解页。 */
export function Workflow() {
  return (
    <section id="workflow" className="anchor-offset relative mx-auto max-w-6xl px-5 py-20">
      <SectionHeading
        eyebrow="Workflow"
        title="从问题到提交，一张卡片走完闭环"
        desc="Tiny-Todo 最重要的特色：聚合问题（提示词）、附属上下文、由外部 Agent 在编程环境里编码、写回结果报告与提交信息。简单任务用 Task，复杂任务用 Proposals 聚合，想先对齐问题就用六步模板。"
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {FLOW.map((item, index) => {
          const Icon = item.icon
          return (
            <Reveal key={item.title} delay={index * 0.04}>
              <article className="glass card-hover relative h-full rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-white/10 to-white/[0.02] text-accent">
                    <Icon className="size-4" />
                  </span>
                  <span className="font-mono text-[10px] tracking-[0.18em] text-white/30">
                    {item.step}
                  </span>
                </div>
                <h3 className="mt-4 text-[14px] font-semibold tracking-tight text-white">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-white/55">{item.desc}</p>
              </article>
            </Reveal>
          )
        })}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {LEVELS.map((level, index) => {
          const Icon = level.icon
          return (
            <Reveal key={level.title} delay={index * 0.05}>
              <a
                href={level.href}
                className="glass card-hover group flex h-full flex-col rounded-2xl p-5"
              >
                <div className="flex items-center gap-2">
                  <Icon className={`size-4 ${level.accent}`} />
                  <span className={`font-mono text-[10px] uppercase tracking-[0.16em] ${level.accent}`}>
                    {level.key}
                  </span>
                </div>
                <h3 className="mt-3 text-[15px] font-semibold tracking-tight text-white">
                  {level.title}
                </h3>
                <p className="mt-2 flex-1 text-[12.5px] leading-relaxed text-white/55">
                  {level.desc}
                </p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] text-white/65 transition-colors group-hover:text-white">
                  查看图解
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </a>
            </Reveal>
          )
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5">
        <div className="flex items-start gap-2.5">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
          <div>
            <div className="text-[12.5px] font-medium text-white">完整工作流图解（静态页）</div>
            <div className="mt-0.5 text-[11.5px] leading-relaxed text-white/45">
              四张 SVG 图 + 步骤 + 对照表：核心闭环、Task 卡片、Proposals 聚合、六步分解与嵌套规则。
            </div>
          </div>
        </div>
        <a
          href="./workflow.html"
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[12px] text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          打开工作流文档
          <ArrowRight className="size-3.5" />
        </a>
      </div>
    </section>
  )
}
