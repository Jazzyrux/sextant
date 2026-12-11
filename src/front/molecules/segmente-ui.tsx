import * as React from 'react';

type Option = {
  value: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  attrs?: Record<string, string | undefined>;
};

/**
 * The kit's segmented control, as `UiSegmented.vue` renders it.
 *
 * Same markup and classes (`ui-segmented gev-segmented`, `ui-segment`,
 * `ui-segmented__item--on` plus the caller's active class) and the same
 * keyboard policy per `keyboard`: `none` leaves every option in the tab order
 * and arrows do nothing, `arrows` keeps one roving tab stop that arrows move,
 * `radio` moves from the option holding focus and adds Home and End. The
 * caller owns the value: `onSelect` receives the chosen option's value.
 */
export function SegmenteUi({
  options,
  label,
  modelValue,
  itemClass,
  activeClass = 'active',
  keyboard = 'arrows',
  disabled = false,
  stacked = false,
  hidden,
  className,
  onSelect,
}: {
  options: Option[];
  label: string;
  modelValue?: string;
  itemClass?: string;
  activeClass?: string;
  keyboard?: 'none' | 'arrows' | 'radio';
  disabled?: boolean;
  stacked?: boolean;
  hidden?: boolean;
  className?: string;
  onSelect: (value: string) => void;
}) {
  const items = React.useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = options.findIndex(
    (option) => option.value === modelValue,
  );
  // The roving tab stop; with no selection, the first option.
  const tabStop = disabled ? -1 : Math.max(0, selectedIndex);
  const optionOff = (option: Option) => disabled || Boolean(option.disabled);
  const tabindex = (index: number) => {
    if (keyboard === 'none') return undefined;
    return index === tabStop ? 0 : -1;
  };

  function choose(index: number) {
    const option = options[index];
    if (!option || optionOff(option)) return;
    onSelect(option.value);
  }

  /**
   * Select the option `delta` away from `from`, wrapping past disabled ones,
   * or `to` an end. A key that lands where it started only moves focus.
   */
  function move({
    delta = 0,
    to = null,
    from,
  }: {
    delta?: number;
    to?: 'first' | 'last' | null;
    from: number;
  }) {
    const count = options.length;
    if (!count || disabled) return;
    const enabled = options
      .map((option, index) => (option.disabled ? -1 : index))
      .filter((index) => index >= 0);
    if (!enabled.length) return;
    let target: number;
    if (to === 'first') target = enabled[0];
    else if (to === 'last') target = enabled[enabled.length - 1];
    else {
      target = from < 0 ? (delta > 0 ? -1 : count) : from;
      do target = (((target + delta) % count) + count) % count;
      while (options[target].disabled);
    }
    if (target !== from) choose(target);
    // Focus moves at once, as a radio group's does; the option is already there.
    items.current[target]?.focus();
  }

  const STEPS: Record<string, number> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
  };
  function onKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (keyboard === 'none') return;
    // A radio group moves from the option holding focus, `arrows` from the
    // selection.
    const from =
      keyboard === 'radio'
        ? items.current.indexOf(event.target as HTMLButtonElement)
        : selectedIndex;
    if (STEPS[event.key]) move({ delta: STEPS[event.key], from });
    else if (keyboard === 'radio' && event.key === 'Home')
      move({ to: 'first', from });
    else if (keyboard === 'radio' && event.key === 'End')
      move({ to: 'last', from });
    else return;
    event.preventDefault();
  }

  return (
    <div
      role="radiogroup"
      className={
        `ui-segmented gev-segmented${stacked ? ' ui-segmented--stacked' : ''}` +
        (className ? ` ${className}` : '')
      }
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      hidden={hidden}
      onKeyDown={onKey}
    >
      {options.map((option, index) => {
        const on = option.value === modelValue;
        const optionClass = [
          'ui-segmented__item',
          'ui-focus',
          'gev-segment',
          itemClass,
          on ? 'ui-segmented__item--on' : '',
          on ? activeClass : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={option.value}
            {...option.attrs}
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role="radio"
            className={optionClass}
            aria-checked={String(on)}
            aria-label={option.icon ? option.label : undefined}
            title={option.attrs?.title ?? (option.icon ? option.label : undefined)}
            disabled={optionOff(option)}
            tabIndex={tabindex(index)}
            onClick={() => choose(index)}
          >
            {option.icon ? (
              <span
                className="ui-segmented__icon material-symbols-outlined"
                aria-hidden="true"
              >
                {option.icon}
              </span>
            ) : (
              option.label
            )}
          </button>
        );
      })}
    </div>
  );
}
