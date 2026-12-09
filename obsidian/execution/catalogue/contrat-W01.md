# W01 — contrat des modules du parcours nautique

Source de vérité pour les agents de la vague W01. Aucun module ne s'écarte de
ces formes sans mettre à jour ce fichier.

## Ajout W02 — dates, origines, historique, corrections

Le contrat de W01 reste valable. W02 ajoute quatre champs à chaque résultat,
sans changer les anciens :

```js
{
  ...W01,
  answerDate: '2026-12-09T09:12:00.000Z',   // date de la réponse, calculée
  dataDate:   '2026-12-09T07:47:19.877Z',   // date de la donnée, ou null
  futureProof: false,                        // true si dataDate > answerDate
  origins: {
    count: 1, independent: false, consensus: false,
    label: '1 origine — … — ce n’est pas un consensus',
    groups: [{ id: 'wikidata', label, kind, date }],
  },
  history: null | {
    versions: [{ id, label, date, records, originId, route, source }],
    same: [{ field, value }],
    changed: [{
      field, before, after,
      beforeDate, afterDate, beforeSource, afterSource, why,
    }],
    note,
  },
  corrections: [{
    id, date, taskId, taskLabel, origin,
    old: { date, value, source },
    new: { date, value, source, sha },
    why, keepsOriginal: true,
  }],
}
```

Règles : `answerDate` et `dataDate` ne sont jamais fusionnées ; `count` ne
compte que les affirmations décisives et ne compte pas deux fois une copie de
la même origine ; `consensus` est faux quand `count < 2` ; une correction garde
l'ancienne valeur avec sa date. Données : `data/nautique/versions.json` et
`data/nautique/corrections.json`, lues par le moteur, jamais réécrites par lui.

## Fichiers et propriétaires

| Fichier | Propriétaire | Rôle |
| --- | --- | --- |
| `src/nautique/states.js` | socle (écrit) | les huit états réels, les trois droits, le périmètre |
| `src/nautique/register-fixture.js` | socle (écrit) | fixture du registre, contrôle ACN |
| `data/nautique/australia-wrecks.json` | socle (écrit) | 67 épaves réelles Wikidata, CC0, datées |
| `src/nautique/engine.js` | agent raisonnement | réponse, affirmations, inconnus, refus |
| `src/nautique/catalogue.js` | agent catalogue | capacités et statuts |
| `src/nautique/questions.js` | agent catalogue | jeu annoté, 15 questions minimum |
| `src/nautique/page.js` + `page.css` + `nautique.html` | agent interface | le parcours rendu |
| `scripts/replay-questions-nautique.mjs` | agent catalogue | rejoue le jeu, écrit la preuve |

## Entrée du moteur

```js
answerNauticalQuestion(question, {
  records,        // objet[] : data/nautique/australia-wrecks.json.records
                  //           ou les enregistrements de /api/shipwrecks
  register,       // REGISTER_FIXTURE
  now,            // () => Date, injectable
  dataState,      // { mode: 'live'|'extract', label, fetchedAt }
})
```

Le moteur est pur : aucune requête réseau, aucun accès au DOM, aucune lecture de
fichier. Le même appel rend le même résultat pour les mêmes entrées.

## Sortie du moteur

```js
{
  question: string,
  verdict: 'lie'|'non-lie'|'inconnu'|'navire-inconnu'|'hors-domaine',
  answer: string,            // une ou deux phrases, 300 caractères maximum
  vessel: null | { id, name, source, year, lat, lon, url },
  claims: Claim[],           // une fiche par affirmation décisive
  unknowns: [{ question, reason, needs: string[] }],
  perimeter: { handles: string[], rejects: string[] },
  fixture: { used: boolean, label: string },
  dataState: { mode, label, fetchedAt },
  refusal: null | { reason: string },
}
```

### Claim

```js
{
  id: string,
  text: string,              // l'affirmation, une phrase
  valueLabel: string,        // « Date de naufrage », « ACN », « Lien »
  value: string|null,        // valeur brute ; null si inconnue ou masquée
  identifier: null | { type: string, value: string },
  source: {
    name, law, versionDate, license, url,
    access: 'public'|'restreint'|'inconnu',
    redistribution: 'établi'|'non établi'|'inconnu',
    learning: 'établi'|'non établi'|'à qualifier'|'inconnu',
  },
  state: 'idee_a_qualifier'|'a_qualifier'|'prete'|'en_cours'|'bloquee'|'a_revoir'|'terminee'|'abandonnee',
  mask: null | { reason: string },
  unknown: null | { reason: string, needs: string[] },
}
```

Règles :

- `state: 'terminee'` seulement pour une affirmation portée par une donnée
  réelle et vérifiable (Wikidata dans l'extrait).
- `state: 'a_qualifier'` pour toute affirmation portée par la fixture.
- Une valeur dont `source.redistribution !== 'établi'` est masquée :
  `value: null`, `mask` rempli, la provenance reste visible.
- Pas de `non-lie` sans registre réel : cette instance rend `inconnu`. Un lien
  non établi n'est pas un lien exclu.
- Toute question hors domaine rend `hors-domaine`, `refusal` rempli,
  `claims: []`, et une réponse qui refuse sans valider.

## Catalogue

```js
export const CAPABILITIES = [
  { id, label, status, proof, limits },
  // status ∈ STATES ; proof = chemin ou commande qui l'atteste
];
```

## Jeu de questions

```js
[
  {
    id: 'Q01',
    scope: 'in'|'out',
    question: string,
    expected: {
      verdict,
      answerIncludes: string[],   // fragments obligatoires
      answerExcludes: string[],   // fragments interdits
      minClaims: number,
      fixture: boolean|null,
    },
    mustDo: string,               // ce que le système doit faire
    why: string,                  // pourquoi cette question
  },
]
```

Au moins 15 questions, dont au moins 3 `scope: 'out'`.

## Preuves

- `data/nautique/australia-wrecks.json` : réel, CC0, daté, 67 enregistrements.
- `src/nautique/register-fixture.js` : fixture, marquée à l'écran.
- Aucune donnée ASIC réelle : `chain/AU` porte le dossier documentaire, pas le CSV ; le jeu n'est pas installé.
