// The application's Pinia instance, owned by the application rather than a view.
//
// A few layer modules keep their presentation state in small Pinia stores (the
// Bhote Koshi event panel, the wind inspection readout, the imagery split). The
// stores are plain state: nothing here mounts a Vue component. This module is
// the one place that creates the instance, so those stores no longer reach into
// the deleted UI runtime.
import { createPinia } from 'pinia';

let pinia = null;

/** The application-wide Pinia instance, created on first use. */
export function applicationPinia() {
  return (pinia ||= createPinia());
}
