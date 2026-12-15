import type { ReactNode } from 'react'

/** 教程正文的排版原语：统一章节间距、标题层级、提示框与表格样式。 */

export function Chapter({
  id,
  index,
  title,
  lead,
  children,
}: {
  id: string
  index: number
  title: string
  lead: string
  children: ReactNode
}) {
  return (
    <section id={id} className="anchor-offset scroll-mt-24 border-b border-white/5 py-12 first:pt-2 last:border-0">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-[12px] text-accent">{String(index).padStart(2, '0')}</span>
        <h2 className="text-[22px] font-semibold tracking-tight text-white sm:text-[25px]">{title}</h2>
      </div>
      <p className="mt-3 max-w-2xl text-[13.5px] leading-relaxed text-white/60">{lead}</p>
      <div className="mt-6 space-y-5">{children}</div>
    </section>
  )
}

export function P({ children }: { children: ReactNode }) {
  return <p className="text-[13.5px] leading-[1.85] text-white/65">{children}</p>
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 text-[15px] font-semibold tracking-tight text-white">{children}</h3>
}

export function InlineCode({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[12px] text-sky-200">
      {children}
    </code>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded-md border border-white/15 bg-white/8 px-1.5 py-0.5 font-mono text-[11px] text-white/80 shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)]">
      {children}
    </kbd>
  )
}

export function Callout({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warn'
  title?: string
  children: ReactNode
}) {
  const border = tone === 'warn' ? 'border-amber-400/25 bg-amber-400/[0.06]' : 'border-accent/25 bg-accent/[0.06]'
  return (
    <div className={`rounded-2xl border px-4 py-3.5 ${border}`}>
      {title ? (
        <div className={`text-[12.5px] font-semibold ${tone === 'warn' ? 'text-amber-200' : 'text-sky-200'}`}>
          {title}
        </div>
      ) : null}
      <div className="text-[12.5px] leading-[1.8] text-white/65">{children}</div>
    </div>
  )
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item, index) => (
        <li key={index} className="flex gap-2.5 text-[13.5px] leading-[1.8] text-white/65">
          <span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-accent/70" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

export function Steps({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="space-y-3.5">
      {items.map((item, index) => (
        <li key={item.title} className="glass flex gap-3.5 rounded-2xl p-4">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-accent/12 font-mono text-[11px] text-accent">
            {index + 1}
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-white">{item.title}</div>
            <div className="mt-1 text-[13px] leading-[1.8] text-white/60">{item.body}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/8">
      <table className="w-full border-collapse text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-white/8 bg-white/[0.03]">
            {head.map((cell) => (
              <th key={cell} className="px-4 py-2.5 font-medium text-white/45">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-white/5 last:border-0">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-4 py-2.5 align-top leading-relaxed text-white/65">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
