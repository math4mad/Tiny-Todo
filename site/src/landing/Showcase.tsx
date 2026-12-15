import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import smartLists from '../../../dev-snapshot/app-smart-lists.jpeg'
import proposals from '../../../dev-snapshot/app-proposals.jpeg'
import readyToClose from '../../../dev-snapshot/app-ready-to-close.jpeg'
import taskDetail from '../../../dev-snapshot/app-task-detail.jpeg'
import commitPicker from '../../../dev-snapshot/app-commit-picker.jpeg'
import commitDiff from '../../../dev-snapshot/app-commit-diff.jpeg'
import git from '../../../dev-snapshot/app-git.jpeg'
import agentSeats from '../../../dev-snapshot/app-agent-seats.jpeg'
import palette from '../../../dev-snapshot/app-command-palette.jpeg'

const SHOTS = [
  { src: smartLists, title: 'Smart lists', desc: '按项目分组的智能清单' },
  { src: proposals, title: 'Proposals', desc: '六步提案流程一目了然' },
  { src: readyToClose, title: 'Ready to close', desc: '收尾折叠区与卡片菜单' },
  { src: taskDetail, title: 'Task detail', desc: '笔记、提交与 Agent 席位' },
  { src: commitPicker, title: 'Commit picker', desc: '从 Git 历史挑选提交' },
  { src: commitDiff, title: 'Commit diff', desc: '直接查看提交改动' },
  { src: git, title: 'Git', desc: '提交历史、分支与工作区' },
  { src: agentSeats, title: 'Agent seats', desc: 'Agent 权限与项目策略' },
  { src: palette, title: 'Command palette', desc: '⌘K 直达任何动作' },
]

/** 真实 App 截图墙：素材直接来自仓库根的 dev-snapshot，跟着构建一起打包。 */
export function Showcase() {
  return (
    <section id="showcase" className="anchor-offset relative py-20">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading
          eyebrow="Screenshots"
          title="界面一览"
          desc="所有截图都来自真实运行的 Tiny-Todo 桌面端，没有概念稿。"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SHOTS.map((shot, index) => (
            <Reveal key={shot.title} delay={index * 0.04}>
              <figure className="glass card-hover group overflow-hidden rounded-2xl">
                <div className="overflow-hidden border-b border-white/5 bg-[#0a0f1c]">
                  <img
                    src={shot.src}
                    alt={`${shot.title} 界面截图`}
                    loading="lazy"
                    className="aspect-[16/10] w-full transform-gpu object-cover object-top transition-transform duration-500 ease-out group-hover:scale-[1.07]"
                  />
                </div>
                <figcaption className="flex items-baseline justify-between gap-3 px-4 py-3">
                  <span className="text-[12.5px] font-medium text-white/85">{shot.title}</span>
                  <span className="text-[11px] text-white/40">{shot.desc}</span>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
