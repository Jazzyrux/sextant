import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';

/**
 * The page toast: one message, announced, hidden until an owner shows it.
 *
 * The text is written as a fresh text node whenever `shown` changes, so a
 * repeated message is announced again; hiding leaves the text in place while
 * the toast fades. React owns no child here: it would keep the same node and
 * the live region would stay silent.
 */
export function Toast({
  toast,
}: {
  toast: { text: string; visible: boolean; shown: number } | null;
}) {
  const node = React.useRef<HTMLDivElement>(null);
  useClasses(node, { visible: Boolean(toast?.visible) });
  const shown = toast?.shown ?? null;
  React.useEffect(() => {
    const element = node.current;
    if (element) element.textContent = toast?.text ?? '';
  }, [shown]);
  return (
    <div
      id="toast"
      ref={node}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    />
  );
}
