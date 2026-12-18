/* ATLAS — générateur déterministe de nouveaux cas d'usage B2B.
 *
 * Les 10 000 cas `ATL-*` sont des exemples. Ce module produit, à partir des
 * référentiels existants (secteurs, archétypes, méthodes, territoires,
 * sources), des demandes formulées comme de vrais utilisateurs, en français
 * et dans les langues des 21 pays du catalogue. Un cas est une question
 * structurée, jamais une réponse : aucun résultat, score ou seuil calculé.
 *
 * Toutes les dimensions viennent des catalogues du dépôt. Seuls le vocabulaire
 * de formulation (gabarits de langues) et les codes de contraintes génériques
 * vivent ici.
 */
import { normalizeText } from '../src/layers/atlas/caseCatalogue.js';
import { ARCHETYPES } from './atlas-cases-archetypes.mjs';
import { FAMILIES } from './atlas-cases-familles.mjs';
import { METHODS } from './atlas-cases-methodes.mjs';
import { MONDE_SOURCES, SOURCES, SOURCE_BY_NAME } from './atlas-cases-sources.mjs';
import { TERRITOIRES } from './atlas-cases-territoires.mjs';

export const INVENTION_ID_PREFIX = 'ATLX-';
export const INVENTION_VERSION = 1;
export const INVENTION_DEFAULT_SEED = 'atlas-invention-v1';
export const INVENTION_DEFAULT_COUNT = 5000;
export const INVENTION_GENERATED_AT = '2026-12-18';

/* Langues officielles ou usuelles des 21 pays déjà présents dans TERRITOIRES. */
export const LANGUAGES_BY_COUNTRY = Object.freeze({
  France: ['fr'],
  Italie: ['it'],
  Belgique: ['fr', 'nl', 'de'],
  Luxembourg: ['fr', 'de'],
  Suisse: ['de', 'fr', 'it'],
  Espagne: ['es'],
  Allemagne: ['de'],
  Portugal: ['pt'],
  'Pays-Bas': ['nl'],
  'Royaume-Uni': ['en'],
  Irlande: ['en'],
  Norvège: ['no'],
  Suède: ['sv'],
  Danemark: ['da'],
  Pologne: ['pl'],
  Autriche: ['de'],
  Canada: ['fr', 'en'],
  'États-Unis': ['en'],
  Australie: ['en'],
  Brésil: ['pt'],
  Argentine: ['es'],
});

/* Contraintes métier génériques (codes stables, sans valeur de réponse). */
export const BUSINESS_CONSTRAINTS = Object.freeze([
  'delai_court',
  'budget_serre',
  'multi_sites',
  'zone_rurale',
  'site_unique',
  'donnees_recentes',
  'contrainte_reglementaire',
  'saisonnalite',
  'croissance_rapide',
  'reprise_activite',
]);

export const DIFFICULTIES = Object.freeze(['facile', 'moyenne', 'exigeante']);

export const FORBIDDEN_ANSWER_FIELDS = Object.freeze([
  'reponse', 'réponse', 'resultat', 'résultat', 'result', 'answer', 'solution',
  'score', 'valeur', 'valeur_calculee', 'prix', 'prix_indicatif', 'seuils',
  'livrable', 'simulation', 'classement', 'recommandation',
]);

const STYLE_BY_TEMPLATE = ['court', 'familier', 'detaille', 'direct', 'operationnel'];
const TYPO_RATE = 0.16;

