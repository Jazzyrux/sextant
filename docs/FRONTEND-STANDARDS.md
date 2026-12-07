# Front-end standards

What this repository now enforces on the front end, how to run it, and the
honest list of what is still not covered. Prettier already owns formatting;
these tools catch defects, not taste.

## Tooling

| Tool                        | Version               | Role                                                                        |
| --------------------------- | --------------------- | --------------------------------------------------------------------------- |
| `eslint`                    | 10.16.0 (flat config) | JS/Vue defects: undefined names, unused bindings, broken template semantics |
| `@eslint/js`                | 10.0.1                | Base recommended rule set                                                   |
| `eslint-plugin-vue`         | 10.13.0               | Vue 3 template and `<script setup>` rules (`flat/recommended`)              |
| `globals`                   | 17.15.0               | Browser + Node + ES2024 globals, so a real undefined name stands out        |
| `stylelint`                 | 18.2.0                | CSS correctness: unknown properties, invalid values, duplicates             |
| `stylelint-config-standard` | 41.1.0                | Base CSS rule set                                                           |
| `postcss-html`              | 2.0.1                 | Lets Stylelint read `<style>` blocks inside `.vue` files                    |

Configs: `eslint.config.mjs`, `.stylelintrc.json`. Formatting stays Prettier's
(`.prettierrc.json`, `npm run format:check`), so every purely stylistic ESLint
template rule and every stylistic Stylelint rule is switched off.

## Commands

```bash
npm run lint        # gate — passes today (clean paths only, see scope)
npm run lint:css    # gate — passes today (clean sheets only)
npm run lint:all    # both gates, what CI should run
npm run lint:ui     # full JS/Vue debt report, expected to fail (see Debt)
npm run lint:css:all # full CSS debt report, 3 real findings today
```

Linting a single-file component's styles:

```bash
npx stylelint "src/ui/views/panels/CommandPalette.vue" --allow-empty-input
```

`postcss-html` is wired through an override, so `.vue` files parse correctly;
that command is not part of the gate yet because the components carry debt that
the CSS gate would then inherit.

## Rule policy

**On** (real breakage): `no-undef`, `no-dupe-keys`, `no-unused-vars`,
`no-useless-assignment`, `no-setter-return`, `getter-return`,
`preserve-caught-error`, the Vue essential rules for `v-for` keys, template
shadows and component registration, plus Stylelint's `property-no-unknown`,
`declaration-block-no-duplicate-properties`, `property-no-deprecated`,
`declaration-property-value-keyword-no-deprecated`.

**Off, with a reason** — never to hide a bug:

- `no-descending-specificity`, `selector-id-pattern`, `selector-class-pattern`,
  `custom-property-pattern`, `keyframes-name-pattern`: this UI is built on
  stable id hooks (`#data-panel`, `#left-panel-stack`, …) and on BEM-ish class
  families; renaming them is a behaviour change, not a lint fix.
- `color-function-notation`, `alpha-value-notation`, `color-hex-length`,
  `color-function-alias-notation`, `value-keyword-case`,
  `at-rule-empty-line-before`, `number-max-precision`,
  `shorthand-property-no-redundant-values`,
  `declaration-block-no-redundant-longhand-properties`: formatting Prettier
  already owns, or churn with no defect behind it.
- `property-no-vendor-prefix`, `value-no-vendor-prefix`: `-webkit-backdrop-filter`
  and friends are required for Safari, which this app targets.
- `selector-no-unmatchable`: false positive on valid modern CSS — `:is()` and
  `:where()` accept pseudo-elements (`:where([data-panel-surface]::before, …)`);
  the rule predates that.
- `declaration-property-value-no-unknown`: values composed from custom
  properties (`box-shadow: var(--focus-ring-line)`) cannot be resolved
  statically; the rule reports valid code.
- `media-query-no-invalid`, `media-feature-range-notation`, `selector-not-notation`,
  `layer-name-pattern`: expressiveness, not defects.

## Architecture rules the standard assumes

1. **Cascade layers.** New sheets declare their layer; the intended order is
   `reset, tokens, base, layout, components, overlays, theme, utilities`. A
   theme wins because of the layer order, never because of `!important`.
2. **Components size against their container**, not the viewport: the same panel
   is 280px in a rail and full width on a phone (`container-type: inline-size`,
   `@container`).
