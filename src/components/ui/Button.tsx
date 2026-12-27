import type { ButtonHTMLAttributes, Ref } from 'react';
import { Link, type LinkProps } from 'react-router';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  ref?: Ref<HTMLButtonElement>;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brass text-bg font-medium hover:brightness-105 active:brightness-95 border border-brass',
  secondary:
    'bg-raised text-text border border-line hover:border-brass/60 hover:text-text',
  ghost:
    'bg-transparent text-muted border border-transparent hover:text-text hover:bg-raised/60',
  danger:
    'bg-transparent text-status-cancelled border border-status-cancelled/40 hover:bg-status-cancelled/10',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-10 lg:h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
};

function buttonClasses(variant: ButtonVariant, size: ButtonSize, className: string) {
  return `inline-flex items-center justify-center whitespace-nowrap rounded-[6px] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`;
}

/** A link that looks like a button: one tab stop, opens in a new tab as links do. */
export function LinkButton({
  variant = 'secondary',
  size = 'md',
  className = '',
  ...props
}: LinkProps & { variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className)}
      {...props}
    />
  );
}
