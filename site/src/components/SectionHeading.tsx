import { Reveal } from './Reveal'

/** 落地页章节标题：小标签 + 主标题 + 说明，三节共用同一节奏。 */
export function SectionHeading({
  eyebrow,
  title,
  desc,
}: {
  eyebrow: string
  title: string
  desc?: string
}) {
  return (
    <Reveal className="mb-10 max-w-2xl">
      <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">{eyebrow}</p>
      <h2 className="mt-2.5 text-3xl font-semibold tracking-tight text-white sm:text-[34px]">
        {title}
      </h2>
      {desc ? <p className="mt-3 text-[14px] leading-relaxed text-white/55">{desc}</p> : null}
    </Reveal>
  )
}
