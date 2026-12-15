export interface TocItem {
  id: string
  title: string
}

/** 教程左侧目录：桌面端 sticky 跟随，窄屏折叠为顶部横向滚动条。 */
export function Toc({ items }: { items: TocItem[] }) {
  return (
    <nav aria-label="教程目录" className="lg:sticky lg:top-24">
      <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.16em] text-white/35">目录</div>
      <ol className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
        {items.map((item, index) => (
          <li key={item.id} className="shrink-0">
            <a
              href={`#${item.id}`}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] text-white/50 transition-colors hover:bg-white/5 hover:text-white"
            >
              <span className="font-mono text-[10.5px] text-white/25">{String(index + 1).padStart(2, '0')}</span>
              {item.title}
            </a>
          </li>
        ))}
      </ol>
      <div className="mt-6 hidden rounded-2xl border border-white/8 bg-white/[0.03] p-4 lg:block">
        <div className="text-[12px] font-semibold text-white">需要 API 参考？</div>
        <p className="mt-1 text-[11.5px] leading-relaxed text-white/45">
          TypeDoc 从 <code className="font-mono text-sky-200">src/shared/types.ts</code> 的 JSDoc 生成完整类型文档。
        </p>
        <a
          href="./api/index.html"
          className="mt-3 inline-flex text-[12px] font-medium text-accent transition-colors hover:text-sky-200"
        >
          打开 API 文档 →
        </a>
      </div>
    </nav>
  )
}
