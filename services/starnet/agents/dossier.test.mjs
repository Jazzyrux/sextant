import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDossier,
  dossierPatch,
  identityFromConnector,
  legalFormOf,
  legalPagesIn,
  linksFor,
  nameScore,
  parseLegalNotices,
  researchCompany,
  staffBandOf,
} from './dossier.js';

const NOTICE = `<html><head><title>Boulangerie Martin — pains au levain</title>
<meta name="description" content="Boulangerie artisanale à Lyon, pains au levain et viennoiseries." />
</head><body>
<p>SARL au capital de 150 000 euros. RCS Lyon B 123 456 789.
TVA FR 12 345678901. Code APE 62.01Z.
Directeur de la publication : Jean Dupont.
Contact : contact@boulangerie-martin.fr</p>
</body></html>`;

/**
 * A connector answer as the agent books it: the paths it learned, plus the
 * endpoint that answered. This is what the dossier reads now — no country
 * branch, no register written into this file.
 */
const CONNECTOR = {
  registrationKind: 'SIREN',
  registration: '123456789',
  fields: {
    name: 'BOULANGERIE MARTIN',
    registration: '123456789',
    vat: 'FR12345678901',
    legalForm: '5710',
    activity: '10.71C',
    employees: 20,
    founded: 1998,
    status: 'actif',
    address: '12 rue de la Paix',
    postalCode: '69001',
    city: 'Lyon',
    officers: [{ name: 'JEAN MARTIN', role: 'Gérant' }],
  },
  steps: [{ source: 'annuaire', matched: 'BOULANGERIE MARTIN', score: 100 }],
  sources: [
    {
      label: 'Annuaire des entreprises',
      url: 'https://annuaire-entreprises.data.gouv.fr/entreprise/123456789',
    },
  ],
};

const REGISTRY = {
  siren: '123456789',
  nom_complet: 'BOULANGERIE MARTIN',
  nom_raison_sociale: 'BOULANGERIE MARTIN',
  nature_juridique: '5710',
  categorie_entreprise: 'PME',
  date_creation: '1998-04-02',
  etat_administratif: 'A',
  nombre_etablissements: 3,
  nombre_etablissements_ouverts: 2,
  tranche_effectif_salarie: '12',
  annee_tranche_effectif_salarie: '2024',
  section_activite_principale: 'G',
  siege: {
    siret: '12345678900017',
    activite_principale: '10.71C',
    adresse: '12 RUE DES HALLES 69002 LYON',
    code_postal: '69002',
    libelle_commune: 'LYON',
    coordonnees: '45.764,4.8357',
  },
  dirigeants: [
    {
      nom: 'MARTIN',
      prenoms: 'JEAN',
      annee_de_naissance: '1970',
      qualite: 'Gérant',
      type_dirigeant: 'personne physique',
    },
  ],
  finances: { annee: '2024', ca: 1_850_000, resultat_net: 96_000 },
};

test('the INSEE legal form code becomes the label a reader understands', () => {
  assert.equal(
    legalFormOf('5710').label,
    'Société par actions simplifiée (SAS)',
  );
  assert.equal(
    legalFormOf('5499').label,
    'Société à responsabilité limitée (SARL)',
  );
  assert.deepEqual(legalFormOf('9999'), { code: '9999', label: null });
  assert.equal(legalFormOf(null), null);
});

test('a staff band keeps its published range and its lower bound', () => {
  assert.deepEqual(staffBandOf('12'), {
    code: '12',
    headcount: 20,
    label: '20 à 49 salariés',
  });
  assert.equal(staffBandOf('53').headcount, 10_000);
  assert.equal(staffBandOf('zz').headcount, null);
});

test('legal notices state what no open registry publishes', () => {
  const found = parseLegalNotices(
    NOTICE,
    'https://boulangerie-martin.fr/mentions',
  );
  assert.deepEqual(found.capital, {
    value: 150_000,
    currency: 'EUR',
    url: 'https://boulangerie-martin.fr/mentions',
  });
  assert.match(found.legalForm.label, /SARL/);
  assert.equal(found.rcs.siren, '123456789');
  assert.equal(found.rcs.city, 'Lyon');
  assert.equal(found.vat.value, 'FR12345678901');
  assert.equal(found.naf.code, '62.01Z');
  assert.equal(found.publicationDirector.name, 'Jean Dupont');
  assert.deepEqual(found.emails.values, ['contact@boulangerie-martin.fr']);
  assert.match(found.description.value, /Boulangerie artisanale/);
});

