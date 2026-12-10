import * as React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { readSavedTheme } from './theme-toggle';

/** Mount one front entry: saved theme first, then the app in strict mode. */
export function mountApp(App: React.ComponentType) {
  readSavedTheme();
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
