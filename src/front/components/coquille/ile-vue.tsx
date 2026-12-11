import * as React from 'react';
import { createApp, h, shallowRef, type App, type Component } from 'vue';

/**
 * A Vue component mounted inside the React island.
 *
 * The split-flap label is the one surface that keeps its Vue implementation
 * for now: its cascade is planned by `src/splitFlap.js` and its timing is
 * pinned by tests. The island gives it a host and pushes new props through a
 * shallow ref, so the component instance survives a prop change and its
 * cascade is not restarted.
 *
 * `createApp().mount()` is used rather than the bare `render()`: mounting an
 * app flushes the post-render queue, so the label's text node exists as soon
 * as the island mounts, exactly as it did inside the Vue view.
 */
export function IleVue({
  composant,
  props,
}: {
  composant: Component;
  props: Record<string, unknown>;
}) {
  const host = React.useRef<HTMLSpanElement>(null);
  const etat = React.useRef(shallowRef(props));
  const app = React.useRef<App | null>(null);

  React.useEffect(() => {
    const element = host.current;
    if (!element) return;
    const instance = createApp({
      setup: () => () => h(composant, etat.current.value),
    });
    instance.mount(element);
    app.current = instance;
    return () => {
      app.current = null;
      instance.unmount();
    };
  }, [composant]);

  React.useEffect(() => {
    etat.current.value = props;
  }, [props]);

  return <span ref={host} style={{ display: 'contents' }} />;
}
