// The source selection moved into the application layer: the shell's Couches
// surface builds the same catalog, and a reusable module may not reach into
// standalone setup. Kept as the entry point the existing callers import.
export * from '../app/layerSources.js';
