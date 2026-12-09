/**
 * Pile Connect minimale — couche 4 : `use(path?, handler)`, `next()` ordonné,
 * restauration de `req.url`. Aucune règle métier, aucune route connue.
 */

import { fail, notFound } from './respond.mjs';

export function createStack() {
  const layers = [];
  const stack = {
    use(mount, handler) {
      if (typeof mount === 'function') {
        handler = mount;
        mount = null;
      }
      layers.push({ mount, handler });
      return stack;
    },
    handle(req, res) {
      let index = 0;
      const next = (error) => {
        if (error) return fail(req, res, error);
        const layer = layers[index++];
        if (!layer) return notFound(req, res);
        const original = req.url || '/';
        if (layer.mount) {
          const target = original.split(/[?#]/, 1)[0];
          if (target !== layer.mount && !target.startsWith(`${layer.mount}/`))
            return next();
          req.url = original.slice(layer.mount.length) || '/';
        }
        try {
          const result = layer.handler(req, res, (failure) => {
            req.url = original;
            next(failure);
          });
          if (result && typeof result.catch === 'function')
            result.catch((failure) => {
              req.url = original;
              fail(req, res, failure);
            });
        } catch (failure) {
          req.url = original;
          fail(req, res, failure);
        }
      };
      next();
    },
  };
  return stack;
}
