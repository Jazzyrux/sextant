// The kit's public surface.
//
// A panel imports from here, never from a component file: the barrel is the
// catalogue, and moving a component inside the kit then costs one line here
// instead of an edit in every caller.
//
// Surfaces:   UiPanel (an in-rail panel), UiCard (a titled card), UiRow (a
//             list row), UiToolbar (a wrapping action strip), UiBar (a command
//             bar with its sub-bar), UiDialog (a modal bound to the shared
//             overlay runtime).
// Controls:   UiButton, UiSegmented, UiSelect, UiSlider, UiPanelToggle,
//             UiBarInput (the field of a bar), UiBarAction (its commands).
// Indicators: UiBadge, UiChip, UiEmpty, UiIcon, UiTooltip.
// Structure:  UiRail (the icon rail), rail.js (its items).
export { default as UiBadge } from './UiBadge.vue';
export { default as UiBar } from './UiBar.vue';
export { default as UiBarAction } from './UiBarAction.vue';
export { default as UiBarInput } from './UiBarInput.vue';
export { default as UiButton } from './UiButton.vue';
export { default as UiCard } from './UiCard.vue';
export { default as UiChip } from './UiChip.vue';
export { default as UiDialog } from './UiDialog.vue';
export { default as UiEmpty } from './UiEmpty.vue';
export { default as UiField } from './UiField.vue';
export { default as UiIcon } from './UiIcon.vue';
export { default as UiPanel } from './UiPanel.vue';
export { default as UiPanelToggle } from './UiPanelToggle.vue';
export { default as UiRail } from './UiRail.vue';
export { default as UiRow } from './UiRow.vue';
export { default as UiSegmented } from './UiSegmented.vue';
export { default as UiSelect } from './UiSelect.js';
export { default as UiSlider } from './UiSlider.js';
export { default as UiToolbar } from './UiToolbar.vue';
export { default as UiTooltip } from './UiTooltip.vue';
