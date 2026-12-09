import * as React from 'react';
import { MoonIcon, SunIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

type Theme = 'light' | 'dark';

function currentTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-ui-theme');
  if (attr === 'cyber') return 'dark';
  if (attr === 'apple') return 'light';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.setAttribute('data-ui-theme', theme === 'dark' ? 'cyber' : 'apple');
  try {
    localStorage.setItem('sextant-theme', theme);
  } catch {
    /* storage refused: the page keeps the theme it has */
  }
}

/** Runs once before paint so a saved theme never flashes the other one. */
export function readSavedTheme() {
  try {
    const saved = localStorage.getItem('sextant-theme');
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
      return;
    }
  } catch {
    /* no storage: system preference decides */
  }
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(dark ? 'dark' : 'light');
}

export function ThemeToggle() {
  const [theme, setTheme] = React.useState<Theme>(() => currentTheme());

  React.useEffect(() => {
    const next = currentTheme();
    setTheme(next);
  }, []);

  const label = theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre';

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="front-target"
            aria-label={label}
            onClick={() => {
              const next: Theme = theme === 'dark' ? 'light' : 'dark';
              applyTheme(next);
              setTheme(next);
            }}
          >
            {theme === 'dark' ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
