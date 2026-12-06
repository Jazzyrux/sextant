# Panel frame contract

`src/ui/styles/panel-surfaces.css` is the one sheet that owns a rail panel's
frame: the height bound, the scrolling body and the sticky header. It is
unlayered on purpose (see `cascade.css`): the legacy panel skins were written
against import order, so a layered rule would lose to them regardless of
specificity.

## Markup

Every rail panel is a `UiPanel` (through `RailPanel`). The sheet keys on the
hooks that component emits, not on invented attributes:

```html
<div id="data-panel" data-panel-id="data-panel" class="ui-panel panel-collapsible">
  <div class="panel-glow"></div>
  <div class="data-panel-inner ui-scroll" data-panel-scroller>
    <div class="ui-panel__head panel-header" data-panel-header>…</div>
    …body…
  </div>
</div>
```

- `data-panel-id` identifies the panel owner (the same value as its id).
- `data-panel-scroller` is the element that scrolls; the rail never does.
- `data-panel-header` is sticky inside that scroller.

This file used to document `data-panel-surface`, `data-panel-body`,
`data-panel-popup` and the `.panel-surface-*` classes. No component ever emitted
them, so the whole geometry contract was dead — and with it the height bound: the
OFFRE panel grew to 1968px inside a 428px column and every sibling fell to a few
pixels. Those selectors are gone; the markup above is what exists.

## Rules

1. A rail panel is `flex: 0 1 var(--left-panel-allocated-height, auto)`, capped
   by `--left-stack-max-height` on the left and `--right-stack-max-height` on the
   right. The layout pass publishes both from the measured obstacle corridor.
2. A `.collapsed` panel inside a `.layout-exclusive` stack is `display: none`.
3. The body scrolls (`overflow-y: auto`, `overscroll-behavior: contain`); the
   panel itself clips (`overflow: hidden`), so nothing it contains can paint over
   a neighbour.
4. A dialog or dock surface that wants the same skin supplies its own
   `max-height`; this sheet does not guess one.
5. No id selector, no `!important` added. The concealment block for clean view
   keeps the ones the legacy chrome declared.

## Verification

`npm run qa:stacking` drives the real app in Chrome, opens every surface in
1440×900 and 390×844 with both themes, and fails (exit 1) on any of: a surface
painted under the chrome, a visible control whose own hit-test returns another
element, a surface outside the viewport, a control clipped by a `hidden` ancestor
its scroller cannot reveal, a scrim above its panel, or a toast plane under an
open dialog.
