import * as React from 'react';
import { createPortal } from 'react-dom';

type Any = Record<string, any>;

/**
 * Where the user pointed while a voice turn is live.
 *
 * The Vue view teleported these to the page body, one per reticle that has
 * shown; the portal does the same, so they keep the page as their parent and
 * no dock layout can clip them.
 */
export function Reticules({ reticles }: { reticles: Any[] }) {
  if (typeof document === 'undefined' || reticles.length === 0) return null;
  return createPortal(
    <>
      {reticles.map((reticle) => (
        <div
          key={reticle.owner.key}
          className="gev-pointer-reticle"
          aria-hidden="true"
          hidden={!reticle.visible}
          data-target={reticle.target}
          style={{ left: `${reticle.left}px`, top: `${reticle.top}px` }}
        ></div>
      ))}
    </>,
    document.body,
  );
}
