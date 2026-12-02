import { CITIES, sectorOf } from '../agents/sectors.js';

/**
 * An example drop-in plugin, and a real one: it answers the question a chain
 * asks before opening a point of sale — where is this sector already dense, and
 * where is it absent?
 *
 * Copy this file to start an extension. It is loaded by name from
 * `server/extensions/`, registers one skill and one use case, and needs no edit
 * anywhere else: the console lists it, the API exposes it, and the skill is
 * executable at `POST /api/platform/skills/network.franchise-gaps`.
 *
 * @type {{id: string, setup: (registry: object, context: object) => void}}
 */
export default {
  id: 'franchise-network',
  setup(registry, { getStore }) {
    registry.register({
      id: 'network.franchise-gaps',
      kind: 'skill',
      label: 'Maillage territorial',
      description:
        'Classe une liste de villes par densité d’un secteur, et nomme celles où le livre est vide.',
      input: {
        sector: {
          type: 'string',
          required: true,
          description: 'Secteur du réseau',
        },
        cities: {
          type: 'array',
          description: 'Villes à comparer (défaut : le gazetteer)',
        },
      },
      async run(input = {}) {
        const sector = String(input.sector || 'other');
        const wanted =
          Array.isArray(input.cities) && input.cities.length
            ? CITIES.filter((city) =>
                input.cities.some(
                  (name) =>
                    city.name.toLowerCase() === String(name).toLowerCase(),
                ),
              )
            : CITIES;
        const store = getStore();
        const rows = wanted.map((city) => {
          const matches = store.search({ sector, city: city.name, limit: 500 });
          const revenue = matches.reduce(
            (sum, row) =>
              sum + (Number.isFinite(row.revenue) ? row.revenue : 0),
            0,
          );
          return {
            city: city.name,
            country: city.country,
            count: matches.length,
            revenue,
            lat: city.lat,
            lon: city.lon,
          };
        });
        rows.sort((left, right) => right.count - left.count);
        return {
          sector,
          label: sectorOf(sector).label,
          cities: rows,
          dense: rows.filter((row) => row.count > 0).slice(0, 5),
          gaps: rows.filter((row) => row.count === 0).slice(0, 10),
        };
      },
    });

    registry.register({
      id: 'use-case.franchise-network',
      kind: 'use-case',
      label: 'Déploiement d’un réseau',
      description:
        'Densité par ville, trous de couverture et marché adressable avant une ouverture.',
      skills: ['network.franchise-gaps', 'market.summary', 'companies.targets'],
    });
  },
};
