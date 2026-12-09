/**
 * FIXTURE — not real register data.
 *
 * `chain/AU/` documents the ASIC operator, Corporations Act 2001 (Cth) Div 2
 * s 1274 and the real ACN mod-10 check, but no ASIC dataset (CSV or ZIP) is
 * present in this repository or in `services/hub`. These entries exist only to
 * prove that the journey renders a linked case, its evidence and its rights.
 * The ACNs use the real mod-10 check digit, but they name no company. The
 * interface repeats this on screen.
 */
export const REGISTER_FIXTURE = Object.freeze({
  fixture: true,
  label:
    // i18n-ignore: page française autonome du parcours W01
    'Fixture de démonstration — sociétés fictives. Aucune donnée ASIC réelle.',
  reason:
    'Recherché : chain/AU/dossier (documentation seulement), services/hub ' +
    '(aucun jeu australien), data/ (aucun CSV ASIC). Le jeu ASIC Companies ' +
    'existe sous CC BY 3.0 AU mais n’est pas installé ici.',
  versionDate: '2026-12-09',
  source: {
    name: 'Registre de démonstration (fixture locale)',
    law:
      'Fixture : Corporations Act 2001 (Cth) Div 2 s 1274 cité par chain/AU, ' +
      'aucune entrée ASIC réelle',
    license: 'interne (fixture)',
    redistribution: 'établi',
  },
  companies: [
    {
      key: 'batavia-heritage',
      name: 'Batavia Heritage Surveys Pty Ltd',
      kind: 'Proprietary company',
      acn: '123456780',
      abn: null,
      status: 'fixture',
      registeredAt: null,
      linkedWreckIds: ['wikidata:Q810735'],
      linkBasis: 'Fixture : lien posé pour la démonstration, aucune pièce réelle.',
    },
    {
      key: 'cataraqui-claims',
      name: 'Cataraqui Maritime Claims Pty Ltd',
      kind: 'Proprietary company',
      acn: '876543216',
      abn: null,
      status: 'fixture',
      registeredAt: null,
      linkedWreckIds: ['wikidata:Q1050403'],
      linkBasis: 'Fixture : lien posé pour la démonstration, aucune pièce réelle.',
    },
  ],
});

/** The real ACN check: eight digits, weights 8..1, check digit makes ten. */
export function acnCheckDigit(firstEight) {
  const digits = String(firstEight);
  if (!/^\d{8}$/.test(digits)) return null;
  const weights = [8, 7, 6, 5, 4, 3, 2, 1];
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += Number(digits[i]) * weights[i];
  return String((10 - (sum % 10)) % 10);
}

/** Whether a nine-digit string passes the ACN mod-10 check. */
export function isValidAcn(value) {
  const text = String(value ?? '').replace(/\s+/g, '');
  if (!/^\d{9}$/.test(text)) return false;
  return acnCheckDigit(text.slice(0, 8)) === text[8];
}

/** Look up a fixture company by a wreck id. */
export function fixtureCompanyFor(vesselId) {
  return (
    REGISTER_FIXTURE.companies.find((company) =>
      company.linkedWreckIds.includes(vesselId),
    ) ?? null
  );
}
