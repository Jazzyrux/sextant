# Front-end architecture

The front end grew as one sheet per feature, with power decided by import order,
id specificity and `!important`. This document is the target it is moving to: a
small number of named layers, one token contract, a component kit that panels
compose instead of restyling, and an audit that keeps the debt visible.

Run `npm run audit:frontend` for the current numbers. The figures quoted below
were measured when the audit was introduced.

| Measure                     | At introduction |
| --------------------------- | --------------- |
| CSS sheets (recursive)      | 77              |
| CSS lines                   | 38,164          |
| Rules                       | 4,969           |
| Id selectors                | 3,761           |
| `!important`                | 1,757           |
| Hex literals outside tokens | 794             |
| `@media` / `@container`     | 166 / 6         |
| Panels importing the kit    | 0 / 52          |

The sheet count includes the `theme/apple/*` modules: the audit walks
`src/ui/styles` recursively, because a theme split into an index plus modules
carries the same weight as the single sheet it replaced.

## 1. Cascade layers

`src/ui/styles/cascade.css` declares the order once; `style.css` maps every
sheet into its layer.

| Layer        | What belongs there                                               |
| ------------ | ---------------------------------------------------------------- |
| `reset`      | browser normalisation (nothing loaded yet)                       |
| `tokens`     | the semantic contract (`tokens.css`) — declares, never paints    |
| `base`       | document defaults, the global focus ring, `foundation.css`       |
| `layout`     | structural geometry that is not a component (`panel-containers`) |
| `components` | one sheet per component or feature, in their original order      |
| `overlays`   | modal and sheet chrome shared by every dialog                    |
| `theme`      | the visual languages: `apple.css` then `cyber.css`               |
| `utilities`  | rendering budget and last-resort helpers                         |

Two sheets stay deliberately **unlayered** because an unlayered rule outranks
every layer: `panel-surfaces.css` (the panel frame contract that must beat the
legacy panel skins) and `command-palette.css` (painted after the theme on
purpose). Anything that stops needing that privilege moves into `overlays`.

Consequence to know: a fix inside a component sheet can no longer beat the
theme by adding weight. Change the theme, or move the rule into `overlays`.

## 2. Token contract

`src/ui/styles/tokens.css` names roles, not values: `--surface-glass`,
`--text-muted`, `--space-3`, `--radius-dialog`, `--elevation-card`,
`--motion-surface`, `--z-overlay`. Themes map their palette onto those names;
`foundation.css` holds the base mapping, `apple.css` and `cyber.css` override it.

Rules:

1. A component reads semantic tokens only. No hex, no `rgba()`, no raw px for
   spacing or radii, no `!important`.
2. A token is added once, in `tokens.css`, with a role name — never a value
   name (`--blue-500` is a palette, `--accent-ink` is a role).
3. A theme overrides the semantic name, never a component selector.
4. The legacy vocabulary (`--glass-bg`, `--panel-radius`, `--btn-radius`,
   `--transition-*`) still resolves — it is mapped by the themes — but new code
   does not use it.

## 3. Component kit

`src/ui/kit/` is the reusable library. A panel **composes** it; a panel does not
restyle its own primitives.

| Component              | Role                                                    |
| ---------------------- | ------------------------------------------------------- |
| `UiButton`             | every action, with variant and busy/disabled state      |
| `UiPanel`              | the panel frame: header, body, footer, collapse control |
| `UiPanelToggle`        | the rail's disclosure control                           |
| `UiRail`               | a vertical icon rail, collapsible, with badges          |
| `UiSegmented`          | mutually exclusive options                              |
| `UiSelect`, `UiSlider` | form controls bound to the app's state                  |
| `UiChip`, `UiBadge`    | compact state, counters, filters                        |
| `UiEmpty`              | the one empty/error state every list reuses             |
| `UiIcon`, `UiTooltip`  | glyph and label without layout side effects             |

Kit rules, enforced by Stylelint overrides (`selector-max-id: 0`,
`declaration-no-important: true`, `color-no-hex: true`):

- no id selectors, no `!important`, no colour literal;
- a component accepts props and slots, never a theme-specific class;
- a component's stylesheet lives with the component or in `kit.css`, never in a
  feature sheet.

