import * as React from 'react';

/**
 * The kit's select. It takes the owner's value only when it differs, as the
 * Vue one does: a refused pick is put back when the owner republishes, a null
 * model leaves the select as it is, and a value the person is picking is not
 * taken back while the select has focus.
 */
export function SelectUi({
  value,
  options,
  disabled = false,
  children,
  onChange,
  ...rest
}: {
  value?: string | number | null;
  options?: Array<{ value: string; label: string }>;
  disabled?: boolean;
  children?: React.ReactNode;
  onChange?: (value: string, event: React.ChangeEvent<HTMLSelectElement>) => void;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const ref = React.useRef<HTMLSelectElement>(null);
  React.useEffect(() => {
    const select = ref.current;
    if (!select || value == null) return;
    if (select === select.ownerDocument.activeElement) return;
    if (select.value !== String(value)) select.value = String(value);
  });
  const takeBack = () => {
    const select = ref.current;
    if (select && value != null && select.value !== String(value))
      select.value = String(value);
  };
  return (
    <select
      {...rest}
      ref={ref}
      disabled={disabled}
      onChange={(event) => onChange?.(event.target.value, event)}
      onBlur={(event) => {
        takeBack();
        rest.onBlur?.(event);
      }}
    >
      {options
        ? options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))
        : children}
    </select>
  );
}
