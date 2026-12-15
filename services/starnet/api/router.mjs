/**
 * Table de routage — couche 4 : monter les contrôleurs dans l'ordre observé.
 * Aucune règle métier, aucun accès disque.
 */

import { createStack } from './http/stack.mjs';
import { healthGuard } from './controllers/health.mjs';
import { readModelController } from './controllers/read-model.mjs';
import { ratingsController } from './controllers/ratings.mjs';
import { mandateController } from './controllers/mandates.mjs';
import { produceController } from './controllers/produce.mjs';
import { providerMount } from './controllers/providers.mjs';
import { createProviderLoader } from './providers.mjs';

export function createRouter({ root }) {
  const stack = createStack();
  stack.use(healthGuard);
  stack.use(mandateController);
  stack.use('/api/starnet', readModelController({ root }));
  stack.use(ratingsController);
  stack.use(produceController);
  const { ensureProvider, ensureProviders } = createProviderLoader(stack, root);
  stack.use(providerMount(ensureProvider));
  return { stack, ensureProviders };
}
