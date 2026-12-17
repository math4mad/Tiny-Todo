import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-ui font-medium transition-[background-color,color,box-shadow,transform] duration-150 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-accent-fg shadow-[0_1px_2px_hsl(var(--shadow-color)/0.14),inset_0_1px_0_rgba(255,255,255,0.16)] hover:bg-accent-strong hover:shadow-[0_2px_6px_color-mix(in_oklab,var(--accent)_28%,transparent)]',
        secondary: 'bg-hover text-fg hover:bg-active',
        outline: 'border border-line-strong bg-panel text-fg elev-control hover:bg-hover',
        ghost: 'text-soft hover:bg-hover hover:text-fg',
        subtle: 'text-muted hover:bg-hover hover:text-fg',
        danger: 'bg-danger/10 text-danger hover:bg-danger/15',
      },
      size: {
        default: 'h-9 px-3.5',
        sm: 'h-8 px-2.5 text-ui',
        lg: 'h-10 px-4',
        icon: 'size-9',
        'icon-sm': 'size-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />
}
