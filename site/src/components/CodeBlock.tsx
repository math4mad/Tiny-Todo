import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** 带一键复制的代码块：教程与快速开始共用，避免命令抄错。 */
export function CodeBlock({ code, label = 'shell' }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // 非安全上下文下剪贴板不可用，用户可手动选中复制
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#070b14]">
      <div className="flex items-center justify-between border-b border-white/5 px-4 py-2">
        <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/35">
          {label}
        </span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-white/50 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          aria-label="复制代码"
        >
          {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[12.5px] leading-relaxed text-slate-200">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  )
}
