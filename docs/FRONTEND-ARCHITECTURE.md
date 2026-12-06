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
| Id selectors                | 3,760           |
| `!important`                | 1,752           |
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

### Who owns which declaration

`kit.css` and every component sheet live in `components`; the theme is a later
layer, so for the same selector the theme always wins — without `!important`, an
id or a reordering of imports. That is why the split is not a matter of taste
but of ownership, one declaration per owner:

| Owner                | Owns                                                                     |
| -------------------- | ------------------------------------------------------------------------ |
| `kit.css`            | the anatomy of a kit class: box, spacing, frame, radius, type            |
| the theme            | colour and material: the values behind the tokens, the state/variant skins |
| the theme, by design | the frame of floating **chrome**: `.ui-rail`, `.ui-panel`, dialogs — that frame *is* the material |
| `overlay-layer.css`  | `.ui-overlay*` anatomy, which `kit.css` never restates                    |

A theme rule must therefore never re-declare a structural property the kit
already sets on the same class. That is not a convention: the audit fails on it.

```
Kit/theme split (a theme must not re-declare kit anatomy):
  conflicting declarations: 0 / 0 expected
```

`scripts/frontend-audit.mjs` walks the selector of every theme sheet, keeps the
ones that name a single kit class (a compound like `.ui-button.panel-collapse-btn`
is a variant skin), and reports any *structural* property (`display`, `flex*`,
`grid*`, `width/height`, `padding`, `margin`, `gap`, `border*`, `border-radius`,
`font*`, `line-height`, `overflow`, alignment) that `kit.css` also declares for
that class. Colour, background, shadow, filter and opacity are the theme's job
and are never reported; state selectors (`:hover`, `[aria-pressed]`, `--on`) are
skins by definition. The ceiling is `0`, so a regression breaks `--check`.

One token made this split visible: `--hairline` is a **colour** everywhere
(`tokens.css` maps it to `--glass-border`, the kit writes
`border: 1px solid var(--hairline)`), and the Apple theme used to redefine it as
a shorthand (`1px solid …`). Every consumer then became invalid at
computed-value time, so cards and rows silently lost their frame and the theme
redrew it by hand — two owners for one border. The theme now maps the colour
(`--hairline`, `--hairline-strong`, `--hairline-soft`) and the width stays with
the consumer.

### Who owns a stacking plane

Z-order was the one declaration the split above did not cover, and it is where
the UI broke: the chrome carried a 0–300 ladder, dialogs a 12000+ one, and
`theme/apple/exhaustive-b.css` forced the panel column to
`position: fixed !important; z-index: 30 !important`. Panels therefore painted
*under* the title bar and style indicator (100), the command dock (145), the
corner actions (150) and the first-run card — and their controls were
hit-tested against the Cesium canvas. A theme was deciding a plane.

One scale now lives in `tokens.css`, one name per role, and **no other sheet
writes a number**:

| Token              | Value  | Role                                                        |
| ------------------ | ------ | ----------------------------------------------------------- |
| `--z-globe`        | 0      | the WebGL scene                                             |
| `--z-scene`        | 1      | in-scene paint: scope mask, celestial ring                  |
| `--z-scene-hud`    | 2      | readouts drawn over the scene                               |
| `--z-scene-overlay`| 6      | world card canvas above the detection pass                  |
| `--z-local`        | 10     | stacking **inside one surface** (sticky header, tooltip)    |
| `--z-panel`        | 100    | a panel surface and the rail that holds it                  |
| `--z-popup`        | 110    | menu, popover or flyout opened from a panel                 |
| `--z-dock`         | 145    | the command dock and its trays                              |
| `--z-floating`     | 150    | voice pill, corner actions, floating handles                |
| `--z-sheet`        | 170    | phone tab bar and the sheet it opens                        |
| `--z-overlay`      | 12000  | modal surfaces, above the whole document                    |
| `--z-toast`        | 13000  | transient notice, readable with a dialog open               |
| `--z-critical`     | 13100  | the only control that must win: clean-view exit             |

A panel body is `isolation: isolate`, so `--z-local` orders a sticky header or a
tooltip *within* its panel and can never lift it above another panel. Anything
that must beat the panel plane is a different role — a popover, the dock, a
sheet, a dialog — and reads that role, never `calc(var(--z-panel) + 40)`.

The audit enforces it: a literal `z-index` from 10 up fails `--check`.

```
Stacking (one named plane, no second ladder):
  literal z-index >= 10:   0 / 0 expected
```

Values under 10 stay legal because they order siblings inside one component (a
badge over a thumbnail, a needle in its track); they are local, not a document
plane. A theme never declares a `z-index` at all.

### Pointer-events on the chrome column

`#left-panel-stack` and `#right-context-rail` are `pointer-events: none` so the
globe keeps taking input through their gaps. Every interactive descendant has to
restore it — `[data-panel-id]`, `.gev-panel-rail`, `.ui-rail`, `.ui-rail__item`
— in one rule. When a rail also scrolled (`overflow: auto`), its icon strip,
absolutely positioned in the screen gutter, was clipped: the buttons were painted
nowhere and hit-tested as the canvas. The rail no longer scrolls; the panel
bodies do.

### The panel column: height, scroll and ownership

A rail is a bounded column and `panel-surfaces.css` is the one sheet that owns
the panel frame (unlayered on purpose: the legacy skins were written against
import order). It targets the markup `UiPanel` actually emits — the hooks are
`data-panel-id` on the panel, `data-panel-scroller` on its scrolling inner and
`data-panel-header` on its head — so five things hold at once:

1. A rail panel is `flex: 0 1 var(--…-panel-allocated-height)`, capped by
   `--left/right-stack-max-height` (the obstacle corridor the layout pass
   publishes). It cannot paint past the viewport, and its inner scrolls instead.
