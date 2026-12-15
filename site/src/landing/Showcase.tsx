import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import today from '../../../dev-snapshot/d219d4b7-e9c2-46a3-87be-f34af329c6a9.jpeg'
import inbox from '../../../dev-snapshot/047d4c3c-0d74-4cc6-a8f7-9c0ca01c8cde.jpeg'
import dark from '../../../dev-snapshot/93fe9cd9-e2ad-46d5-8a65-2c01c0d27428.jpeg'
import detail from '../../../dev-snapshot/0a55e020-1676-4668-9352-3c08c6845d77.jpeg'
import palette from '../../../dev-snapshot/1b220c8a-308f-4742-9496-67fd1a09e1d0.jpeg'
import projects from '../../../dev-snapshot/3f42551b-2858-477e-a14c-50defebf2a54.jpeg'

const SHOTS = [
  { src: today, title: 'Today', desc: '今天要做什么，一眼看清' },
  { src: dark, title: 'Dark mode', desc: '暗色界面常驻菜单栏' },
  { src: inbox, title: 'Inbox', desc: '先收下，再慢慢整理' },
  { src: detail, title: 'Task detail', desc: 'notes、memo 与阶段集中在一处' },
  { src: projects, title: 'Projects', desc: '项目页聚合看板、Git 与 Proposals' },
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
                    className="aspect-[16/10] w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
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