test('a capital written in millions or with thousands dots is read correctly', () => {
  assert.equal(
    parseLegalNotices("<p>SAS au capital de 1,2 million d'euros</p>").capital
      .value,
    1_200_000,
  );
  assert.equal(
    parseLegalNotices('<p>SARL au capital de 10.000 euros</p>').capital.value,
    10_000,
  );
  assert.equal(
    parseLegalNotices('<p>aucun capital ici</p>').capital,
    undefined,
  );
});

test('a registry hit must match the name and the place, not just the name', () => {
  // The matcher now lives with the connector agent; what the dossier must keep
  // is the rule: an exact name in another town is a different company.
  assert.equal(nameScore('SAS Boulangerie Martin', 'Boulangerie Martin'), 100);
  assert.equal(nameScore('MARIO SURF SCHOOL', 'MARIO'), 26);
  assert.equal(nameScore('Boulangerie Martin', 'Boulangerie Martin Lyon'), 82);
});

test('only the company’s own legal pages are read, never a foreign host', () => {
  const html = `<a href="/mentions-legales">Mentions légales</a>
    <a href="/contact">Contact</a>
    <a href="https://autre.fr/contact">Contact</a>
    <a href="/produits">Nos produits</a>`;
  assert.deepEqual(legalPagesIn(html, 'https://exemple.fr'), [
    'https://exemple.fr/mentions-legales',
    'https://exemple.fr/contact',
  ]);
});

test('a seen profile is a profile, everything else is a search link', () => {
  const links = linksFor(
    { name: 'Boulangerie Martin', city: 'Lyon' },
    {
      searchResults: [
        { url: 'https://www.linkedin.com/company/boulangerie-martin/' },
        {
          url: 'https://www.tripadvisor.fr/Restaurant_Review-g1-d2-Reviews-Martin-Lyon.html',
        },
      ],
    },
  );
  assert.equal(links.linkedin.kind, 'profile');
  assert.equal(links.tripadvisor.kind, 'profile');
  assert.equal(links.googleMaps.kind, 'search');
  assert.match(links.googleMaps.url, /maps\/search/);
  assert.match(links.linkedinPeople.url, /search\/results\/people/);

  const bare = linksFor({ name: 'Sans Profil', city: 'Lyon' });
  assert.equal(bare.linkedin.kind, 'search');
  assert.equal(bare.tripadvisor.kind, 'search');
});

test('a dossier copies the registry identity and reports what it lacks', () => {
  const dossier = buildDossier({
    company: {
      id: 'annuaire:123456789',
      name: 'Boulangerie Martin',
      city: 'Lyon',
    },
    registry: identityFromConnector(CONNECTOR),
    pages: [{ url: 'https://boulangerie-martin.fr', text: NOTICE }],
    searchResults: [],
    at: 1_700_000_000_000,
  });
  assert.equal(dossier.identity.siren, '123456789');
  assert.equal(dossier.identity.registration, '123456789');
  assert.equal(dossier.identity.registrationKind, 'SIREN');
  assert.equal(
    dossier.identity.legalForm.label,
    'Société par actions simplifiée (SAS)',
  );
  assert.equal(dossier.identity.staff.label, '20 salariés');
  assert.equal(dossier.identity.founded, 1998);
  assert.equal(dossier.identity.capital.value, 150_000);
  assert.equal(dossier.activity.nafCode, '10.71C');
  assert.deepEqual(dossier.people[0], {
    name: 'JEAN MARTIN',
    role: 'Gérant',
    birthYear: null,
    kind: null,
    siren: null,
  });
  // The ladder is part of the dossier: three rungs, each with what it filled.
  assert.equal(dossier.levels.levels.length, 3);
  assert.equal(dossier.levels.levels[0].status, 'ok');
  assert.equal(dossier.levels.levels[0].connector.source, 'annuaire');
  assert.equal(dossier.levels.depth, 3);
  assert.ok(
    dossier.missing.some((entry) => entry.field === 'fiche LinkedIn vérifiée'),
  );
  assert.ok(dossier.score > 0 && dossier.score < 100);
});

