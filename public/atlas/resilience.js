/* ATLAS — reprise réseau partagée (étape 61).
 *
 * Un 502 nu (corps vide ou page d'erreur d'hébergeur) et un 503 transitoire
 * ne doivent jamais atteindre l'utilisateur : on retente une fois, court
 * délai, même URL donc même curseur (nextPage / startIndex). Les réponses
 * JSON explicites (source saturée, limite, erreur métier) ne sont jamais
 * rejouées : elles portent déjà un message clair.
 */
(function () {
  'use strict';

  const STATUTS_TRANSITOIRES = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 523, 524, 529]);
  const MESSAGE_TRANSITOIRE = 'Source temporairement indisponible, reprise possible.';

  function estStatutTransitoire(status) {
    return STATUTS_TRANSITOIRES.has(Number(status));
  }

  function attendre(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
  }

  function est502Nu(response, texte) {
    if (Number(response?.status) !== 502) return false;
    const corps = typeof texte === 'string' ? texte.trim() : '';
    if (!corps) return true;
    return /bad gateway|cloudflare|error 502|<title>\s*502/i.test(corps.slice(0, 400));
  }

  function delaiReprise(response, base) {
    let wait = Math.max(0, Number(base) || 220);
    const retryAfter = Number(response?.headers?.get?.('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      wait = Math.min(1500, Math.max(wait, retryAfter * 1000));
    }
    return wait;
  }

  async function fetchResilient(input, init = {}, options = {}) {
    const tries = Math.max(1, Math.trunc(Number(options.tries ?? 2)));
    const base = Math.max(0, Number(options.delayMs ?? 220));
    let lastError = null;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      try {
        const response = await fetch(input, init);
        const status = Number(response?.status);
        if (status === 502 || (status === 503 && attempt < tries - 1)) {
          // Clone pour lire le corps sans le consommer : JSON explicite = pas de rejeu.
          const texte = await response.clone().text().catch(() => '');
          const nu = est502Nu(response, texte) || (status === 503 && !/^\s*\{/.test(texte) && !texte.trim().startsWith('event:'));
          if (nu && attempt < tries - 1) {
            await attendre(delaiReprise(response, base) * (attempt + 1));
            continue;
          }
          if (nu) {
            // Dernier essai encore nu : réponse lisible, jamais un 502 opaque.
            return new Response(JSON.stringify({
              ok: false, code: 'SOURCE_TRANSITOIRE', type: 'transitoire', transitoire: true,
              status: 503, error: MESSAGE_TRANSITOIRE, reason: MESSAGE_TRANSITOIRE,
            }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
          }
        }
        return response;
      } catch (error) {
        lastError = error;
        const nom = String(error?.name || '');
        if (init?.signal?.aborted || nom === 'AbortError' || nom === 'TimeoutError') throw error;
        if (attempt < tries - 1) {
          await attendre(base * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
    throw lastError || new Error(MESSAGE_TRANSITOIRE);
  }

  async function fetchJsonResilient(input, init = {}, options = {}) {
    const response = await fetchResilient(input, init, options);
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!data && !response.ok && estStatutTransitoire(response.status)) {
      data = {
        ok: false, code: 'SOURCE_TRANSITOIRE', type: 'transitoire', transitoire: true,
        status: response.status, error: MESSAGE_TRANSITOIRE, reason: MESSAGE_TRANSITOIRE,
      };
    }
    return { ok: Boolean(response.ok), status: response.status, response, data };
  }

  window.ATLAS_RESILIENCE = {
    fetchResilient, fetchJsonResilient, estStatutTransitoire, est502Nu, MESSAGE_TRANSITOIRE,
  };
})();
