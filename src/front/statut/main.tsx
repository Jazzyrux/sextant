import * as React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { readSavedTheme } from '../components/theme-toggle';
import { App } from './app';

readSavedTheme();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
