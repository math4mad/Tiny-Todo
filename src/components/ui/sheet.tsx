import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/utils'

/**
 * Stage 63 (P1-3) — right-hand off-canvas sheet built on the Radix Dialog
 * primitive: focus trap, Escape / scrim dismissal and scroll locking stay the
 * same as the modal; it just slides in from the right edge.
 */
export const Sheet = DialogPrimitive.Root
export const SheetClose = DialogPrimitive.Close

export function SheetContent({
  className,
  children,
  title,
  description,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  title?: string
  description?: string
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px] data-[state=closed]:opacity-0 data-[state=open]:animate-[fade-in_140ms_ease-out]" />
      <DialogPrimitive.Content
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-hidden border-l border-line bg-panel shadow-[-18px_0_50px_hsl(var(--shadow-color)/0.18)] outline-none sm:w-[560px]',
          'data-[state=closed]:translate-x-full data-[state=open]:translate-x-0',
          'data-[state=closed]:animate-[sheet-out_180ms_ease-in] data-[state=open]:animate-[sheet-in_220ms_cubic-bezier(0.22,1,0.36,1)]',
          'motion-reduce:animate-none',
          className,
        )}
        {...props}
      >
        <DialogPrimitive.Title className="sr-only">{title ?? 'Details'}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          {description ?? title ?? 'Details'}
        </DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
