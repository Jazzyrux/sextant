import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';

/** The recording safe frame: two guides, drawn only while a recording runs. */
export function CadreEnregistrement({
  safeFrame,
}: {
  safeFrame: string | null | undefined;
}) {
  const node = React.useRef<HTMLDivElement>(null);
  useClasses(node, {
    active: Boolean(safeFrame),
    'ratio-16-9': safeFrame === '16:9',
    'ratio-9-16': safeFrame === '9:16',
  });
  return (
    <div id="safe-frame-overlay" ref={node}>
      <div id="safe-frame-box" />
    </div>
  );
}
