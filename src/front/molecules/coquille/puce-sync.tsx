import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';
import { IleVue } from '../../components/coquille/ile-vue.tsx';
import SplitFlapText from '../../../ui/views/panels/SplitFlapText.vue';

/**
 * A sync chip: a split-flap label and its progress.
 *
 * The label keeps its Vue implementation (the cascade is planned by
 * `src/splitFlap.js`); the chip itself is React. The `visible` class is
 * toggled, never written as a whole class attribute, so a class another owner
 * sets on the chip survives.
 */
export function PuceSync({
  id,
  labelId,
  progressId,
  visible,
  label,
  immediate,
  stopped,
  progress,
}: {
  id: string;
  labelId: string;
  progressId: string;
  visible: boolean;
  label: string;
  immediate: boolean;
  stopped: boolean;
  progress: string;
}) {
  const chip = React.useRef<HTMLDivElement>(null);
  useClasses(chip, { visible });
  return (
    <div id={id} ref={chip} aria-live="polite">
      <IleVue
        composant={SplitFlapText}
        props={{ id: labelId, text: label, immediate, stopped }}
      />
      <span id={progressId}>{progress}</span>
    </div>
  );
}
