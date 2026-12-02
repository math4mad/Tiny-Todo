import * as React from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-8 w-full min-w-0 rounded-md border border-line bg-panel px-2.5 text-[13px] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] outline-none transition-colors placeholder:text-muted/80 focus:border-accent/60 focus:ring-2 focus:ring-accent/15',
        className,
      )}
      {...props}
    />
  )
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full resize-none rounded-md border border-line bg-panel px-2.5 py-2 text-[13px] leading-relaxed text-fg outline-none transition-colors placeholder:text-muted/80 focus:border-accent/60 focus:ring-2 focus:ring-accent/15',
        className,
      )}
      {...props}
    />
  )
}
