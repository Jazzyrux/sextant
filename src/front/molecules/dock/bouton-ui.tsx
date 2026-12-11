import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';

/**
 * The kit's button, as the Vue one renders it: the button is the root, its
 * attributes win, `pressed` writes `aria-pressed` only when it is passed, and
 * the pressed class is toggled on the element so classes other code adds to
 * the button survive a press.
 */
export function BoutonUi({
  variant = 'ghost',
  tone = 'accent',
  label,
  pressed,
  pressedClass,
  disabled = false,
  type = 'button',
  form,
  className,
  children,
  ...rest
}: {
  variant?: string;
  tone?: string;
  label?: string;
  pressed?: boolean;
  pressedClass?: string;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  form?: string;
  className?: string;
  children?: React.ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'disabled'>) {
  const ref = React.useRef<HTMLButtonElement>(null);
  const own = className ? ` ${className}` : '';
  useClasses(ref, {
    'ui-button--pressed': pressed === true,
    ...(pressedClass ? { [pressedClass]: pressed === true } : {}),
  });
  return (
    <button
      ref={ref}
      type={type}
      form={form}
      className={`ui-button ui-focus ui-button--${variant} ui-button--${tone}${own}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed === undefined ? undefined : pressed ? 'true' : 'false'}
      disabled={disabled}
      {...rest}
    >
      {children}
    </button>
  );
}
