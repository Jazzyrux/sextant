import * as React from 'react';

/**
 * A round icon button of the scene chrome.
 *
 * The look comes from the page's own stylesheet (`ui-button`, `ui-focus`,
 * `ui-button--ghost`, `ui-button--accent`), not from Tailwind: the main page
 * does not load `src/front/index.css`, so the shadcn utilities would be inert
 * and the measured 44 px circle is the one the stylesheet draws.
 *
 * The shadcn `Button` is not used here on purpose: it imports `radix-ui` and
 * `class-variance-authority`, which belong to `src/front/package.json`, and
 * the package-boundary check refuses a module of the application package that
 * reaches a dependency the root package does not declare.
 */
export function BoutonRond({
  id,
  label,
  title,
  pressed,
  busy,
  onClick,
  children,
  style,
  ...rest
}: {
  id: string;
  label: string;
  title?: string;
  pressed?: boolean;
  busy?: boolean | null;
  onClick: () => void;
  children: React.ReactNode;
  style?: React.CSSProperties;
} & Record<string, unknown>) {
  return (
    <button
      id={id}
      type="button"
      className="ui-button ui-focus ui-button--ghost ui-button--accent"
      aria-label={label}
      title={title}
      aria-pressed={pressed === undefined ? undefined : String(pressed)}
      aria-disabled={busy == null ? undefined : String(busy)}
      aria-busy={busy == null ? undefined : String(busy)}
      onClick={onClick}
      style={style}
      {...rest}
    >
      {children}
    </button>
  );
}
