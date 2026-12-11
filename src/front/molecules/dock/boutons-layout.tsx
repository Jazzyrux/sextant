import { t } from '../../../i18n/index.js';
import { BoutonUi } from '../bouton-ui.tsx';

/**
 * Dock and minimize for an assistant panel (chat or voice). The owner places
 * the panel; this reports the choice.
 */
export function BoutonsLayout({
  docked = false,
  minimized = false,
  onDock,
  onMinimize,
}: {
  docked?: boolean;
  minimized?: boolean;
  onDock: () => void;
  onMinimize: () => void;
}) {
  return (
    <div className="gev-panel-layout" role="group" aria-label={t('Panel position')}>
      <BoutonUi
        data-layout-dock=""
        label={docked ? t('Move above the dock') : t('Dock to the right')}
        pressed={docked}
        onClick={onDock}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d={docked ? 'M4 5h16v14H4ZM4 14h16' : 'M4 5h16v14H4ZM14 5v14'} />
        </svg>
      </BoutonUi>
      <BoutonUi
        data-layout-minimize=""
        label={minimized ? t('Expand panel') : t('Minimize panel')}
        onClick={onMinimize}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d={minimized ? 'M6 6h12v12H6Z' : 'M6 12h12'} />
        </svg>
      </BoutonUi>
    </div>
  );
}
