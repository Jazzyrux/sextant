import * as React from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../../i18n/index.js';
import { useClasses } from '../../lib/pont.ts';

/**
 * The ORBIT indicator.
 *
 * It is portalled to `document.body`, where the Vue view teleported it: the
 * location tray offers an orbit from the bottom of the page, and the indicator
 * must sit outside the scene's stacking context. The `active` class is
 * toggled, so an indicator that stops keeps its node and its place.
 */
export function PastilleOrbite({
  orbit,
}: {
  orbit: { active: boolean } | null | undefined;
}) {
  const node = React.useRef<HTMLDivElement>(null);
  useClasses(node, { active: Boolean(orbit?.active) });
  if (!orbit || typeof document === 'undefined') return null;
  return createPortal(
    <div id="orbit-indicator" ref={node}>
      <span className="orbit-icon">↻</span> {t('ORBIT')}
    </div>,
    document.body,
  );
}
