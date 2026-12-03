import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

type Variant = 'primary' | 'secondary' | 'ghost';

const base =
  'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold ' +
  'transition-colors duration-[120ms] ease-out disabled:cursor-not-allowed disabled:opacity-50';

const variants: Record<Variant, string> = {
  // Dark text on amber: 8.7:1 contrast (docs/11 §2).
  primary: 'bg-aisle text-house-950 hover:bg-aisle/90 active:bg-aisle-deep',
  secondary:
    'bg-house-800 text-projector hover:bg-house-800/70 border border-house-600 active:bg-house-900',
  ghost: 'text-projector-muted hover:text-projector hover:bg-house-800',
};

export function buttonClasses(variant: Variant = 'primary', extra = ''): string {
  return `${base} ${variants[variant]} ${extra}`.trim();
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, className)} {...props} />;
}

interface ButtonLinkProps extends LinkProps {
  variant?: Variant;
}

/** A link styled as a button, for navigation actions. */
export function ButtonLink({ variant = 'primary', className = '', ...props }: ButtonLinkProps) {
  return <Link className={buttonClasses(variant, className)} {...props} />;
}
