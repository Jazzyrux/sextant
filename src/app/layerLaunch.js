/* Ce que choisir une couche fait à la carte.
 *
 * Décision pure, pour être vérifiée sans navigateur : une couche sans données
 * est refusée avec une phrase, une couche connue du gestionnaire s'active, une
 * source de l'atlas active l'indicateur qui la contient, et une couche du
 * registre des flux passe par la couche `world-feeds`, qui lit une entrée.
 */

/**
 * @param {{id: string, donnees?: {disponible?: boolean}}} layer le résultat choisi
 * @param {{knownLayers?: string[], indicatorBySource?: Record<string, string>}} context
 * @returns {{action: 'refuse'|'layer'|'indicator'|'world-feed'|'missing', layerId?: string, message: string}}
 */
export function planLayerLaunch(layer, context = {}) {
  const id = String(layer?.id || '');
  const known = context.knownLayers || [];
  const indicators = context.indicatorBySource || {};

  if (!layer?.donnees?.disponible) {
    return {
      action: 'refuse',
      message:
        'Cette couche n’a pas de données publiées : rien n’est dessiné sur la carte.',
    };
  }
  if (known.includes(id)) {
    return {
      action: 'layer',
      layerId: id,
      message: 'Couche posée sur la carte.',
    };
  }
  if (indicators[id]) {
    return {
      action: 'indicator',
      layerId: indicators[id],
      message: 'Couche posée sur la carte.',
    };
  }
  // Une entrée du registre des flux se dessine par la couche `world-feeds` :
  // c'est l'index qui le dit. Sans lecteur déclaré, la carte ne dessinerait
  // rien : le résultat ne le promet pas.
  if (layer?.lecteur === 'flux' && context.worldFeeds !== false) {
    return {
      action: 'world-feed',
      layerId: 'world-feeds',
      message: 'Couche posée sur la carte.',
    };
  }
  return {
    action: 'missing',
    message: 'Cette couche n’a pas de lecteur dans cette page : rien n’est dessiné.',
  };
}

/** La source de l'atlas vers l'indicateur qui la contient, depuis la liste des indicateurs. */
export function indicatorMap(indicators = []) {
  const map = {};
  for (const indicator of indicators) {
    for (const member of indicator.members || []) {
      const id = typeof member === 'string' ? member : member?.layerId;
      if (id && !map[id]) map[id] = indicator.id;
    }
  }
  return map;
}

/**
 * La couche déjà posée qui porte ce résultat, ou `null`.
 *
 * Un second clic sur le même résultat ne repose rien : il dit « déjà posée ».
 * La couche des flux porte une entrée à la fois : c'est `entree` qui décide.
 *
 * @param {{id: string}} layer le résultat choisi
 * @param {{action: string, layerId?: string}} plan le plan de pose
 * @param {{enabledLayers?: string[], layerParams?: Record<string, any>}} context
 * @returns {string|null} l'identifiant de la couche posée
 */
export function placedLayer(layer, plan, context = {}) {
  const enabled = context.enabledLayers || [];
  const params = context.layerParams || {};
  if (!plan || plan.action === 'refuse' || plan.action === 'missing') return null;
  if (plan.action === 'world-feed') {
    const id = plan.layerId || 'world-feeds';
    const entree = params[id]?.entry;
    return enabled.includes(id) && entree === layer?.id ? id : null;
  }
  const id = plan.layerId;
  return id && enabled.includes(id) ? id : null;
}
