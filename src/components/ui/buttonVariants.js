import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'brand-fill-text bg-brand text-white shadow-sm hover:bg-brand-hover',
        destructive: 'bg-danger text-white shadow-sm hover:bg-danger-hover',
        outline: 'border border-slate-300 bg-transparent text-slate-700 hover:bg-slate-100',
        secondary: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
        ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-800',
        'ghost-destructive': 'text-red-600 hover:bg-red-50',
        link: 'text-brand underline-offset-4 hover:underline',
      },
      size: {
        default: 'px-5 py-2',
        sm: 'px-3 py-1.5 text-sm',
        xs: 'h-7 px-2.5 text-xs',
        lg: 'h-10 px-6 text-sm',
        icon: 'p-1.5',
        'icon-sm': 'size-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);