/* Les 11 langues du catalogue : besoin par type de demande + gabarits. */
const PHRASES = {
  fr: {
    needs: {
      implantation: 'trouver le meilleur emplacement pour un point de vente de {secteur}',
      ciblage: 'cibler les zones et clientèles prioritaires de {secteur}',
      acces: "améliorer l'accès aux services de {secteur}",
      risque: 'repérer les sites de {secteur} les plus exposés aux risques',
      reseau: 'réorganiser le réseau de {secteur} pour réduire coûts et délais',
      prix_foncier: 'fixer les bons niveaux de prix et de loyers pour {secteur}',
      renovation: 'prioriser la rénovation des actifs de {secteur}',
      conformite: 'vérifier les contraintes réglementaires pour {secteur}',
      tournee: 'organiser les tournées et interventions de {secteur}',
      ressource: "sécuriser les ressources de {secteur} (foncier, main-d'œuvre, eau, énergie)",
      concurrence: 'cartographier la concurrence de {secteur} et repérer les zones blanches',
      allocation: 'répartir le budget et le parc de {secteur}',
      veille: 'suivre les permis, ouvertures et marchés récents pour {secteur}',
      partenaires: 'trouver les bons partenaires et fournisseurs pour {secteur}',
    },
    templates: [
      '{Besoin} sur {zone}.',
      "Salut, j'ai besoin de {besoin} sur {zone}, tu peux m'aider ?",
      "On doit {besoin} sur {zone}. Quelles données tu croises et qu'est-ce que je peux obtenir concrètement ?",
      'Peux-tu {besoin} dans la zone {zone} ? Merci.',
      "Bonjour, je cherche à {besoin} sur {zone}. Donne-moi une sortie exploitable pour décider cette semaine.",
    ],
  },
  en: {
    needs: {
      implantation: 'find the best location for a {secteur} site',
      ciblage: 'target the best areas and customers for {secteur}',
      acces: 'improve access to {secteur} services',
      risque: 'find the {secteur} sites most exposed to risk',
      reseau: 'reorganize the {secteur} network to cut costs and delays',
      prix_foncier: 'set the right price and rent levels for {secteur}',
      renovation: 'prioritize renovation of {secteur} assets',
      conformite: 'check regulatory constraints for {secteur}',
      tournee: 'plan field visits and service rounds for {secteur}',
      ressource: 'secure resources for {secteur} (land, workforce, water, energy)',
      concurrence: 'map competitors in {secteur} and find white spots',
      allocation: 'allocate budget and sites for {secteur}',
      veille: 'track recent permits, openings and tenders for {secteur}',
      partenaires: 'find the right partners and suppliers for {secteur}',
    },
    templates: [
      'Help me {besoin} in {zone}.',
      'Hi, I need to {besoin} around {zone} — can you help?',
      'We have to {besoin} for {zone}. Which data would you combine, and what output can I get?',
      'Can you {besoin} for {zone}? Thanks.',
      'Hello, I want to {besoin} in {zone}. Give me something actionable I can use this week.',
    ],
  },
  it: {
    needs: {
      implantation: 'trovare la migliore posizione per un punto vendita di {secteur}',
      ciblage: 'selezionare le zone e i clienti prioritari per {secteur}',
      acces: 'migliorare l’accesso ai servizi di {secteur}',
      risque: 'individuare i siti di {secteur} più esposti ai rischi',
      reseau: 'riorganizzare la rete di {secteur} per ridurre costi e tempi',
      prix_foncier: 'fissare i livelli giusti di prezzi e affitti per {secteur}',
      renovation: 'dare priorità alla ristrutturazione degli asset di {secteur}',
      conformite: 'verificare i vincoli normativi per {secteur}',
      tournee: 'organizzare i giri e gli interventi per {secteur}',
      ressource: 'mettere al sicuro le risorse per {secteur} (suolo, personale, acqua, energia)',
      concurrence: 'mappare la concorrenza di {secteur} e trovare le aree scoperte',
      allocation: 'ripartire budget e siti per {secteur}',
      veille: 'seguire permessi, aperture e bandi recenti per {secteur}',
      partenaires: 'trovare i giusti partner e fornitori per {secteur}',
    },
    templates: [
      'Aiutami a {besoin} in {zone}.',
      'Ciao, devo {besoin} su {zone}, puoi darmi una mano?',
      'Dobbiamo {besoin} per {zone}. Quali dati incroci e che risultato posso ottenere?',
      'Puoi {besoin} nella zona {zone}? Grazie.',
      'Buongiorno, voglio {besoin} in {zone}. Mi serve qualcosa di concreto per decidere questa settimana.',
    ],
  },
  nl: {
    needs: {
      implantation: 'de beste locatie vinden voor een vestiging van {secteur}',
      ciblage: 'de beste gebieden en klanten voor {secteur} selecteren',
      acces: 'de toegang tot diensten van {secteur} verbeteren',
      risque: 'de meest risicovolle locaties van {secteur} opsporen',
      reseau: 'het netwerk van {secteur} herorganiseren om kosten en vertraging te verlagen',
      prix_foncier: 'de juiste prijs- en huurniveaus voor {secteur} bepalen',
      renovation: 'renovatie van panden van {secteur} prioriteren',
      conformite: 'regelgevende beperkingen voor {secteur} controleren',
      tournee: 'ritten en interventies voor {secteur} plannen',
      ressource: 'middelen voor {secteur} veiligstellen (grond, personeel, water, energie)',
      concurrence: 'concurrentie in {secteur} in kaart brengen en witte vlekken vinden',
      allocation: 'budget en locaties voor {secteur} verdelen',
      veille: 'recente vergunningen, openingen en tenders voor {secteur} volgen',
      partenaires: 'de juiste partners en leveranciers voor {secteur} vinden',
    },
    templates: [
      'Help me om {besoin} in {zone}.',
      'Hoi, ik wil {besoin} in {zone}, kun je helpen?',
      'We moeten {besoin} voor {zone}. Welke data combineer je en wat levert dat concreet op?',
      'Kun je {besoin} voor de regio {zone}? Bedankt.',
      'Goedemorgen, ik wil {besoin} in {zone}. Geef me iets bruikbaars voor deze week.',
    ],
  },
  de: {
    needs: {
      implantation: 'den besten Standort für eine Niederlassung von {secteur} finden',
      ciblage: 'die besten Gebiete und Kunden für {secteur} auswählen',
      acces: 'den Zugang zu Leistungen von {secteur} verbessern',
      risque: 'die risikoreichsten Standorte von {secteur} ermitteln',
      reseau: 'das Netz von {secteur} neu ordnen, um Kosten und Zeiten zu senken',
      prix_foncier: 'die richtigen Preis- und Mietniveaus für {secteur} festlegen',
      renovation: 'die Sanierung von Objekten in {secteur} priorisieren',
      conformite: 'rechtliche Vorgaben für {secteur} prüfen',
      tournee: 'Touren und Einsätze für {secteur} planen',
      ressource: 'Ressourcen für {secteur} sichern (Fläche, Personal, Wasser, Energie)',
      concurrence: 'den Wettbewerb in {secteur} abbilden und weiße Flecken finden',
      allocation: 'Budget und Standorte für {secteur} verteilen',
      veille: 'aktuelle Genehmigungen, Eröffnungen und Ausschreibungen für {secteur} verfolgen',
      partenaires: 'die richtigen Partner und Lieferanten für {secteur} finden',
    },
    templates: [
      'Hilf mir, {besoin} in {zone}.',
      'Hi, ich muss {besoin} in {zone} — kannst du helfen?',
      'Wir müssen {besoin} für {zone}. Welche Daten kombinierst du und was bekomme ich konkret?',
      'Kannst du {besoin} für {zone}? Danke.',
      'Guten Tag, ich möchte {besoin} in {zone}. Ich brauche etwas Nutzbares für diese Woche.',
    ],
  },
  es: {
    needs: {
      implantation: 'encontrar la mejor ubicación para un punto de venta de {secteur}',
      ciblage: 'seleccionar las zonas y clientes prioritarios de {secteur}',
      acces: 'mejorar el acceso a los servicios de {secteur}',
      risque: 'localizar los sitios de {secteur} más expuestos a riesgos',
      reseau: 'reorganizar la red de {secteur} para reducir costes y plazos',
      prix_foncier: 'fijar los niveles adecuados de precios y alquileres para {secteur}',
      renovation: 'priorizar la renovación de activos de {secteur}',
      conformite: 'revisar las restricciones normativas de {secteur}',
      tournee: 'organizar las rutas e intervenciones de {secteur}',
      ressource: 'asegurar los recursos de {secteur} (suelo, personal, agua, energía)',
      concurrence: 'mapear la competencia de {secteur} y detectar zonas vacías',
      allocation: 'repartir presupuesto y locales de {secteur}',
      veille: 'seguir permisos, aperturas y licitaciones recientes de {secteur}',
      partenaires: 'encontrar los socios y proveedores adecuados para {secteur}',
    },
    templates: [
      'Ayúdame a {besoin} en {zone}.',
      'Hola, necesito {besoin} en {zone}, ¿me ayudas?',
      'Tenemos que {besoin} para {zone}. ¿Qué datos cruzas y qué resultado puedo obtener?',
      '¿Puedes {besoin} en la zona {zone}? Gracias.',
      'Buenos días, quiero {besoin} en {zone}. Dame algo útil para decidir esta semana.',
    ],
  },
  pt: {
    needs: {
      implantation: 'encontrar o melhor local para um ponto de venda de {secteur}',
      ciblage: 'selecionar as zonas e clientes prioritários de {secteur}',
      acces: 'melhorar o acesso aos serviços de {secteur}',
      risque: 'identificar os locais de {secteur} mais expostos a riscos',
      reseau: 'reorganizar a rede de {secteur} para reduzir custos e prazos',
      prix_foncier: 'definir os níveis certos de preços e rendas para {secteur}',
      renovation: 'priorizar a renovação de ativos de {secteur}',
      conformite: 'verificar as restrições regulamentares para {secteur}',
      tournee: 'organizar as rotas e intervenções de {secteur}',
      ressource: 'assegurar os recursos de {secteur} (solo, mão de obra, água, energia)',
      concurrence: 'mapear a concorrência de {secteur} e encontrar zonas brancas',
      allocation: 'distribuir orçamento e unidades de {secteur}',
      veille: 'acompanhar licenças, aberturas e concursos recentes de {secteur}',
      partenaires: 'encontrar os parceiros e fornecedores certos para {secteur}',
    },
    templates: [
      'Ajuda-me a {besoin} em {zone}.',
      'Olá, preciso de {besoin} em {zone}, podes ajudar?',
      'Temos de {besoin} para {zone}. Que dados cruzas e que resultado posso obter?',
      'Podes {besoin} na zona {zone}? Obrigado.',
      'Bom dia, quero {besoin} em {zone}. Dá-me algo prático para decidir esta semana.',
    ],
  },
  no: {
    needs: {
      implantation: 'finne den beste beliggenheten for et utsalgssted for {secteur}',
      ciblage: 'velge de beste områdene og kundene for {secteur}',
      acces: 'forbedre tilgangen til tjenester innen {secteur}',
      risque: 'finne de mest risikoutsatte stedene for {secteur}',
      reseau: 'omorganisere nettverket for {secteur} for å kutte kostnader og tid',
      prix_foncier: 'fastsette riktige pris- og leienivåer for {secteur}',
      renovation: 'prioritere oppgradering av eiendommer for {secteur}',
      conformite: 'kontrollere regulatoriske krav for {secteur}',
      tournee: 'planlegge ruter og oppdrag for {secteur}',
      ressource: 'sikre ressurser for {secteur} (areal, folk, vann, energi)',
      concurrence: 'kartlegge konkurransen i {secteur} og finne hvite flekker',
      allocation: 'fordele budsjett og lokasjoner for {secteur}',
      veille: 'følge nye tillatelser, åpninger og anbud for {secteur}',
      partenaires: 'finne de rette partnerne og leverandørene for {secteur}',
    },
    templates: [
      'Hjelp meg å {besoin} i {zone}.',
      'Hei, jeg trenger å {besoin} i {zone}, kan du hjelpe?',
      'Vi må {besoin} for {zone}. Hvilke data kombinerer du, og hva får jeg konkret?',
      'Kan du {besoin} for {zone}? Takk.',
      'Hei, jeg vil {besoin} i {zone}. Gi meg noe nyttig jeg kan bruke denne uka.',
    ],
  },
  sv: {
    needs: {
      implantation: 'hitta bästa läget för en försäljningsplats för {secteur}',
      ciblage: 'välja de bästa områdena och kunderna för {secteur}',
      acces: 'förbättra tillgången till tjänster inom {secteur}',
      risque: 'hitta de mest riskutsatta platserna för {secteur}',
      reseau: 'omorganisera nätverket för {secteur} för att sänka kostnader och tider',
      prix_foncier: 'sätta rätt pris- och hyresnivåer för {secteur}',
      renovation: 'prioritera renovering av fastigheter för {secteur}',
      conformite: 'kontrollera regelkrav för {secteur}',
      tournee: 'planera rundor och insatser för {secteur}',
      ressource: 'säkra resurser för {secteur} (mark, personal, vatten, energi)',
      concurrence: 'kartlägga konkurrensen i {secteur} och hitta vita fläckar',
      allocation: 'fördela budget och platser för {secteur}',
      veille: 'följa nya tillstånd, öppningar och upphandlingar för {secteur}',
      partenaires: 'hitta rätt partner och leverantörer för {secteur}',
    },
    templates: [
      'Hjälp mig att {besoin} i {zone}.',
      'Hej, jag behöver {besoin} i {zone}, kan du hjälpa?',
      'Vi måste {besoin} för {zone}. Vilka data kombinerar du och vad får jag ut?',
      'Kan du {besoin} för {zone}? Tack.',
      'Hej, jag vill {besoin} i {zone}. Ge mig något användbart för beslut denna vecka.',
    ],
  },
  da: {
    needs: {
      implantation: 'finde det bedste sted til et salgssted for {secteur}',
      ciblage: 'udvælge de bedste områder og kunder for {secteur}',
      acces: 'forbedre adgangen til ydelser inden for {secteur}',
      risque: 'finde de mest risikoudsatte steder for {secteur}',
      reseau: 'omorganisere netværket for {secteur} for at sænke omkostninger og tider',
      prix_foncier: 'fastsætte de rigtige pris- og lejeniveauer for {secteur}',
      renovation: 'prioritere renovering af ejendomme for {secteur}',
      conformite: 'kontrollere lovkrav for {secteur}',
      tournee: 'planlægge ruter og indsatser for {secteur}',
      ressource: 'sikre ressourcer for {secteur} (areal, personale, vand, energi)',
      concurrence: 'kortlægge konkurrencen i {secteur} og finde hvide pletter',
      allocation: 'fordele budget og steder for {secteur}',
      veille: 'følge nye tilladelser, åbninger og udbud for {secteur}',
      partenaires: 'finde de rigtige partnere og leverandører for {secteur}',
    },
    templates: [
      'Hjælp mig med at {besoin} i {zone}.',
      'Hej, jeg har brug for at {besoin} i {zone}, kan du hjælpe?',
      'Vi skal {besoin} for {zone}. Hvilke data kombinerer du, og hvad får jeg ud af det?',
      'Kan du {besoin} for {zone}? Tak.',
      'Godmorgen, jeg vil {besoin} i {zone}. Giv mig noget brugbart til beslutningen i denne uge.',
    ],
  },
  pl: {
    needs: {
      implantation: 'znaleźć najlepszą lokalizację pod punkt sprzedaży {secteur}',
      ciblage: 'wybrać najlepsze obszary i klientów dla {secteur}',
      acces: 'poprawić dostęp do usług {secteur}',
      risque: 'wskazać lokalizacje {secteur} najbardziej narażone na ryzyko',
      reseau: 'zreorganizować sieć {secteur}, aby obniżyć koszty i czasy',
      prix_foncier: 'ustalić właściwe poziomy cen i czynszów dla {secteur}',
      renovation: 'ustawić priorytety remontów obiektów {secteur}',
      conformite: 'sprawdzić wymogi prawne dla {secteur}',
      tournee: 'zaplanować trasy i wizyty dla {secteur}',
      ressource: 'zabezpieczyć zasoby dla {secteur} (teren, kadry, woda, energia)',
      concurrence: 'zmapować konkurencję w {secteur} i znaleźć białe plamy',
      allocation: 'rozdzielić budżet i lokalizacje dla {secteur}',
      veille: 'śledzić nowe pozwolenia, otwarcia i przetargi dla {secteur}',
      partenaires: 'znaleźć właściwych partnerów i dostawców dla {secteur}',
    },
    templates: [
      'Pomóż mi {besoin} w {zone}.',
      'Cześć, potrzebuję {besoin} w {zone}, pomożesz?',
      'Musimy {besoin} dla {zone}. Jakie dane łączysz i co konkretnie dostanę?',
      'Możesz {besoin} dla {zone}? Dzięki.',
      'Dzień dobry, chcę {besoin} w {zone}. Daj mi coś praktycznego na decyzję w tym tygodniu.',
    ],
  },
};

