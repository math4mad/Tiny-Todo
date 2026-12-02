import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { cn } from '@/lib/utils'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverAnchor = PopoverPrimitive.Anchor

export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-50 w-72 rounded-xl border border-line bg-panel/95 p-3 text-fg shadow-xl backdrop-blur-xl outline-none data-[state=open]:animate-[pop-in_150ms_cubic-bezier(0.2,0.9,0.3,1.1)]',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}