Shop rule: if a panel needs a primitive that does not exist, add it to the kit
with a test and a doc row — do not grow the panel's own CSS.

## 4. Container queries, not window guesses

A rail panel is 260-320 px wide on desktop and full width on a phone.
`panel-containers.css` declares `container-type: inline-size` on the panel
surfaces, and the panels branch on `@container panel (...)` for anything that is
really "how wide is my panel". `@media` stays for the host: viewport bands,
pointer type, motion and colour preferences.

## 5. Dialog runtime

`src/ui/overlayRuntime.js` binds a modal surface: focus moves in, Tab is
trapped, Escape closes, the background becomes `inert`, body scroll is locked
without layout shift, focus returns to the trigger. `overlay-layer.css` supplies
the frame (`.ui-overlay`, `__scrim`, `__panel`, `__header`, `__title`, `__body`,
`__footer`, `__close`) and the discrete open/close transition
(`@starting-style` + `transition-behavior: allow-discrete`).

## 6. Add a new panel

1. Create `src/ui/views/panels/<Name>Panel.vue`; compose `UiPanel` (header,
   body, footer) and kit children. No bespoke frame.
2. Register it in `panelRailCatalog` / the rail owner; the panel id is the only
   id you write.
3. If it needs layout at different widths, add the container declaration in
   `panel-containers.css` and branch with `@container`, not `@media`.
4. Add a sheet only if the panel has styles the kit cannot express, and put it
   in `@layer components`, reading semantic tokens only.
5. Add a markup test next to the component, in the style of
   `src/ui/kit/UiButton.test.mjs`.
6. Run `npm run audit:frontend --check`, `npm run lint:all` and the focused
   `node --test`; the budget must not grow.

## 7. Audit and budgets

```bash
npm run audit:frontend          # report: sheets, ids, !important, hex, kit use
npm run audit:frontend -- --check   # fails when a ceiling is exceeded
```

The script (`scripts/frontend-audit.mjs`, dependency-free) measures per sheet and
in total: lines, rules, id selectors, `!important`, hex literals, `@media` and
`@container`, plus how many panels and views import the kit. The ceilings live
in the script and are ratchets: raise one only with a stated reason, never to
silence a regression.

## 8. Migration map

Convert in this order — each step removes weight before the next adds structure:

1. **`apple.css`** → `theme/apple/*` modules (in progress): one module per
   surface family, tokens instead of literals, `!important` dropped where the
   `theme` layer already wins. `theme/apple/legacy.css` is what is left of the
   original overrides — 289 id selectors and 819 `!important` on its own — and
   is the file to shrink module by module.
2. **`ai-chat.css`** (430 ids) and **`command-dock-*.css`** (484 ids across four
   sheets) — the two biggest id clusters; both are chrome with stable structure,
   good candidates for kit adoption.
3. **`cyber.css`** (250 ids): a theme, so it follows `apple.css` and becomes a
   token override set rather than a parallel skin.
4. **`layers.css`** (235), **`scenes.css`** (127), **`mobile-shell.css`** (124),
   **`responsive.css`** (115): convert their panel-internal branches to
   `@container` as their panels adopt the kit.
5. **`foundation.css`** (53 ids, 23 `!important`): the last one, once the legacy
   vocabulary has no readers left.

Per-panel work is tracked by the audit: the goal is 52/52 panels importing the
kit, `!important` at zero outside the two unlayered compatibility sheets, and
`@container` outnumbering the panel-level `@media`.

## Debt, stated plainly

- **The Apple theme still carries the bulk of the `!important`**: 819 in
  `theme/apple/legacy.css` alone, out of 1,757 in the whole front end. It was
  written to win against every component sheet from the last import; only
  splitting it per surface and dropping the flag where the `theme` layer
  already wins removes them.
- **3,761 id selectors** are the legacy vocabulary: they were the only way to
  beat import order. Cascade layers make them unnecessary, but each one must be
  converted with its panel, not by a blind rename.
- **794 hex literals outside tokens** mostly live in themes; they are debt only
  where they sit in component sheets.
- **Kit adoption is 0/52**: the library exists but no panel composed it. This is
  the largest structural gap and the one that makes every panel unique.
- `docs/FRONTEND-STANDARDS.md` covers the tooling gates; this document covers
  the architecture they protect.