export const INVENTION_LANGUAGES = Object.freeze(Object.keys(PHRASES).sort());

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash01(text) {
  return hashString(text) / 4294967295;
}

function pick(list, seed) {
  return list[Math.floor(hash01(seed) * list.length) % list.length];
}

/** Applique des fautes légères et déterministes (accents, lettres avalées). */
export function applyLightTypos(text, seed) {
  let out = String(text);
  const swaps = [
    ['é', 'e'], ['è', 'e'], ['ê', 'e'], ['à', 'a'], ['ç', 'c'], ['ù', 'u'],
  ];
  const start = hashString(`${seed}|typo`) % Math.max(1, out.length);
  const target = swaps[hashString(`${seed}|typo2`) % swaps.length];
  let idx = out.indexOf(target[0], start);
  if (idx === -1) idx = out.indexOf(target[0]);
  if (idx !== -1) out = out.slice(0, idx) + target[1] + out.slice(idx + 1);
  const words = out.split(' ');
  if (words.length > 4) {
    const w = 2 + (hashString(`${seed}|typo3`) % (words.length - 3));
    if (words[w].length > 4) words[w] = words[w].slice(0, -1);
  }
  return words.join(' ');
}

function sourcesFor(sector, method, scope) {
  const base = scope === 'etranger' ? sector.sourcesMonde : sector.sourcesFr;
  const methodSources = (method.sources || []).filter((name) => scope !== 'etranger' || MONDE_SOURCES.has(name));
  const out = [];
  const add = (name) => {
    if (!SOURCE_BY_NAME.has(name)) throw new Error(`Source inconnue : ${name}`);
    if (SOURCE_BY_NAME.get(name).statut !== 'présente') return;
    if (!out.includes(name) && out.length < 6) out.push(name);
  };
  for (const name of base.slice(0, 4)) add(name);
  for (const name of methodSources) add(name);
  for (const name of base.slice(4)) add(name);
  if (out.length < 3) {
    for (const source of SOURCES) {
      if (source.statut !== 'présente') continue;
      if (scope === 'etranger' && !MONDE_SOURCES.has(source.nom)) continue;
      add(source.nom);
      if (out.length >= 3) break;
    }
  }
  return out;
}

