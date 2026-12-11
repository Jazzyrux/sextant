import * as React from 'react';

/**
 * The kit's slider, as the Vue one renders it: a native range input, the
 * caller's class after `gev-quantitative-slider`, and the model put back only
 * when it differs. With `hold`, the value is never moved while the input has
 * focus (a render cannot jump a handle being dragged) and is taken back on
 * blur. A null model leaves the input as it is.
 */
export function CurseurUi({
  value,
  min,
  max,
  step,
  disabled = false,
  hold = false,
  unstyled = false,
  className,
  onValue,
  onNativeChange,
  ...rest
}: {
  value?: number | string | null;
  min: number | string;
  max: number | string;
  step?: number | string;
  disabled?: boolean;
  hold?: boolean;
  unstyled?: boolean;
  className?: string;
  onValue?: (value: number) => void;
  onNativeChange?: (event: Event) => void;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'min' | 'max' | 'step' | 'disabled' | 'type' | 'onChange'
>) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    const input = ref.current;
    if (!input || value == null) return;
    if (hold && input === input.ownerDocument.activeElement) return;
    if (input.value !== String(value)) input.value = String(value);
  });
  // The people who own these sliders listen to the input element itself, as
  // the Vue kit did: a drag reports through `input`, a release through
  // `change`, and both reach the owner even when the model does not move.
  React.useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const report = () => onValue?.(Number(input.value));
    input.addEventListener('input', report);
    if (onNativeChange) input.addEventListener('change', onNativeChange);
    return () => {
      input.removeEventListener('input', report);
      if (onNativeChange) input.removeEventListener('change', onNativeChange);
    };
  }, [onValue, onNativeChange]);
  return (
    <input
      {...rest}
      ref={ref}
      className={
        unstyled
          ? className
          : `gev-quantitative-slider${className ? ` ${className}` : ''}`
      }
      type="range"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      defaultValue={value ?? undefined}
      onBlur={(event) => {
        const input = event.target;
        if (hold && value != null && input.value !== String(value))
          input.value = String(value);
        rest.onBlur?.(event);
      }}
    />
  );
}
