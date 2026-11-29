// One configuration, loaded once, for every agent.
//
// `aiConfig()` is the only place a model provider is chosen: the chat, the AI
// enrichment and the programmer all read it. What was missing is that nothing
// loaded `.env`, so every one of them reported "no key" on a project whose
// keys sat in that file. Vite loads this config before any plugin, for `vite`
// and for `vite preview` — which is what `npm run dev` and the watchdog's
// `npm run serve` both start. The load must therefore happen here, not in one
// agent (and not only in the supervisor).
try {
  process.loadEnvFile?.('.env');
} catch {
  // No `.env` is a valid configuration: keys may come from the environment.
}

export { default } from './server/standalone/vite.config.js';
// Preserve existing test and tooling imports while provider modules are split.
export * from './server/providers/local.js';