function difficultyFor(sources, territory, method) {
  let load = sources.length;
  if (territory.scope !== 'metropole') load += 1;
  if (Object.keys(method.seuils || {}).length >= 3) load += 1;
  if (load <= 6) return 'facile';
  if (load <= 7) return 'moyenne';
  return 'exigeante';
}

function constraintsFor(seed) {
  const count = 1 + (hashString(`${seed}|nb-constraints`) % 2);
  const out = [];
  for (let i = 0; out.length < count && i < BUSINESS_CONSTRAINTS.length; i += 1) {
    const c = pick(BUSINESS_CONSTRAINTS, `${seed}|constraint|${i}`);
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

function renderDemand({ language, archetypeId, styleIndex, sector, territory, seed }) {
  const pack = PHRASES[language];
  if (!pack) throw new Error(`Langue sans gabarit : ${language}`);
  const need = pack.needs[archetypeId];
  if (!need) throw new Error(`Besoin manquant : ${language}/${archetypeId}`);
  const template = pack.templates[styleIndex % pack.templates.length];
  const sectorLabel = language === 'fr' ? sector.secteur.toLowerCase() : sector.secteur;
  const besoin = need.replaceAll('{secteur}', sectorLabel);
  const besoinCap = besoin.charAt(0).toUpperCase() + besoin.slice(1);
  let text = template
    .replaceAll('{Besoin}', besoinCap)
    .replaceAll('{besoin}', besoin)
    .replaceAll('{zone}', territory.label);
  const hasTypos = hash01(`${seed}|typos`) < TYPO_RATE;
  if (hasTypos) text = applyLightTypos(text, seed);
  return { text, hasTypos };
}

const SECTORS = FAMILIES.flatMap((family) => family.sectors.map((sector) => ({ family, sector })));

/** Construit la liste ordonnée des secteurs et le pool réaliste archétype/méthode. */
function sectorArchetypes(family) {
  return family.archetypes.map((id) => {
    const archetype = ARCHETYPES[id];
    if (!archetype) throw new Error(`Archétype inconnu : ${id}`);
    return { id, archetype };
  });
}

/** Clé de déduplication stricte d'un nouveau cas (secteur + type de calcul + zone). */
export function inventionKey(item) {
  const sector = item?.secteur ?? '';
  const method = item?.type_calcul ?? '';
  const zone = item?.zone_code ?? '';
  return [sector, method, zone].map(normalizeText).join('|');
}

/** Clé d'un cas existant `ATL-*` (secteur + type de simulation + code territoire). */
export function catalogueDedupKey(item) {
  const sector = item?.secteur ?? '';
  const method = item?.simulation?.type ?? item?.type_calcul ?? '';
  const zone = item?.territoire_code ?? item?.zone_code ?? '';
  return [sector, method, zone].map(normalizeText).join('|');
}

/** Index des langues par pays à partir du référentiel TERRITOIRES. */
export function languagesForCountry(country) {
  const langs = LANGUAGES_BY_COUNTRY[country];
  if (!langs || !langs.length) throw new Error(`Pays sans langue déclarée : ${country}`);
  return langs;
}

/**
 * Produit `count` nouveaux cas déterministes.
 * `existingKeys` contient les clés des 10 000 cas existants et des lots déjà
 * stockés : aucun cas produit ne peut réutiliser une de ces clés.
 */
export function buildInventionCases({
  seed = INVENTION_DEFAULT_SEED,
  pass = 1,
  count = INVENTION_DEFAULT_COUNT,
  existingKeys = new Set(),
  startOrdinal = 1,
} = {}) {
  if (!Number.isInteger(pass) || pass < 1) throw new Error(`Passe invalide : ${pass}`);
  if (!Number.isInteger(count) || count < 1) throw new Error(`Nombre invalide : ${count}`);
  const used = new Set(existingKeys);
  const usedDemands = new Set();
  const cases = [];
  const familyCache = new Map();
  const maxAttempts = Math.max(count * 400, 500000);
  let attempts = 0;
  let rejectedDuplicates = 0;

  while (cases.length < count) {
    if (attempts >= maxAttempts) throw new Error(`Génération incomplète : ${cases.length}/${count} cas après ${attempts} essais`);
    const attempt = attempts;
    attempts += 1;
    const base = `${seed}|p${pass}|a${attempt}`;
    const { family, sector } = SECTORS[hashString(`${base}|sector`) % SECTORS.length];
    const territory = TERRITOIRES[hashString(`${base}|territory`) % TERRITOIRES.length];
    let archetypes = familyCache.get(family.id);
    if (!archetypes) {
      archetypes = sectorArchetypes(family);
      familyCache.set(family.id, archetypes);
    }
    const { id: archetypeId, archetype } = archetypes[hashString(`${base}|archetype`) % archetypes.length];
    const methodId = pick(archetype.methodes, `${base}|method`);
    const method = METHODS[methodId];
    if (!method) throw new Error(`Méthode inconnue : ${methodId}`);
    const dedupKey = [sector.secteur, methodId, territory.code].map(normalizeText).join('|');
    if (used.has(dedupKey)) {
      rejectedDuplicates += 1;
      continue;
    }
    const languages = languagesForCountry(territory.pays);
    const language = pick(languages, `${base}|lang`);
    const styleIndex = hashString(`${base}|style`) % STYLE_BY_TEMPLATE.length;
    const rendu = pick(method.rendus, `${base}|rendu`);
    const { text: demande, hasTypos } = renderDemand({
      language,
      archetypeId,
      styleIndex,
      sector,
      territory,
      seed: `${base}|demand`,
    });
    const normalizedDemand = normalizeText(demande);
    if (usedDemands.has(normalizedDemand)) {
      rejectedDuplicates += 1;
      continue;
    }
    const sources = sourcesFor(sector, method, territory.scope);
    const ordinal = startOrdinal + cases.length;
    const item = {
      id: `${INVENTION_ID_PREFIX}${String(ordinal).padStart(6, '0')}`,
      passe: pass,
      langue: language,
      style: STYLE_BY_TEMPLATE[styleIndex],
      fautes: hasTypos,
      demande,
      famille: family.famille,
      secteur: sector.secteur,
      pays: territory.pays,
      zone: territory.label,
      zone_code: territory.code,
      niveau: territory.niveau,
      scope: territory.scope,
      type_demande: archetypeId,
      type_calcul: methodId,
      sortie_attendue: method.titre,
      rendu,
      sources,
      difficulte: difficultyFor(sources, territory, method),
      contraintes: constraintsFor(`${base}|constraints`),
    };
    used.add(dedupKey);
    usedDemands.add(normalizedDemand);
    cases.push(item);
  }
  return { cases, stats: { seed, pass, count: cases.length, attempts, rejectedDuplicates } };
}

/** Vérifie qu'un cas neuf respecte le contrat (sans réponse ni résultat). */
export function validateInventionCase(item) {
  const errors = [];
  if (!item || typeof item !== 'object') return ['cas non objet'];
  if (!/^ATLX-\d{6}$/.test(item.id || '')) errors.push(`id hors format ATLX-000001 : ${item.id}`);
  for (const field of ['langue', 'demande', 'famille', 'secteur', 'pays', 'zone', 'zone_code', 'type_demande', 'type_calcul', 'sortie_attendue', 'rendu', 'difficulte']) {
    if (typeof item[field] !== 'string' || !item[field].trim()) errors.push(`champ texte manquant : ${field}`);
  }
  if (!INVENTION_LANGUAGES.includes(item.langue)) errors.push(`langue inconnue : ${item.langue}`);
  if (!TERRITOIRES.some((t) => t.code === item.zone_code && t.label === item.zone && t.pays === item.pays)) {
    errors.push(`zone hors référentiel : ${item.zone_code}`);
  }
  const sectorEntry = SECTORS.find((entry) => entry.sector.secteur === item.secteur);
  if (!sectorEntry) errors.push(`secteur inconnu : ${item.secteur}`);
  else if (sectorEntry.family.famille !== item.famille) errors.push(`famille incohérente : ${item.secteur}`);
  if (!METHODS[item.type_calcul]) errors.push(`type de calcul inconnu : ${item.type_calcul}`);
  else if (!METHODS[item.type_calcul].rendus.includes(item.rendu)) errors.push(`rendu non autorisé : ${item.rendu}`);
  if (!ARCHETYPES[item.type_demande]) errors.push(`type de demande inconnu : ${item.type_demande}`);
  if (!DIFFICULTIES.includes(item.difficulte)) errors.push(`difficulté inconnue : ${item.difficulte}`);
  if (!Array.isArray(item.sources) || item.sources.length < 3) errors.push('moins de 3 sources');
  else for (const name of item.sources) if (!SOURCE_BY_NAME.has(name)) errors.push(`source inconnue : ${name}`);
  if (!Array.isArray(item.contraintes) || !item.contraintes.length) errors.push('contraintes absentes');
  else for (const c of item.contraintes) if (!BUSINESS_CONSTRAINTS.includes(c)) errors.push(`contrainte inconnue : ${c}`);
  for (const key of Object.keys(item)) {
    if (FORBIDDEN_ANSWER_FIELDS.includes(normalizeText(key))) errors.push(`champ de réponse interdit : ${key}`);
  }
  return errors;
}
