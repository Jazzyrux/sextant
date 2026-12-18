/* ATLAS — étape 43 : orchestration cliente des simulations par unités.
 *
 * En production sans binding, une invocation Worker ne peut pas appeler plus
 * de 50 sous-requêtes. Ce module enchaîne donc hors du Worker parent :
 *   1. `unite=plan` résout une fois bbox, recette, grille et filtre NAF ;
 *   2. chaque couche `zone-flux` est lue par unités paginées compactes
 *      (cellules agrégées + curseur + `done`) ;
 *   3. chaque couche WFS est lue par tranches agrégées (même protocole) ;
 *   4. les cellules sont fusionnées localement puis envoyées en POST à
 *      `unite=assemblage`, qui exécute le moteur partagé et rend le résultat
 *      attendu par l'écran de simulation (et ses exports).
 *
 * Aucun état serveur : chaque unité est autonome et rejouable en cas d'échec.
 */
(function (root) {
  'use strict';

  const ROUTE = '/api/atlas/simulation';
  // Les unités lourdes (WFS et tout zone-flux hors `entreprises`) sont
  // sérialisées entre elles ; le parallélisme par défaut reste 1 pour ne pas
  // concentrer la mémoire et le CPU de l'isolate Worker sur plusieurs tranches.
  const PARALLELISME_DEFAUT = 1;
  const TENTATIVES_DEFAUT = 6;
  const STATUTS_REESSAYABLES = new Set([429, 500, 502, 503, 504, 522]);
  const DELAI_BASE_MS = 500;
  const DELAI_MAX_MS = 8000;
  // L'assemblage est un POST lourd et unique : il tolère plus de tentatives
  // et un backoff plus long que les unités, sans changer le séquentiel.
  const TENTATIVES_ASSEMBLAGE_DEFAUT = 10;
  const DELAI_ASSEMBLAGE_BASE_MS = 2000;
  const DELAI_ASSEMBLAGE_MAX_MS = 30000;

  let dernierAssemblage = null;

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
  }

  function delaiReessai(essai, response, baseMs = DELAI_BASE_MS, maxMs = DELAI_MAX_MS) {
    const base = Math.min(maxMs, baseMs * (2 ** Math.max(0, essai)));
    const retryAfter = Number(response?.headers?.get?.('Retry-After'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      return Math.min(maxMs, Math.max(base, retryAfter * 1000));
    }
    return base;
  }

  function attendre(ctx, ms) {
    if (typeof ctx?.pause === 'function') return ctx.pause(ms);
    return pause(ms);
  }

  function urlRelative(url) {
    const base = root.location?.href || 'https://atlas.local';
    const parsed = new URL(String(url || ''), base);
    return `${parsed.pathname}${parsed.search}`;
  }

  async function lireJson(response) {
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return body;
  }

  async function appelUnite(url, ctx) {
    const tentatives = Math.max(1, Number(ctx?.tentatives) || TENTATIVES_DEFAUT);
    let dernier = null;
    for (let essai = 0; essai < tentatives; essai += 1) {
      if (typeof ctx?.estAnnule === 'function' && ctx.estAnnule()) {
        throw new Error('Simulation annulée');
      }
      try {
        const response = await ctx.fetcher(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const body = await lireJson(response);
        const statut = Number(response?.status) || 0;
        dernier = { status: statut, body, erreur: null };
        if (body && typeof body === 'object') {
          const bloque = body.ok === false;
          if (!bloque && response?.ok) return dernier;
          let reessayer;
          if (bloque && body.statut === 'bloque') {
            const amont = Number(body?.blocked?.responseStatus);
            reessayer = essai < tentatives - 1
              && (STATUTS_REESSAYABLES.has(statut)
                || amont == null
                || STATUTS_REESSAYABLES.has(amont));
          } else {
            reessayer = essai < tentatives - 1 && STATUTS_REESSAYABLES.has(statut);
          }
          if (reessayer) {
            await attendre(ctx, delaiReessai(essai, response));
            continue;
          }
          return dernier;
        }
        dernier.erreur = `HTTP ${statut} : réponse illisible`;
        if (essai < tentatives - 1 && STATUTS_REESSAYABLES.has(statut)) {
          await attendre(ctx, delaiReessai(essai, response));
          continue;
        }
        return dernier;
      } catch (error) {
        dernier = {
          status: 0,
          body: null,
          erreur: String(error?.message || error || 'Erreur réseau'),
        };
        if (essai < tentatives - 1) {
          await attendre(ctx, delaiReessai(essai, null));
          continue;
        }
      }
    }
    return dernier || { status: 0, body: null, erreur: 'Appel unité impossible' };
  }

  function creerAccumulateur() {
    return {
      cellules: new Map(),
      horsBbox: 0,
      compteurs: {
        objets: 0,
        objetsLus: 0,
        matched: null,
        pages: 0,
        bytes: 0,
        latencyMs: 0,
        unplaced: 0,
      },
      source: null,
      label: null,
      unit: null,
      unites: 0,
    };
  }

  function fusionnerCellule(cible, source) {
    const compte = Number(source?.compte);
    if (Number.isFinite(compte) && compte > 0) cible.compte += compte;
    for (const [cle, valeur] of Object.entries(source?.metriques || {})) {
      const nombre = Number(valeur);
      if (!Number.isFinite(nombre)) continue;
      cible.metriques[cle] = (cible.metriques[cle] || 0) + nombre;
    }
    for (const [cle, valeur] of Object.entries(source?.sommes || {})) {
      const nombre = Number(valeur);
      if (!Number.isFinite(nombre)) continue;
      cible.sommes[cle] = (cible.sommes[cle] || 0) + nombre;
    }
    for (const [cle, valeur] of Object.entries(source?.moyennes || {})) {
      const sum = Number(valeur?.sum);
      const n = Number(valeur?.n);
      if (!Number.isFinite(sum) || !Number.isFinite(n) || n <= 0) continue;
      if (!cible.moyennes[cle]) cible.moyennes[cle] = { sum: 0, n: 0 };
      cible.moyennes[cle].sum += sum;
      cible.moyennes[cle].n += n;
    }
    for (const exemple of Array.isArray(source?.exemples) ? source.exemples : []) {
      if (cible.exemples.length >= 3) break;
      cible.exemples.push(String(exemple));
    }
  }

  function ajouterUnite(acc, body) {
    acc.unites += 1;
    for (const source of Array.isArray(body?.cellules) ? body.cellules : []) {
      const row = Math.trunc(Number(source?.row));
      const col = Math.trunc(Number(source?.col));
      if (!Number.isFinite(row) || !Number.isFinite(col)) continue;
      const key = `${row}:${col}`;
      let cible = acc.cellules.get(key);
      if (!cible) {
        cible = { row, col, compte: 0, metriques: {}, sommes: {}, moyennes: {}, exemples: [] };
        acc.cellules.set(key, cible);
      }
      fusionnerCellule(cible, source);
    }
    const hors = Number(body?.horsBbox);
    if (Number.isFinite(hors) && hors > 0) acc.horsBbox += hors;

    const compteurs = body?.compteurs && typeof body.compteurs === 'object' ? body.compteurs : null;
    const totalCellules = [...acc.cellules.values()].reduce((sum, cell) => sum + (Number(cell.compte) || 0), 0);
    const objets = Number(compteurs?.objets ?? body?.objects ?? totalCellules);
    const objetsLus = Number(compteurs?.objetsLus ?? body?.objectsRead ?? body?.objects ?? totalCellules);
    const matched = compteurs?.matched ?? body?.matched ?? null;
    if (Number.isFinite(objets)) acc.compteurs.objets += objets;
    if (Number.isFinite(objetsLus)) acc.compteurs.objetsLus += objetsLus;
    if (matched != null && Number.isFinite(Number(matched))) {
      if (acc.compteurs.matched == null) acc.compteurs.matched = Number(matched);
    }
    acc.compteurs.pages += Number(compteurs?.pages ?? body?.pages ?? 0) || 0;
    acc.compteurs.bytes += Number(compteurs?.bytes ?? body?.bytes ?? 0) || 0;
    acc.compteurs.latencyMs += Number(compteurs?.latencyMs ?? body?.latencyMs ?? 0) || 0;
    acc.compteurs.unplaced += Number(compteurs?.unplaced ?? body?.unplaced ?? 0) || 0;
    if (!acc.source && body?.source) acc.source = body.source;
    if (!acc.label && body?.label) acc.label = body.label;
    if (!acc.unit && body?.unit) acc.unit = body.unit;
  }

  function resultatEchec(acc, body, res, libelle) {
    const blocked = body?.blocked && typeof body.blocked === 'object'
      ? body.blocked
      : {
        reason: res?.erreur || body?.error || `Unité ${libelle} indisponible (HTTP ${res?.status ?? 0})`,
        request: null,
        responseStatus: res?.status || null,
        response: res?.erreur || body?.error || null,
        objectsRead: Number(acc.compteurs.objetsLus || 0),
        matched: acc.compteurs.matched,
        pages: Number(acc.compteurs.pages || 0),
        bytes: Number(acc.compteurs.bytes || 0),
        latencyMs: Number(acc.compteurs.latencyMs || 0),
      };
    return { ok: false, ...acc, blocked };
  }

  async function executerZoneFlux(plan, info, ctx) {
    const acc = creerAccumulateur();
    const couche = info.couche;
    let curseur = Number(info.curseurInitial);
    if (!Number.isFinite(curseur)) curseur = couche === 'entreprises' ? 1 : 0;
    try {
      for (;;) {
        const params = new URLSearchParams();
        params.set('type', plan.type);
        params.set('unite', 'zone-flux');
        params.set('couche', couche);
        params.set('bbox', plan.bbox.join(','));
        params.set('grille', String(plan.grille));
        params.set('curseur', String(curseur));
        if (couche === 'entreprises' && plan.naf?.code) params.set('nafCode', plan.naf.code);
        const res = await appelUnite(`${ROUTE}?${params.toString()}`, ctx);
        const body = res?.body;
        if (!body || body.ok === false) return resultatEchec(acc, body, res, `zone-flux:${couche}`);
        ajouterUnite(acc, body);
        const suivant = body.nextCurseur ?? body.curseur?.suivant;
        if (body.done === true || suivant == null) break;
        const valeur = Number(suivant);
        if (!Number.isFinite(valeur) || valeur <= curseur) {
          return resultatEchec(acc, null, { status: 503, erreur: `Curseur zone-flux non progressif pour ${couche}` }, `zone-flux:${couche}`);
        }
        curseur = valeur;
        if (typeof ctx.onProgres === 'function') ctx.onProgres({ couche, unite: 'zone-flux', curseur, unites: acc.unites });
        if (acc.unites > 2000) {
          return resultatEchec(acc, null, { status: 503, erreur: `Plafond d'unités atteint pour ${couche}` }, `zone-flux:${couche}`);
        }
      }
      return { ok: true, ...acc };
    } catch (error) {
      return resultatEchec(acc, null, { status: 0, erreur: String(error?.message || error) }, `zone-flux:${couche}`);
    }
  }

  async function executerWfs(plan, info, ctx) {
    const acc = creerAccumulateur();
    const couche = info.couche;
    let curseur = Number(info.curseurInitial) || 0;
    try {
      for (;;) {
        const params = new URLSearchParams();
        params.set('type', plan.type);
        params.set('unite', 'wfs');
        params.set('couche', couche);
        params.set('bbox', plan.bbox.join(','));
        params.set('grille', String(plan.grille));
        params.set('curseur', String(curseur));
        const res = await appelUnite(`${ROUTE}?${params.toString()}`, ctx);
        const body = res?.body;
        if (!body || body.ok === false) {
          return resultatEchec(acc, body, res, `wfs-zone:${couche}`);
        }
        ajouterUnite(acc, body);
        const suivant = body.nextCurseur ?? body.nextStartIndex;
        if (body.done === true || suivant == null) break;
        const valeur = Number(suivant);
        if (!Number.isFinite(valeur) || valeur <= curseur) {
          return resultatEchec(acc, null, { status: 503, erreur: `Curseur WFS non progressif pour ${couche}` }, `wfs-zone:${couche}`);
        }
        curseur = valeur;
        if (typeof ctx.onProgres === 'function') ctx.onProgres({ couche, unite: 'wfs', curseur, unites: acc.unites });
        if (acc.unites > 5000) {
          return resultatEchec(acc, null, { status: 503, erreur: `Plafond d'unités atteint pour ${couche}` }, `wfs-zone:${couche}`);
        }
      }
      return { ok: true, ...acc };
    } catch (error) {
      return resultatEchec(acc, null, { status: 0, erreur: String(error?.message || error) }, `wfs-zone:${couche}`);
    }
  }

  async function lancerAvecLimite(taches, parallellisme, executer) {
    const resultats = new Array(taches.length);
    if (!taches.length) return resultats;
    const nombre = Math.max(1, Math.min(Math.max(1, Number(parallellisme) || PARALLELISME_DEFAUT), taches.length));
    const lances = new Set();
    let actifs = 0;
    let lourdeActive = false;
    return new Promise((resolve, reject) => {
      const lancer = () => {
        while (actifs < nombre) {
          let courant = -1;
          for (let index = 0; index < taches.length; index += 1) {
            if (lances.has(index)) continue;
            const tache = taches[index];
            if (tache?.lourde && lourdeActive) continue;
            courant = index;
            break;
          }
          if (courant < 0) break;
          lances.add(courant);
          const tache = taches[courant];
          const lourde = Boolean(tache?.lourde);
          actifs += 1;
          if (lourde) lourdeActive = true;
          Promise.resolve()
            .then(() => executer(tache, courant))
            .then(
              (resultat) => { resultats[courant] = resultat; },
              (error) => { reject(error); },
            )
            .finally(() => {
              actifs -= 1;
              if (lourde) lourdeActive = false;
              lancer();
            });
        }
        if (lances.size === taches.length && actifs === 0) resolve(resultats);
      };
      lancer();
    });
  }

  function doitOrchestrer(url) {
    try {
      const u = new URL(String(url || ''), root.location?.href || 'https://atlas.local');
      if (u.pathname !== ROUTE) return false;
      if (u.searchParams.get('unite')) return false;
      if (u.searchParams.has('wfsOnly')) return false;
      const format = u.searchParams.get('format');
      if (format && format !== 'json') return false;
      return true;
    } catch {
      return false;
    }
  }

  async function orchestrer(urlOriginal, options = {}) {
    const fetcher = options.fetcher || (typeof root.fetch === 'function' ? root.fetch.bind(root) : fetch);
    const ctx = {
      fetcher,
      tentatives: Number(options.tentatives) || TENTATIVES_DEFAUT,
      parallellisme: Number(options.parallellisme) || PARALLELISME_DEFAUT,
      pause: typeof options.pause === 'function' ? options.pause : null,
      tentativesAssemblage: Number(options.tentativesAssemblage) || 0,
      estAnnule: options.estAnnule,
      onProgres: options.onProgres,
    };
    const urlPlan = new URL(urlRelative(urlOriginal), root.location?.href || 'https://atlas.local');
    urlPlan.searchParams.set('unite', 'plan');
    const ciblePlan = `${urlPlan.pathname}${urlPlan.search}`;
    const planRes = await appelUnite(ciblePlan, { ...ctx, tentatives: Math.min(ctx.tentatives, 3) });
    const planBody = planRes?.body;
    if (!planBody || typeof planBody !== 'object') {
      return { fallbackDirect: true, erreur: planRes?.erreur || null };
    }
    if (planBody.unite !== 'plan') {
      return { result: planBody, orchestre: false, fallbackDirect: false };
    }
    if (planBody.ok === false) {
      return { fallbackDirect: true, erreur: planBody.error || planBody.blocked?.reason || null };
    }
    if (planBody.orchestre !== true) {
      return { fallbackDirect: true, raison: planBody.raison || null };
    }
    const plan = planBody;
    if (!Array.isArray(plan.bbox) || plan.bbox.length !== 4 || !plan.type) {
      return { fallbackDirect: true, erreur: 'Plan d’orchestration incomplet' };
    }
    const taches = [];
    for (const info of Array.isArray(plan.couches) ? plan.couches : []) {
      taches.push({
        genre: 'couches',
        couche: info.couche,
        lourde: info.couche !== 'entreprises',
        executer: () => executerZoneFlux(plan, info, ctx),
      });
    }
    for (const info of Array.isArray(plan.wfs) ? plan.wfs : []) {
      taches.push({
        genre: 'wfs',
        couche: info.couche,
        lourde: true,
        executer: () => executerWfs(plan, info, ctx),
      });
    }
    if (!taches.length) return { fallbackDirect: true, raison: 'Aucune unité à orchestrer' };
    const resultats = await lancerAvecLimite(taches, ctx.parallellisme, async (tache) => ({
      ...tache,
      resultat: await tache.executer(),
    }));
    const agregats = { couches: {}, wfs: {} };
    let unitesTotal = 0;
    for (const item of resultats) {
      const res = item.resultat;
      const cible = agregats[item.genre];
      if (!res || res.ok !== true) {
        cible[item.couche] = {
          ok: false,
          blocked: res?.blocked || { reason: `Unité ${item.couche} indisponible` },
        };
        continue;
      }
      unitesTotal += Number(res.unites || 0);
      cible[item.couche] = {
        ok: true,
        cellules: [...res.cellules.values()],
        horsBbox: Number(res.horsBbox) || 0,
        compteurs: res.compteurs,
        ...(res.source ? { source: res.source } : {}),
        ...(res.label ? { label: res.label } : {}),
        ...(res.unit ? { unit: res.unit } : {}),
        done: true,
      };
    }
    const corps = {
      cas: plan.cas || null,
      type: plan.type,
      zone: plan.params?.zone || null,
      niveau: plan.params?.niveau || null,
      seuils: plan.params?.seuils || {},
      filtres: plan.params?.filtres || {},
      rendu: plan.params?.rendu || null,
      critere_score: plan.params?.critere_score || null,
      sources: plan.params?.sources || [],
      bbox: plan.bbox,
      origine: plan.origine || null,
      nafInfo: plan.nafInfo || null,
      grille: plan.grille,
      agregats,
    };
    let response = null;
    let body = null;
    let derniereErreur = null;
    const tentativesAssemblage = Math.max(2, ctx.tentativesAssemblage || TENTATIVES_ASSEMBLAGE_DEFAUT);
    for (let essai = 0; essai < tentativesAssemblage; essai += 1) {
      try {
        response = await fetcher(`${ROUTE}?unite=assemblage&format=json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(corps),
          cache: 'no-store',
        });
        body = await lireJson(response);
        const statut = Number(response?.status) || 0;
        if (body && typeof body === 'object') {
          if (body.ok === false && body.statut === 'bloque') break;
          if (body.ok !== false && response?.ok) break;
          derniereErreur = body.error || body.blocked?.reason || `HTTP ${statut} : assemblage en échec`;
          if (essai < tentativesAssemblage - 1 && (STATUTS_REESSAYABLES.has(statut) || !response?.ok)) {
            await attendre(ctx, delaiReessai(essai, response, DELAI_ASSEMBLAGE_BASE_MS, DELAI_ASSEMBLAGE_MAX_MS));
            continue;
          }
          break;
        }
        derniereErreur = `HTTP ${statut} : réponse d’assemblage illisible`;
        if (essai < tentativesAssemblage - 1 && (STATUTS_REESSAYABLES.has(statut) || !response?.ok)) {
          await attendre(ctx, delaiReessai(essai, response, DELAI_ASSEMBLAGE_BASE_MS, DELAI_ASSEMBLAGE_MAX_MS));
          continue;
        }
        break;
      } catch (error) {
        derniereErreur = String(error?.message || error || 'Erreur réseau');
        body = null;
        if (essai < tentativesAssemblage - 1) {
          await attendre(ctx, delaiReessai(essai, null, DELAI_ASSEMBLAGE_BASE_MS, DELAI_ASSEMBLAGE_MAX_MS));
          continue;
        }
      }
    }
    if (!body || typeof body !== 'object') {
      const detail = derniereErreur ? ` : ${derniereErreur}` : '';
      return {
        fallbackDirect: false,
        result: {
          ok: false,
          statut: 'bloque',
          type: plan.type,
          libelle: plan.libelle || plan.type,
          cas: plan.cas ? { id: plan.cas } : null,
          bbox: plan.bbox,
          blocages: [{
            rang: 1,
            code: 'assemblage_bloque',
            source: 'simulation:assemblage',
            raison: `Assemblage de la simulation indisponible après ${tentativesAssemblage} tentatives${detail}`,
            chiffres: {
              unites: unitesTotal,
              reponseStatus: Number(response?.status) || null,
              tentatives: tentativesAssemblage,
            },
          }],
        },
        orchestre: false,
      };
    }
    dernierAssemblage = { corps, result: body };
    return {
      result: body,
      orchestre: true,
      fallbackDirect: false,
      plan,
      unites: unitesTotal,
    };
  }

  async function exporter(format, options = {}) {
    if (!dernierAssemblage) return null;
    const formatKey = ['csv', 'texte', 'geojson', 'pdf'].includes(String(format)) ? String(format) : 'csv';
    const fetcher = options.fetcher || (typeof root.fetch === 'function' ? root.fetch.bind(root) : fetch);
    const tentatives = Math.max(1, Number(options.tentatives) || TENTATIVES_DEFAUT);
    const ctxAttente = { pause: typeof options.pause === 'function' ? options.pause : null };
    let derniereReponse = null;
    for (let essai = 0; essai < tentatives; essai += 1) {
      try {
        const response = await fetcher(`${ROUTE}?unite=assemblage&format=${formatKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: '*/*' },
          body: JSON.stringify(dernierAssemblage.corps),
          cache: 'no-store',
        });
        derniereReponse = response;
        if (response?.ok) return response;
        const statut = Number(response?.status) || 0;
        if (essai < tentatives - 1 && STATUTS_REESSAYABLES.has(statut)) {
          await attendre(ctxAttente, delaiReessai(essai, response));
          continue;
        }
        return response;
      } catch (error) {
        if (essai < tentatives - 1) {
          await attendre(ctxAttente, delaiReessai(essai, null));
          continue;
        }
        throw error;
      }
    }
    return derniereReponse;
  }

  root.ATLAS_SIMULATION_ORCHESTRE = {
    ROUTE,
    doitOrchestrer,
    orchestrer,
    exporter,
    dernierAssemblage: () => dernierAssemblage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