3. **Dialogs are `<dialog>`** with `showModal()`, animated through
   `@starting-style` + `transition-behavior: allow-discrete`, never a JS class
   that flicks open.
4. **Tokens only.** No raw hex outside the token block; Apple material, type
   ramp, radii and hairlines come from `src/ui/styles/apple.css` and
   `overlay-layer.css`.
5. **Touch and keyboard:** 44px targets on coarse pointers, visible
   `:focus-visible` ring, Escape closes, focus returns to the trigger.
6. **Viewport honesty:** `dvh`, not `vh`; `env(safe-area-inset-*)` on every
   edge-fixed surface; nothing clips at 320px wide or 480px tall.
7. **Reduced motion and forced colors** are part of the contract, not an
   afterthought.

## Scope of the gates (why they are narrower than the repo)

The gates run on the paths that are clean _today_, so a red build means a new
defect rather than 180 inherited files:

- `npm run lint` → `src/ui/kit`, `src/ui/commandPalette`,
  `src/ui/liveSourcesPanel`, `src/ui/stores`, `src/layers/liveSources`.
- `npm run lint:css` → the sheets added or rewritten by the overlay/live/dock
  passes (`overlay-layer`, `live-sources`, `command-palette`, `first-run`,
  `provider-settings`, `admin-connections`, `locale-picker`, `panel-surfaces`,
  `responsive`, `mobile-shell`, `panel-containers`).

Ratchet rule: when a path becomes clean, add it to the gate. Never add an
ignore to make a gate pass, and never lower a rule to silence a finding.

## Debt (measured on this branch, `npm run lint:ui` / `lint:css:all`)

### ESLint — 384 messages across 180 of 1176 files

| Rule                                                                                               | Count  |
| -------------------------------------------------------------------------------------------------- | ------ |
| `no-unused-vars`                                                                                   | 328    |
| `no-useless-assignment`                                                                            | 25     |
| `no-control-regex`                                                                                 | 6      |
| `vue/one-component-per-file`                                                                       | 6      |
| `no-regex-spaces`                                                                                  | 4      |
| `preserve-caught-error`                                                                            | 3      |
| `no-irregular-whitespace`                                                                          | 3      |
| `no-misleading-character-class`                                                                    | 2      |
| `no-setter-return`                                                                                 | 2      |
| `no-undef`, `getter-return`, `no-dupe-keys`, `vue/attribute-hyphenation`, `vue/no-template-shadow` | 1 each |

Worst directories: `layers/radio` (39), `ui/applicationShell.js` (39),
`ui/shellFacade.js` (37), `layers/launches` (29), `layers/cctv` (28),
`layers/flights` (24). Most of the debt is dead bindings in layer modules; it is
mechanical and safe to remove file by file.

**Five findings that look like real defects, not style** (reported, not fixed —
they are outside this pass's ownership):

1. `src/layers/bikeshare/registry.js:769` — `CITY_RANGE_BASE_KM` is not defined.
2. `src/live/render.mjs:206` — duplicate key `cloud_cover` (the second wins).
3. `src/layers/wildlifeSightings/records.test.mjs:288` — getter with no return.
4. `src/ui/streetLevelControls.test.mjs:63` — setter returns a value.
5. `src/ui/views/panels/GeoImport.test.mjs:71` — setter returns a value.

### Stylelint — 3 findings in 5,000+ rules across 55 sheets

- `src/ui/styles/business-chat.css:1004` — deprecated `word-break: break-word`.
- `src/ui/styles/foundation.css:224` — deprecated `clip`.
- `src/ui/styles/status.css:296` — deprecated `clip`.

All three are auto-fixable (`stylelint --fix`); they sit in files owned by other
passes, so they are listed rather than touched.

### Not covered yet

- No type checker: the repo has no TypeScript and no `tsc` gate. `node:test`
  imports `.js` directly, so a rename-based migration would break 617 test
  files; the realistic path is JSDoc + `checkJs` on the modules that matter.
- The CSS gate does not yet include `.vue` `<style>` blocks, and neither gate is
  wired into `.github/workflows/` — `npm run lint:all` is ready to be added as a
  step once the parent decides to touch CI.
- ESLint debt is pre-existing; no rule was weakened to reach this state.
