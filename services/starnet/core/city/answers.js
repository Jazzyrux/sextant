/**
 * Les reponses sur la ville.
 *
 * Une question nomme une cellule, un pays ou une salle ; la reponse cite la
 * ligne reelle qui porte l'information.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { join } from 'node:path';

function matchCell(city, question) {
  const raw = String(question || '');
  const needle = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  return (
    (city.cells || []).find((cell) => {
      const code = String(cell.code || '');
      // Un code de cellule est en majuscules (« AU », « ET », « FR »). Sans
      // cette règle, le mot français « et » désignerait l’Éthiopie.
      const codePattern = new RegExp(
        `(^|[^A-Za-z0-9])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`,
      );
      const name = String(cell.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return codePattern.test(raw) || (name.length > 2 && needle.includes(name));
    }) || null
  );
}

/**
 * JARVIS de la cité : une réponse déterministe sur les seules mesures du
 * snapshot. Il refuse ce qu'il ne mesure pas.
 */
function allCityFloors(city) {
  return (city.buildings || []).flatMap((building) =>
    (building.floors || []).map((floor) => ({ ...floor, buildingId: building.id, buildingLabel: building.label })),
  );
}

function findCountryFloor(city, question) {
  const raw = String(question || '');
  const needle = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  const countryBuilding = (city.buildings || []).find((building) => building.id === 'pays');
  return (
    (countryBuilding?.floors || []).find((floor) => {
      const code = String(floor.code || '');
      const codePattern = new RegExp(
        `(^|[^A-Za-z0-9])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`,
      );
      const name = String(floor.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return codePattern.test(raw) || (name.length > 2 && needle.includes(name));
    }) || null
  );
}

function findRoom(city, question) {
  const needle = String(question || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!needle) return null;
  for (const floor of allCityFloors(city)) {
    for (const room of floor.rooms || []) {
      const label = String(room.label || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (label.length > 3 && needle.includes(label)) return { floor, room };
    }
  }
  return null;
}

/**
 * JARVIS de la cité : une réponse déterministe sur les seules mesures du
 * snapshot. Il refuse ce qu'il ne mesure pas.
 */
export function answerCity(question, city) {
  if (city?.available === false) {
    const blocker = Array.isArray(city.blockers) ? city.blockers[0] : null;
    return {
      answer: `Cité indisponible : ${blocker?.reason || city.note || 'snapshot absent.'}`,
      sources: blocker?.source ? [blocker.source] : [],
      blocked: true,
      blockers: Array.isArray(city.blockers) ? city.blockers : [],
    };
  }
  const q = String(question || '').trim();
  const lower = q
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const source = [
    'services/starnet/core/city.js',
    'agent.roster.json',
    'agent.save.json',
    'runs.jsonl',
    '.gev/agents/factions.json',
    '.gev/starnet/city-runs/index.json',
    '.gev/starnet/activities.json',
    'docs/ATLAS-STARNET-DOSSIER.txt',
    'data/starnet/roadmap.json',
  ];
  if (!q) {
    return {
      answer:
        'Pose une question sur les bâtiments, les étages pays, le document de 114 pages, le lot automatique de cinq pays, JARVIS, ULTRON ou la production.',
      sources: source,
    };
  }
  if (/(lot|batch|paquet|cinq|dix|10 pays|iphone|install)/.test(lower)) {
    const batch = city.batch || {};
    return {
      answer: `Lot automatique : ${batch.autoLimit ?? 10} pays par passage. En cours : ${(batch.running || []).join(', ') || 'aucun'}. Prochain lot : ${(batch.next || []).join(', ') || 'aucun'}. Déclenchés par le propriétaire : ${(batch.manual || []).join(', ') || 'aucun'}. File restante : ${batch.queued ?? '—'}. Un déclenchement manuel passe devant le lot.`,
      sources: source,
    };
  }
  if (/(document|dossier|volume|page|114)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'document');
    const volumes = (building?.floors || [])
      .map((floor) => `${floor.label} ${floor.name} (${floor.pages} p.)`)
      .join(' · ');
    return {
      answer: `Document mère : ${city.totals?.pages ?? '—'} pages sur ${city.totals?.volumes ?? '—'} volumes. ${volumes || 'Dossier illisible.'} Chaque page est lue dans docs/ATLAS-STARNET-DOSSIER.txt, sans résumé inventé.`,
      sources: source,
    };
  }
  if (/(commerce|commercial|exploitation|marque|boutique en ligne)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'commerce');
    const rows = (building?.floors || [])
      .map(
        (floor) =>
          `${floor.name} : ${floor.rooms.length} salle(s), run ${floor.proposal?.sourceRunId || 'non tracé'}`,
      )
      .join(' · ');
    return {
      answer: `Exploitation commerciale : ${building?.totals?.floors ?? 0} étage(s) construit(s) sur ${building?.proposals?.total ?? 0} proposition(s), ${building?.proposals?.pending ?? 0} en attente d’approbation. ${rows || 'Aucun étage : la Cité n’invente ni activité ni revenu.'} ${building?.note || ''}`,
      sources: source,
    };
  }
  if (/(service|prescripteur|secteur|catalogue)/.test(lower)) {
    const building = (city.buildings || []).find((row) => row.id === 'services');
    const rows = (building?.floors || [])
      .map((floor) => `${floor.name} : ${floor.rooms.length} salle(s)`)
      .join(' · ');
    return {
      answer: `Services & boutiques : ${building?.totals?.floors ?? 0} étage(s) construit(s) sur ${building?.proposals?.total ?? 0} proposition(s), ${building?.proposals?.pending ?? 0} en attente d’approbation. ${rows || 'Aucun étage : les agents n’ont pas encore proposé quoi inventer, où et comment.'} ${building?.note || ''}`,
      sources: source,
    };
  }
  if (/(immeuble|batiment|building|etage|floor|tour)/.test(lower)) {
    const rows = (city.buildings || [])
      .map(
        (building) =>
          `${building.label} (${building.floors.length} étage(s), ${building.totals?.rooms ?? 0} salle(s))`,
      )
      .join(' · ');
    return {
      answer: `${city.totals?.buildings ?? '—'} bâtiments · ${city.totals?.floors ?? '—'} étages · ${city.totals?.rooms ?? '—'} salles. ${rows}.`,
      sources: source,
    };
  }
  if (/(harness|station|installe|corps|physique)/.test(lower)) {
    return {
      answer: `Station physique : ${city.totals.harnessAgents ?? '—'} agent(s) chargé(s) sur ${city.totals.agents} au roster · ${city.totals.countries} étages pays · ${city.totals.rooms} salles. Le harness ne spawne que les corps installés ; le donjon et le roster gardent tous les agents.`,
      sources: source,
    };
  }
  if (/(jarvis)/.test(lower)) {
    const jarvis = city.cores.jarvis;
    return {
      answer: `${jarvis.active} main(s) JARVIS active(s) dans ${jarvis.cellsWithHands} étage(s) pays · ${jarvis.done} faite(s) · ${jarvis.failed} échec(s) · ${jarvis.decisions} décision(s) · ${jarvis.threads} fil(s) de concertation.`,
      sources: source,
    };
  }
  if (/(ultron|orchestrateur|orchestrateur d.?etage)/.test(lower)) {
    const ultron = city.cores.ultron;
    return {
      answer: `${ultron.present ?? ultron.cells} étage(s) pays ont un orchestrateur présent (le chef de bataillon, aussi appelé Ultron) sur ${ultron.cells} · ${ultron.working ?? 0} en travail · ${ultron.busy} en mission · ${ultron.awake} réveillé(s) · ${ultron.dormant} jamais réveillé(s) · ${ultron.situations} en situation.`,
      sources: source,
    };
  }
  if (/(niveau|level|xp|monte)/.test(lower)) {
    const top = city.top.filter((cell) => cell.workLevel > 1).slice(0, 5);
    return {
      answer: `Niveau de cellule = 1 + livrables mesurés. ${city.totals.deliverables} livrable(s) mesuré(s) · niveau max ${city.totals.maxWorkLevel ?? '—'} · XP approuvé ${city.totals.xpApproved} · niveau d’agent max ${city.totals.maxAgentLevel ?? '—'}. L’XP vient du registre de croissance : il n’est crédité que sur un volume réellement produit (fiches écrites, enrichies, juridictions lues, recette apprise). ${top.length ? `En tête : ${top.map((cell) => `${cell.code} niveau ${cell.workLevel}`).join(', ')}.` : 'Aucune cellule n’a encore de livrable.'}`,
      sources: source,
    };
  }
  if (/(production|produit|travail|run|livrable)/.test(lower)) {
    const top = city.top.slice(0, 5);
    return {
      answer: `${city.totals.runs} run(s) enregistré(s), ${city.totals.runsDone} terminé(s), ${city.totals.tasksDone} tâche(s) mesurée(s), ${city.totals.deliverables} livrable(s). ${top.length ? `Pays en tête : ${top.map((cell) => `${cell.code} (${cell.measured})`).join(', ')}.` : ''}`,
      sources: source,
    };
  }
  if (/(cellule|salle|bureau|equipe|role|donjon)/.test(lower)) {
    const country = findCountryFloor(city, q);
    if (country) {
      return {
        answer: `${country.label} · ${country.name} (${country.code}) · ${country.statusLabel} · ${country.agents} agent(s) · ${country.rolesOk}/${country.rolesTotal} rôle(s) répondus · ${country.rooms.length} salle(s) · orchestrateur ${country.orchestrator?.name || 'absent'}${country.orchestrator ? ` (${country.orchestrator.status})` : ''} · JARVIS ${country.jarvis?.active ?? 0} main(s) · ${country.production.measured} travail(x) mesuré(s) · niveau ${country.production.workLevel}.`,
        sources: source,
      };
    }
    const found = findRoom(city, q);
    if (found) {
      const { floor, room } = found;
      return {
        answer: `${room.label} · ${floor.buildingLabel} · ${floor.label} ${floor.name} · ${room.statusLabel}${room.agentName ? ` · ${room.agentName}` : ''}${room.lastResult ? ` · ${room.lastResult}` : ''}${room.lastError ? ` · erreur : ${room.lastError}` : ''}.`,
        sources: source,
      };
    }
    return {
      answer:
        'Chaque étage pays est un bataillon de salles : poste de commandement, neuf équipes, unité d’acquisition, concertation et annexe JARVIS. Nomme un pays ou une salle pour son état mesuré.',
      sources: source,
    };
  }
  const country = findCountryFloor(city, q);
  if (country) {
    return {
      answer: `${country.label} · ${country.name} · ${country.statusLabel} · ${country.agents} agent(s) · ${country.rooms.length} salle(s) · ${country.production.measured} travail(x) mesuré(s).`,
      sources: source,
    };
  }
  return {
    answer: `${city.totals.buildings} bâtiments · ${city.totals.floors} étages · ${city.totals.rooms} salles · ${city.totals.countries} pays · ${city.totals.pages} pages · ${city.totals.agents} agents au roster · ${city.totals.harnessAgents} corps chargés · ${city.totals.deliverables} livrable(s). Pose une question sur un pays, une salle, le document, le commerce, les services ou le lot automatique.`,
    sources: source,
  };
}
