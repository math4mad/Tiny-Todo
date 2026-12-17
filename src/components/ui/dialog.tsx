import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

export function DialogContent({
  className,
  children,
  showClose = true,
  title,
  description,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showClose?: boolean
  title?: string
  description?: string
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[4px] data-[state=closed]:opacity-0 data-[state=open]:animate-[fade-in_140ms_ease-out]" />
      <DialogPrimitive.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl outline-none data-[state=closed]:scale-95 data-[state=closed]:opacity-0 data-[state=open]:animate-[pop-in_180ms_cubic-bezier(0.2,0.9,0.3,1.1)]',
          className,
        )}
        {...props}
      >
        {title ? (
          <div className="flex items-start justify-between gap-4 px-6 pb-3 pt-6">
            <div>
              <DialogPrimitive.Title className="text-heading font-semibold tracking-tight">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-meta text-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {showClose ? (
              <DialogPrimitive.Close className="rounded-lg p-1.5 text-muted transition-colors hover:bg-hover hover:text-fg">
                <X className="size-4" />
              </DialogPrimitive.Close>
            ) : null}
          </div>
        ) : (
          <>
            <DialogPrimitive.Title className="sr-only">{description ?? 'Dialog'}</DialogPrimitive.Title>
            {showClose ? (
              <DialogPrimitive.Close className="absolute right-4 top-4 rounded-lg p-1.5 text-muted transition-colors hover:bg-hover hover:text-fg">
                <X className="size-4" />
              </DialogPrimitive.Close>
            ) : null}
          </>
        )}
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