2. A `.collapsed` panel in an exclusive stack is `display: none`. The kit gives
   every panel `display: flex`; while the hide rule lived in a cascade layer,
   the kit won and a collapsed panel kept its full 866px in the column, crushing
   every sibling to 0.
3. The rail is top-anchored and grows with its panels (`bottom: auto`,
   `max-height` from the corridor): pinning its bottom at the tail's content
   height clipped a taller panel, or a second one, to a stale 87px box.
4. The rail's own box is never animated. The layout pass measures it to decide
   how tall the panels may be, so a transitioning `top`/`bottom` fed it a box
   halfway to its destination.
5. `PanelLayoutController.notePreferredPanel()` records the disclosure the user
   asked for; the one-panel-per-side rule keeps that panel and yields the
   previous one. The field existed but was never written, so the owner stayed the
   first expanded panel in DOM order and every other rail icon opened a panel the
   next pass collapsed immediately.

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

| Component              | Role                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `UiButton`             | every action, with variant and busy/disabled state               |
| `UiPanel`              | the panel frame: header, body, footer, collapse control          |
| `UiPanelToggle`        | the rail's disclosure control                                    |
| `UiRail`               | a vertical icon rail, collapsible, with badges                   |
| `UiSegmented`          | mutually exclusive options                                       |
| `UiSelect`, `UiSlider` | form controls bound to the app's state                           |
| `UiChip`, `UiBadge`    | compact state, counters, filters                                 |
| `UiEmpty`              | the one empty/error state every list reuses                      |
| `UiIcon`, `UiTooltip`  | glyph and label without layout side effects                      |
| `UiCard`               | the one titled surface: kicker, title, meta, body, foot          |
| `UiRow`                | the one list row: leading, label, meta, value, trailing          |
| `UiField`              | labelled control with hint, error and the ARIA wiring            |
| `UiToolbar`            | wrapping action strip: search/filters left, actions right        |
| `UiDialog`             | the one modal, delegating focus/inert/Escape to `overlayRuntime` |

Kit rules, enforced by Stylelint overrides (`selector-max-id: 0`,
`declaration-no-important: true`, `color-no-hex: true`):

- no id selectors, no `!important`, no colour literal;
- a component accepts props and slots, never a theme-specific class;
- a component has **no `<style>` block** (see below).

### One styling strategy: `src/ui/styles/kit.css`

Kit anatomy lives in exactly one global sheet, `src/ui/styles/kit.css`, under
the class names the components emit (`.ui-card`, `.ui-card__head`, `.ui-row`,
`.ui-field`, `.ui-toolbar`, and the older `.ui-rail` / `.ui-tooltip` /
`.ui-badge` / `.ui-chip` / `.ui-empty`). The decision is deliberate:

- **the test loader reads global sheets only** — scoped CSS is invisible to
  `node --test`, so a scoped rule could never be asserted by the repo's
  markup/CSS tests;
- **a panel can compose kit markup as classes** (a virtualised list, a table
  row, a keyed `v-for`) instead of being forced to mount a component for every
  cell;
- **one sheet is greppable**: `grep ui-card src/ui/styles` finds every rule of
  a card, which is not true of fifteen `<style scoped>` blocks.

What each layer is allowed to add:

| Layer   | May add                                                                           |
| ------- | --------------------------------------------------------------------------------- |
| the kit | anatomy, states, media preferences — all in `kit.css`                             |
| a panel | **layout of its own region only**: width, grid, sticky offsets, container queries |
| a theme | **colour and material only** for a kit class                                      |

A panel that restates padding, radius, border or type of a kit class is a bug:
the rule belongs in `kit.css`. Dialog anatomy is the exception by design — it
lives in `overlay-layer.css`, which owns `.ui-overlay*` for every modal, and
`kit.css` does not duplicate it.

`.ui-button` follows the same split: `kit.css` owns its box (height, padding,
frame, `--btn-radius` with the control radius as fallback, type), the theme owns
its surface and its states (`theme/apple/controls.css`). The legacy button
classes (`.gev-action-button`, `.scene-btn`, `.panel-surface-control`) still
carry their own geometry until they are migrated, and that block is the last
place where a theme sizes a control.

`.ui-panel` is the other deliberate exception: `theme/apple/panels.css` skins it
because a panel's frame is material, and `panel-surfaces.css` stays unlayered to
hold the frame contract above the legacy panel skins.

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
`@container`, plus how many panels and views import the kit. It also fails on
any literal document plane ("Stacking" above) and on any kit/anatomy conflict
between `kit.css` and a theme sheet. The ceilings live in the script and are
ratchets: raise one only with a stated reason, never to silence a regression.

Current ceilings and measurements: `important 1748/1752`, `ids 3758/3760`,
`hexOutsideTokens 730/730`, `kit/theme conflicts 0`, `literal planes 0`.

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
  `theme/apple/legacy.css` alone, out of 1,752 in the whole front end. It was
  written to win against every component sheet from the last import; only
  splitting it per surface and dropping the flag where the `theme` layer
  already wins removes them.
- **3,758 id selectors** are the legacy vocabulary: they were the only way to
  beat import order. Cascade layers make them unnecessary, but each one must be
  converted with its panel, not by a blind rename.
- **730 hex literals outside tokens** mostly live in themes; they are debt only
  where they sit in component sheets.
- **Kit adoption is 30/52 panels and 35/67 views**: the library is composed, but
  the remaining panels still hand-roll their rows and cards, which is where the
  visual drift comes back.
- `docs/FRONTEND-STANDARDS.md` covers the tooling gates; this document covers
  the architecture they protect.
