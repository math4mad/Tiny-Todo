import * as React from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-line bg-panel px-3 text-body text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] outline-none transition-colors placeholder:text-muted focus:border-accent focus:ring-[3px] focus:ring-accent/15',
        className,
      )}
      {...props}
    />
  )
}

export function Textarea({ className, ...props }: React.ComponentPropsWithRef<'textarea'>) {
  return (
    <textarea
      className={cn(
        'w-full resize-none rounded-md border border-line bg-panel px-3 py-2.5 text-body leading-relaxed text-fg outline-none transition-colors placeholder:text-muted focus:border-accent focus:ring-[3px] focus:ring-accent/15',
        className,
      )}
      {...props}
    />
  )
}
