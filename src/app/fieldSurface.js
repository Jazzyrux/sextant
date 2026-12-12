/* La surface d'un champ : une seule autorité pour la variable, le rendu,
 * l'intervalle, l'échelle et la provenance.
 *
 * La barre de recherche ne dessine plus rien : elle ouvre cette surface, qui
 * lit l'état de la couche, applique le choix et rend une image chiffrée de
 * l'état obtenu (primitives, millisecondes, échelle). Ce qui n'est pas
 * dessinable le dit à la place du chiffre.
 */
import { renderChoices } from './renderModes.js';

const DEFAULT_CLOCK = () =>
  typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();

/** Ce que la surface montre quand la variable demandée n'est pas dans le champ. */
export function missingVariableMessage(variable) {
  return `La variable « ${variable} » n’est pas dans le champ lu : rien n’a changé.`;
}

/** Ce que la surface montre quand un rendu ne va pas à cette variable. */
export function undrawableMessage(render, variable) {
  return `Le rendu « ${render} » n’est pas dessinable pour ${variable} : rien n’a changé.`;
}

/**
 * Une surface de champ, branchée sur une couche qui sait déjà dessiner.
 *
 * @param {{layer: {getStats: Function, getRenderStats: Function,
 *   setParams: Function}, licence?: string|null, clock?: () => number}} options
 */
export function createFieldSurface({
  layer,
  licence = null,
  rendus = [],
  clock = DEFAULT_CLOCK,
} = {}) {
  /** Les deux lignes de la fiche pour ce rendu, mot pour mot. */
  function choiceFor(kind) {
    return renderChoices(rendus).find((item) => item.kind === kind) || null;
  }

  let opened = false;
  let variable = null;
  let render = null;
  let interval = null;
  let measure = null;
  let message = null;

  function provenance(stats) {
    return {
      source: stats?.source || null,
      resolution: stats?.resolution || null,
      cycle: stats?.cycle || null,
      validTime: stats?.validTime || null,
      licence: licence || null,
    };
  }

  /** L'état de la surface, prêt à afficher. Une lecture, jamais deux. */
  function snapshot() {
    const stats = layer?.getRenderStats ? layer.getRenderStats() : null;
    return {
      opened,
      variable,
      render,
      interval,
      unit: stats?.unit || null,
      scale: stats?.scale || null,
      variables: stats?.variables || [],
      renders: (stats?.variables || []).find((entry) => entry.id === variable)
        ?.renders || [],
      note: stats?.note || null,
      ajoute: render ? choiceFor(render)?.ajoute || null : null,
      trahit: render ? choiceFor(render)?.trahit || null : null,
      nodes: stats?.nodes || 0,
      measure,
      message,
      provenance: provenance(stats),
    };
  }

  /** Applique un choix, puis mesure ce qui a été dessiné. */
  function apply(next = {}) {
    const before = layer?.getRenderStats ? layer.getRenderStats() : null;
    const list = before?.variables || [];
    if (!list.length) {
      message = 'Aucun champ lu : rien à dessiner.';
      measure = null;
      return snapshot();
    }
    const wanted =
      next.variable || variable || list[0].id;
    const entry = list.find((item) => item.id === wanted);
    if (!entry) {
      message = missingVariableMessage(wanted);
      return snapshot();
    }
    let wantedRender =
      next.render || render || entry.defaultRender || entry.renders[0];
    if (!entry.renders.includes(wantedRender)) {
      // Une variable demandée seule prend son premier rendu possible ; un
      // rendu demandé seul, et impossible, est refusé et dit.
      if (next.render) {
        message = undrawableMessage(wantedRender, entry.label || entry.id);
        measure = null;
        return snapshot();
      }
      wantedRender = entry.defaultRender || entry.renders[0];
    }
    // Changer de variable repart de son intervalle par défaut : on n'envoie
    // pas celui de la variable précédente.
    const changingVariable = entry.id !== variable;
    variable = entry.id;
    render = wantedRender;
    interval = Number(next.interval) > 0 ? Number(next.interval) : interval;
    const payload = { render, variable };
    if (!changingVariable && interval) payload.interval = interval;
    const start = clock();
    layer.setParams(payload);
    const elapsed = Math.round(clock() - start);
    const stats = layer.getRenderStats();
    // L'intervalle affiché est celui que la couche applique vraiment.
    if (Number(stats?.interval) > 0) interval = Number(stats.interval);
    if (!stats?.nodes) {
      message = 'Aucun champ lu : rien à dessiner.';
      measure = null;
    } else if (!stats.drawn) {
      message = stats.note || 'Ce rendu n’a rien à dessiner.';
      measure = null;
    } else {
      message = null;
      measure = {
        primitives: stats.drawn,
        ms: Math.max(0, elapsed),
        scale: stats.scale || null,
        unit: stats.unit || null,
        note: stats.note || null,
      };
    }
    return snapshot();
  }

  return {
    open(next = {}) {
      opened = true;
      return apply(next);
    },

    close() {
      opened = false;
      return snapshot();
    },

    setVariable(next) {
      return apply({ variable: next });
    },

    setRender(next) {
      return apply({ render: next });
    },

    setInterval(next) {
      interval = Number(next) > 0 ? Number(next) : null;
      return apply({});
    },

    snapshot,
  };
}
