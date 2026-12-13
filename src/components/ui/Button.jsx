import { cn } from '../../lib/utils';
import { buttonVariants } from './buttonVariants';

/**
 * Shared shadcn-style Button component wired to AppBlips' theme tokens.
 * @param {React.ButtonHTMLAttributes<HTMLButtonElement> & import('class-variance-authority').VariantProps<typeof buttonVariants>} props
 */
export function Button({
  className,
  variant = 'default',
  size = 'default',
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
