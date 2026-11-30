/**
 * Boucle d'auto-évolution, bornée par trois portes non négociables.
 *
 *  1. preuve   — le signal doit citer un fichier ou une URL du dépôt ;
 *  2. nouveauté — pas de skill déjà existant sous ce nom, pas de familles
 *                 concurrentes (même signature) ;
 *  3. gain     — `coverageDelta` doit être strictement positif.
 *
 * Une promotion écrit le SKILL.md et l'inscrit dans la mémoire partagée ;
 * un rejet est journalisé avec sa raison. Rien n'est supprimé : `retire()`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { errorSlug } from './coverageSignal.js';
import { incidentName, renderSkill, signature } from './skillsIndex.js';

export function propose(signal) {
  if (signal.kind === 'amend') return { action: 'amend', name: signal.existing, signal };
  const suffix = signal.errorSlug ?? errorSlug(signal.error);
  return { action: 'create', name: incidentName(signal.source, suffix), signal, suffix };
}

export function gate(proposal, memory, { skillsDir = '.agents/skills' } = {}) {
  const { name, signal } = proposal;
  // Porte 1 : preuve. Porte 2 : nouveauté. Porte 3 : gain mesuré — dans cet ordre,
  // pour qu'un signal rejoué soit dit « doublon » et non « sans gain ».
  if (!signal.evidence) return { pass: false, reason: 'preuve absente' };
  const existing = memory.active('skills', name);
  if (proposal.action === 'create' && existing) {
    return { pass: false, reason: `doublon de ${existing.source}` };
  }
  if (proposal.action === 'create' && existsSync(join(skillsDir, name))) {
    return { pass: false, reason: `déjà présent sur disque : ${join(skillsDir, name)}` };
  }
  if (!Number.isFinite(signal.coverageDelta) || signal.coverageDelta <= 0) {
    return { pass: false, reason: 'aucun gain mesuré' };
  }
  if (proposal.action === 'amend' && !existing) {
    return { pass: false, reason: 'amendement sans skill existant' };
  }
  const family = signature(name);
  const rival = memory
    .list('skills')
    .find((row) => row.key !== name && signature(row.key) === family);
  if (rival) {
    return { pass: false, reason: `famille déjà couverte par ${rival.key}` };
  }
  return { pass: true };
}

export function runCycle({
  memory,
  skillsDir = '.agents/skills',
  signals,
  agent = 'evolver',
  write = true,
}) {
  const decisions = [];
  for (const signal of signals) {
    memory.log('signal.received', agent, signal);
    const proposal = propose(signal);
    const verdict = gate(proposal, memory, { skillsDir });
    if (!verdict.pass) {
      memory.log('skill.rejected', agent, { name: proposal.name, reason: verdict.reason });
      decisions.push({ name: proposal.name, decision: 'rejected', reason: verdict.reason });
      continue;
    }
    const path = join(skillsDir, proposal.name, 'SKILL.md');
    const previous = memory.active('skills', proposal.name);
    const version = previous ? Number(JSON.parse(previous.value).version ?? 1) + 1 : 1;
    if (!write) {
      memory.log('skill.proposed', agent, {
        name: proposal.name,
        path,
        evidence: signal.evidence,
        reason: 'à blanc (--dry-run) : rien n’est écrit',
      });
      decisions.push({ name: proposal.name, decision: 'proposed', version, path });
      continue;
    }
    mkdirSync(join(skillsDir, proposal.name), { recursive: true });
    writeFileSync(
      path,
      renderSkill({
        name: proposal.name,
        description: `${signal.source} — ${signal.error}`,
        body: [
          `# ${proposal.name}`,
          '',
          `Source : ${signal.source}${signal.country ? ` (${signal.country})` : ''}`,
          `Erreur : ${signal.error}`,
          `Preuve : ${signal.evidence}`,
          `Gain mesuré : ${signal.coverageDelta} lignes manquantes`,
          `Version : ${version}`,
          '',
          'Étapes : reproduire la panne hors pipeline, corriger la source,',
          're-mesurer (recensement inchangé, carnet en hausse), consigner la preuve.',
        ].join('\n'),
      }),
    );
    memory.remember({
      scope: 'skills',
      key: proposal.name,
      value: { path, kind: 'incident', version, coverageDelta: signal.coverageDelta },
      source: signal.evidence,
      confidence: 0.7,
      agent,
    });
    memory.log('skill.promoted', agent, {
      name: proposal.name,
      path,
      version,
      evidence: signal.evidence,
    });
    decisions.push({ name: proposal.name, decision: previous ? 'amended' : 'promoted', version, path });
  }
  return decisions;
}

export function retire({ memory, skillsDir = '.agents/skills', name, agent = 'evolver', reason }) {
  if (!existsSync(join(skillsDir, name))) return { status: 'absent' };
  const result = memory.retract('skills', name, agent, reason);
  memory.log('skill.retired', agent, { name, reason });
  return result;
}
