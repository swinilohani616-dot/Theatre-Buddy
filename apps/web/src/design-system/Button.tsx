import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

/**
 * - `primary`: gold fill, night text (8.4:1). One per view: the next step in the flow.
 * - `secondary`: a hairline outline that turns gold on hover.
 *
 * Lumina-only treatments (Space Grotesk, tracking, the soft-gold hover) go through CSS
 * variables, which `.theme-classic` resets so the 3D seat view keeps its original buttons.
 * - `quiet` (alias `ghost`): text only, sunk on hover.
 * - `danger`: danger outline, for destructive actions.
 * - `stage`: bone outline for secondary actions inside the black stage box.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'ghost' | 'danger' | 'stage';
/** `md` is 44 px tall (the touch-target minimum); `sm` is for dense desktop tables only. */
export type ButtonSize = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-md font-ui font-semibold whitespace-nowrap ' +
  'tracking-[var(--btn-tracking)] transition-colors duration-[var(--btn-duration)] ease-out ' +
  'disabled:cursor-not-allowed disabled:opacity-45 ' +
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-45';

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 py-1.5 text-sm',
  md: 'min-h-11 px-4 py-2.5 text-sm',
  lg: 'min-h-12 px-6 py-3 text-base',
};

const quiet = 'text-ink hover:bg-sunk hover:text-gold-soft active:bg-line';

const variants: Record<ButtonVariant, string> = {
  // Night on gold is 8.4:1. Hover lifts the fill to soft gold (Lumina) or adds an inset ring
  // (classic); the deep gold is the momentary pressed state.
  primary:
    'bg-signal text-night hover:bg-[var(--btn-primary-hover)] ' +
    'hover:shadow-[var(--btn-primary-ring)] active:bg-signal-deep',
  secondary:
    'border border-line bg-transparent text-ink hover:border-gold hover:text-gold-soft active:bg-sunk',
  quiet,
  ghost: quiet,
  danger: 'border border-danger bg-transparent text-danger hover:bg-danger hover:text-night',
  stage: 'focus-on-dark border border-bone-muted text-bone hover:border-bone hover:bg-stage-raised',
};

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  extra = '',
  size: ButtonSize = 'md',
): string {
  return `${base} ${sizes[size]} ${variants[variant]} ${extra}`.trim();
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonClasses(variant, className, size)} {...props} />;
}

interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** A link styled as a button, for navigation actions. */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonLinkProps) {
  return <Link className={buttonClasses(variant, className, size)} {...props} />;
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Required: the button has no visible text. */
  label: string;
  /** `paper`: outlined on the light page. `ink`: on the ink top bar. `stage`: on the black stage. */
  tone?: 'paper' | 'ink' | 'stage';
  children: ReactNode;
}

const iconTones = {
  paper: 'border border-line bg-paper text-ink hover:border-gold hover:text-gold-soft',
  ink: 'focus-on-dark text-bone hover:bg-ink-soft',
  stage: 'focus-on-dark border border-stage-line text-bone hover:border-bone',
};

/** A 44 × 44 px square button with an icon and an accessible name. */
export function IconButton({
  label,
  tone = 'paper',
  className = '',
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors duration-[120ms] disabled:cursor-not-allowed disabled:opacity-40 ${iconTones[tone]} ${className}`}
      {...props}
    />
  );
}
