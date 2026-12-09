// Rendu de la page. Fonctions globales, appelées par app.js.

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function quand(iso) {
  if (!iso) return 'date inconnue';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'date inconnue';
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function pastille(s) {
  const v = String(s || '').toLowerCase();
  const cls = ['success', 'vert'].includes(v) ? 'vert'
    : ['failure', 'rouge', 'timed_out', 'cancelled'].includes(v) ? 'rouge'
      : 'attente';
  return '<span class="pastille ' + cls + '">' + esc(s || 'inconnu') + '</span>';
}

function rendreCommit(c) {
  if (!c) { document.getElementById('commit').innerHTML = '<p class="petit">Commit non lisible.</p>'; return; }
  document.getElementById('commit').innerHTML =
    '<dl class="fiche">' +
    '<dt>sha</dt><dd class="mono">' + esc(c.court) + '</dd>' +
    '<dt>message</dt><dd>' + esc(c.message || '(sans message)') + '</dd>' +
    '<dt>date</dt><dd>' + esc(quand(c.date)) + '</dd>' +
    '<dt>auteur</dt><dd>' + esc(c.auteur || 'inconnu') + '</dd>' +
    '</dl>';
}

function rendreApi(api, pays) {
  const el = document.getElementById('api');
  if (!api || !api.nombre) { el.innerHTML = '<p class="petit">Contrat OpenAPI non lisible.</p>'; return; }
  const lignes = api.endpoints.map((e) => (
    '<tr><td class="mono">' + esc(e.methode) + '</td><td class="mono">' + esc(e.chemin) +
    '</td><td>' + esc(e.resume) + '</td></tr>'
  )).join('');
  const paysLignes = (pays || []).map((p) => (
    '<tr><td class="mono">' + esc(p.iso2) + '</td><td>' + esc(p.nom) +
    '</td><td>' + (p.atteint ? esc(p.atteint) : '<em>aucun état atteint</em>') +
    '</td><td>' + esc(p.plafond) + '</td></tr>'
  )).join('');
  el.innerHTML =
    '<p class="petit">' + esc(api.titre) + (api.version ? ' · version ' + esc(api.version) : '') +
    ' · <strong>' + api.nombre + ' endpoints</strong> · lus dans <code>' + esc(api.lecture) + '</code></p>' +
    '<div class="défile"><table><thead><tr><th>Méthode</th><th>Chemin</th><th>Opération</th></tr></thead><tbody>' +
    lignes + '</tbody></table></div>' +
    '<h3 class="suite">Pays servis</h3>' +
    '<div class="défile"><table><thead><tr><th>ISO</th><th>Pays</th><th>État atteint</th><th>Plafond</th></tr></thead><tbody>' +
    paysLignes + '</tbody></table></div>' +
    '<p class="petit">L’état atteint est celui des données. Un plafond n’est jamais dépassé, même si une source le laisse croire.</p>';
}

function rendreChaines(chaines) {
  const el = document.getElementById('chain');
  const blocs = (chaines || []).filter(Boolean).map((c) => {
    const maillons = c.maillons.map((m) => {
      const etat = (!m.fait && !m.fichiers.length) ? '<span class="pastille attente">non commencé</span>'
        : m.fait ? '<span class="pastille vert">fait</span>'
          : '<span class="pastille attente">en cours</span>';
      return '<tr><td class="mono">maillon ' + m.n + '</td><td>' + etat + '</td><td>' +
        (m.fichiers.length ? esc(m.fichiers.map((f) => f.nom).join(', ')) : 'aucun fichier') + '</td></tr>';
    }).join('');
    const fichiers = c.fichiers.map((f) => (
      '<li><code>' + esc(f.nom) + '</code> · ' + (Math.round(f.taille / 102.4) / 10) + ' Ko</li>'
    )).join('');
    const etatTxt = c.atteint ? '<span class="pastille vert">' + esc(c.atteint) + '</span>'
      : '<span class="pastille attente">aucun état atteint</span>';
    return '<div class="carte"><h3><span class="mono">' + esc(c.iso) + '</span> ' + esc(c.nom) + ' ' + etatTxt + '</h3>' +
      (c.plafond_atteint ? '<p class="petit">Plafond déclaré par le dossier : ' + esc(c.plafond_atteint) + '</p>' : '') +
      (c.affirmations != null ? '<p class="petit">' + c.affirmations + ' affirmations dans le dossier.</p>' : '') +
      '<div class="défile"><table><thead><tr><th>Maillon</th><th>État</th><th>Fichiers</th></tr></thead><tbody>' +
      maillons + '</tbody></table></div>' +
      '<p class="petit">Fichiers présents (' + c.fichiers.length + ') :</p><ul class="liste">' + fichiers + '</ul></div>';
  }).join('');
  el.innerHTML = blocs || '<p class="petit">Aucune chaîne lisible.</p>';
}

function rendreCoffre(k) {
  const el = document.getElementById('vault');
  if (!k) { el.innerHTML = '<p class="petit">Coffre non lisible.</p>'; return; }
  const lignes = k.volumes.map((v) => (
    '<tr><td class="mono">' + esc(v.id) + '</td><td>' + esc(v.titre) + '</td><td>' + v.notes + '</td></tr>'
  )).join('');
  const t = k.taches || {};
  el.innerHTML =
    '<div class="défile"><table><thead><tr><th>Vol.</th><th>Titre</th><th>Notes</th></tr></thead><tbody>' +
    lignes + '</tbody></table></div>' +
    '<dl class="fiche bas">' +
    '<dt>notes</dt><dd><strong>' + k.notes_total + '</strong> dans les volumes' +
    (k.notes_racine ? ' · ' + k.notes_racine + ' à la racine du coffre' : '') + '</dd>' +
    '<dt>tâches</dt><dd><strong>' + (t.total != null ? t.total : '?') + '</strong> tâches globales' +
    (t.faites != null ? ' · ' + t.faites + ' cochées' : '') + '</dd>' +
    '<dt>apprent.</dt><dd><strong>' + k.apprentissages + '</strong> entrées d’apprentissage</dd>' +
    '</dl>';
}

function rendreWorkflows(liste) {
  const el = document.getElementById('wf');
  if (!liste || !liste.length) {
    el.innerHTML = '<p class="petit">État des workflows indisponible pour le moment.</p>';
    return;
  }
  const lignes = liste.map((w) => (
    '<tr><td>' + esc(w.nom) + '</td><td>' + pastille(w.conclusion) + '</td><td>' +
    (w.lien ? '<a href="' + esc(w.lien) + '" rel="noopener noreferrer">dernier passage</a>' : '—') +
    '</td><td>' + esc(quand(w.date)) + '</td></tr>'
  )).join('');
  el.innerHTML =
    '<div class="défile"><table><thead><tr><th>Workflow</th><th>État</th><th>Lien</th><th>Passage</th></tr></thead><tbody>' +
    lignes + '</tbody></table></div>' +
    '<p class="petit">Le lien mène au dernier passage sur <code>main</code>. Le dépôt est privé : le lien s’ouvre pour les membres.</p>';
}

function rendreSources(s) {
  const el = document.getElementById('src');
  if (!s) { el.innerHTML = '<p class="petit">Liste des sources non lisible.</p>'; return; }
  const lignes = s.retenues.map((l) => (
    '<tr><td class="mono">' + esc(l.id) + '</td><td>' + esc(l.nom) + '</td><td>' + esc(l.type) +
    '</td><td>' + esc(l.licence) + '</td><td>' + esc(l.couverture) + '</td></tr>'
  )).join('');
  const pays = (s.pays && s.pays.length) ? '<h3 class="suite">Plafonds par pays (fichier des couches)</h3>' +
    '<div class="défile"><table><thead><tr><th>ISO</th><th>Pays</th><th>Autorité</th><th>Plafond</th></tr></thead><tbody>' +
    s.pays.map((p) => '<tr><td class="mono">' + esc(p.iso2) + '</td><td>' + esc(p.nom) + '</td><td>' +
      esc(p.autorite || '—') + '</td><td>' + esc(p.plafond) + '</td></tr>').join('') +
    '</tbody></table></div>' : '';
  el.innerHTML =
    '<p class="petit"><strong>' + s.retenues.length + ' couches retenues</strong>, ' + s.ecartees.length +
    ' écartées · lues dans <code>data/sources/layers.json</code>' +
    (s.verifie_le ? ' · vérifiées le ' + esc(quand(s.verifie_le)) : '') + '</p>' +
    '<div class="défile"><table><thead><tr><th>Id</th><th>Source</th><th>Type</th><th>Licence</th><th>Couverture</th></tr></thead><tbody>' +
    lignes + '</tbody></table></div>' + pays;
}

// Rend toutes les sections et garde la position de lecture.
function rendre(etat) {
  const y = window.scrollY;
  const pays = {};
  ((etat.sources && etat.sources.pays) || []).forEach((p) => { pays[p.iso2] = p.plafond; });
  const servis = (etat.chaines || []).filter(Boolean).map((c) => ({
    iso2: c.iso,
    nom: c.nom,
    atteint: c.atteint,
    plafond: pays[c.iso] || 'non tranché',
  }));
  rendreCommit(etat.commit);
  rendreApi(etat.api, servis);
  rendreChaines(etat.chaines);
  rendreCoffre(etat.coffre);
  rendreWorkflows(etat.workflows);
  rendreSources(etat.sources);
  document.getElementById('pied').textContent = 'Données assemblées le ' + quand(etat.genere_le) +
    ' · commit ' + (etat.commit ? etat.commit.court : '?') + '.';
  requestAnimationFrame(() => window.scrollTo(0, y));
}
