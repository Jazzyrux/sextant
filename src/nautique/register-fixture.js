// A fixture is a demonstration device. It proves a behaviour, never a real
// performance: every company here is fictional, and the page says so.
//
// What was searched on the real `main` (8888a9c):
// - `chain/AU/` holds a documentary dossier (law, format, sources). It has no
//   ASIC CSV or ZIP.
// - `services/hub` serves no Australian dataset.
// - `data/` holds no ASIC file.
// The ASIC Companies game is published under CC BY 3.0 AU; it is not installed.

export const REGISTER_FIXTURE = {
  // i18n-ignore: page française autonome du parcours W01
  label: 'Fixture de démonstration — sociétés fictives. Aucune donnée ASIC réelle.',
  kind: 'fixture',
  companies: [
    {
      key: 'batavia-heritage-surveys',
      name: 'Batavia Heritage Surveys Pty Ltd',
      acn: '123456780',
      linkedWreckIds: ['wikidata:Q810964'],
      linkBasis: 'Fixture de démonstration : aucun acte, aucun extrait ASIC.',
    },
    {
      key: 'dunbar-maritime-holdings',
      name: 'Dunbar Maritime Holdings Pty Ltd',
      acn: '987654320',
      linkedWreckIds: ['wikidata:Q1265727'],
      linkBasis: 'Fixture de démonstration : aucun acte, aucun extrait ASIC.',
    },
  ],
};

export function companyForRecord(register, recordId) {
  const companies = Array.isArray(register?.companies) ? register.companies : [];
  return (
    companies.find(
      (company) =>
        Array.isArray(company?.linkedWreckIds) &&
        company.linkedWreckIds.includes(recordId),
    ) ?? null
  );
}
