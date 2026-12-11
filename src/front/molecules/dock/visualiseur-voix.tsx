import type * as React from 'react';
import { useMagasin } from '../../lib/pont.ts';
import { useVoiceStore } from '../../../ui/stores/voice.js';
import { VOICE_VISUALIZER_BARS } from '../../../voice/control.js';

/**
 * The dock waveform. Its bars change every animation frame while voice is
 * live, so they read the store alone, not with the rest of the control.
 */
export function VisualiseurVoix({ pinia }: { pinia?: unknown } = {}) {
  const store = useMagasin(useVoiceStore(pinia as any));
  const bars = store.bars;
  return (
    <div className="gev-voice-visualizer" aria-hidden="true">
      {Array.from({ length: VOICE_VISUALIZER_BARS }, (_, index) => {
        const bar = bars?.[index];
        const style = {
          '--bar': index,
          ...(bar ? { '--audio-level': bar.level, '--audio-opacity': bar.opacity } : {}),
        } as React.CSSProperties;
        return <span key={index} style={style} />;
      })}
    </div>
  );
}