test('the dossier fills empty fields and never overwrites an established one', () => {
  const dossier = buildDossier({
    company: { name: 'Boulangerie Martin', city: 'Lyon' },
    registry: identityFromConnector(CONNECTOR),
    pages: [{ url: 'https://boulangerie-martin.fr', text: NOTICE }],
  });
  const patch = dossierPatch(dossier, {
    phone: '+33478000000',
    name: 'Boulangerie Martin',
  });
  assert.equal(patch.phone, undefined, 'a known phone stays');
  assert.equal(patch.legalForm, 'Société par actions simplifiée (SAS)');
  assert.equal(patch.legalCapital, 150_000);
  assert.equal(patch.employees, 20);
  assert.equal(patch.employeesBand, '20 salariés');
  assert.equal(patch.siren, '123456789');
  assert.equal(patch.registration, '123456789');
  assert.equal(patch.registrationKind, 'SIREN');
  assert.equal(patch.naf, '10.71C');
  assert.equal(patch.revenue, undefined, 'no revenue invented by a connector');
  assert.equal(patch.dossier, dossier);
  assert.equal(patch.dossierAt, dossier.builtAt);
  assert.match(patch.director, /JEAN MARTIN — Gérant/);
});

test('one company costs one homepage, its legal pages and one registry query', async () => {
  const fetched = [];
  const searched = [];
  const dossier = await researchCompany(
    {
      name: 'Boulangerie Martin',
      city: 'Lyon',
      website: 'https://boulangerie-martin.fr',
    },
    {
      // No learned connector for this company: the pages still answer, and
      // level 0 stays empty instead of being guessed.
      smith: { ensure: async () => null },
      fetchPage: async (url) => {
        fetched.push(url);
        return url.endsWith('/mentions-legales')
          ? { url, text: NOTICE }
          : {
              url,
              text: `<title>Boulangerie Martin</title>
                <a href="/mentions-legales">Mentions légales</a>
                <a href="/contact">Contact</a>`,
            };
      },
      search: async (query) => {
        searched.push(query);
        return {
          results: [{ url: 'https://www.linkedin.com/company/martin/' }],
        };
      },
      at: 1_700_000_000_000,
    },
  );
  assert.equal(fetched.length, 3, 'homepage plus two internal pages');
  assert.equal(searched.length, 2);
  assert.equal(dossier.identity.registration, null);
  assert.equal(dossier.identity.capital.value, 150_000);
  assert.equal(dossier.links.linkedin.kind, 'profile');
  assert.ok(
    dossier.notes.some((note) => note.startsWith('Registre :')),
    'the missing register is said, not hidden',
  );
  assert.equal(dossier.builtAt, 1_700_000_000_000);
});

test('a stored website without a scheme is crawled, a post is not a profile', async () => {
  const fetched = [];
  const dossier = await researchCompany(
    {
      name: 'Mario Surf School',
      city: 'La Paz',
      country: 'MX',
      website: 'WWW.MARIOSURFSCHOOL.COM',
      instagram: 'https://www.instagram.com/p/DVlkM8YD_zK',
      facebook: 'https://www.facebook.com/share/abc',
    },
    {
      fetchPage: async (url) => {
        fetched.push(url);
        return { url, text: '<title>Mario Surf</title>' };
      },
      search: null,
    },
  );
  assert.equal(fetched[0], 'https://WWW.MARIOSURFSCHOOL.COM');
  assert.equal(dossier.contact.website, 'https://WWW.MARIOSURFSCHOOL.COM');
  assert.equal(
    dossier.contact.socials.instagram,
    null,
    'a published post is not the company account',
  );
  assert.equal(dossier.contact.socials.facebook, null);
});

test('a registry that does not answer is a note, not an invented identity', async () => {
  const dossier = await researchCompany(
    { name: 'Inconnue SARL', city: 'Lyon', country: 'FR' },
    {
      smith: { ensure: async () => null },
      fetchPage: async () => null,
      search: null,
    },
  );
  assert.equal(dossier.identity.siren, null);
  assert.ok(dossier.notes.length >= 1);
  assert.ok(
    dossier.missing.some((entry) =>
      entry.field.startsWith('identifiant légal'),
    ),
  );
});
