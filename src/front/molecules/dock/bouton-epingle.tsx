import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';

/**
 * A tray's pin.
 *
 * The click is caught on the button itself, as the Vue handler caught it:
 * stopping it on a React handler would only stop it at the island's root,
 * after the tray's own listeners had run, and a pin must never open the tray
 * behind it.
 */
export function BoutonEpingle({
  panelId,
  label,
  title,
  pressed,
  onPin,
}: {
  panelId: string;
  label: string;
  title: string;
  pressed: boolean;
  onPin: (panelId: string) => void;
}) {
  const ref = React.useRef<HTMLButtonElement>(null);
  useClasses(ref, { 'ui-button--pressed': pressed });
  React.useLayoutEffect(() => {
    const button = ref.current;
    if (!button) return;
    const onClick = (event: MouseEvent) => {
      event.stopPropagation();
      onPin(panelId);
    };
    button.addEventListener('click', onClick);
    return () => button.removeEventListener('click', onClick);
  });
  return (
    <button
      ref={ref}
      type="button"
      className="ui-button ui-focus ui-button--icon ui-button--accent dock-pin-btn"
      data-pin-target={panelId}
      aria-label={label}
      title={title}
      aria-pressed={pressed ? 'true' : 'false'}
    >
      <img src="/pin.svg" alt="" />
    </button>
  );
}
