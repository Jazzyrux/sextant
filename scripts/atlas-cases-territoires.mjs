/* Territoires réels du catalogue : France métropolitaine par département,
 * commune et EPCI, DOM, puis pays déjà couverts par ATLAS.
 * `dans` est la forme prête à l'emploi dans une phrase (« dans le département
 * du Finistère (29) », « à Bordeaux (33063) », « en Italie (Lombardie) »).
 */

const DEPARTEMENTS = [
  ['01', 'Ain', "de l'Ain"], ['02', 'Aisne', "de l'Aisne"], ['03', 'Allier', "de l'Allier"],
  ['04', 'Alpes-de-Haute-Provence', 'des Alpes-de-Haute-Provence'], ['05', 'Hautes-Alpes', 'des Hautes-Alpes'],
  ['06', 'Alpes-Maritimes', 'des Alpes-Maritimes'], ['07', 'Ardèche', "de l'Ardèche"],
  ['08', 'Ardennes', 'des Ardennes'], ['09', 'Ariège', "de l'Ariège"], ['10', 'Aube', "de l'Aube"],
  ['11', 'Aude', "de l'Aude"], ['12', 'Aveyron', "de l'Aveyron"], ['13', 'Bouches-du-Rhône', 'des Bouches-du-Rhône'],
  ['14', 'Calvados', 'du Calvados'], ['15', 'Cantal', 'du Cantal'], ['16', 'Charente', 'de la Charente'],
  ['17', 'Charente-Maritime', 'de la Charente-Maritime'], ['18', 'Cher', 'du Cher'], ['19', 'Corrèze', 'de la Corrèze'],
  ['21', "Côte-d'Or", "de la Côte-d'Or"], ['22', "Côtes-d'Armor", "des Côtes-d'Armor"], ['23', 'Creuse', 'de la Creuse'],
  ['24', 'Dordogne', 'de la Dordogne'], ['25', 'Doubs', 'du Doubs'], ['26', 'Drôme', 'de la Drôme'],
  ['27', 'Eure', "de l'Eure"], ['28', 'Eure-et-Loir', "d'Eure-et-Loir"], ['29', 'Finistère', 'du Finistère'],
  ['30', 'Gard', 'du Gard'], ['31', 'Haute-Garonne', 'de la Haute-Garonne'], ['32', 'Gers', 'du Gers'],
  ['33', 'Gironde', 'de la Gironde'], ['34', 'Hérault', "de l'Hérault"], ['35', 'Ille-et-Vilaine', "d'Ille-et-Vilaine"],
  ['36', 'Indre', "de l'Indre"], ['37', 'Indre-et-Loire', "d'Indre-et-Loire"], ['38', 'Isère', "de l'Isère"],
  ['39', 'Jura', 'du Jura'], ['40', 'Landes', 'des Landes'], ['41', 'Loir-et-Cher', 'du Loir-et-Cher'],
  ['42', 'Loire', 'de la Loire'], ['43', 'Haute-Loire', 'de la Haute-Loire'], ['44', 'Loire-Atlantique', 'de la Loire-Atlantique'],
  ['45', 'Loiret', 'du Loiret'], ['46', 'Lot', 'du Lot'], ['47', 'Lot-et-Garonne', 'du Lot-et-Garonne'],
  ['48', 'Lozère', 'de la Lozère'], ['49', 'Maine-et-Loire', 'du Maine-et-Loire'], ['50', 'Manche', 'de la Manche'],
  ['51', 'Marne', 'de la Marne'], ['52', 'Haute-Marne', 'de la Haute-Marne'], ['53', 'Mayenne', 'de la Mayenne'],
  ['54', 'Meurthe-et-Moselle', 'de Meurthe-et-Moselle'], ['55', 'Meuse', 'de la Meuse'], ['56', 'Morbihan', 'du Morbihan'],
  ['57', 'Moselle', 'de la Moselle'], ['58', 'Nièvre', 'de la Nièvre'], ['59', 'Nord', 'du Nord'],
  ['60', 'Oise', "de l'Oise"], ['61', 'Orne', "de l'Orne"], ['62', 'Pas-de-Calais', 'du Pas-de-Calais'],
  ['63', 'Puy-de-Dôme', 'du Puy-de-Dôme'], ['64', 'Pyrénées-Atlantiques', 'des Pyrénées-Atlantiques'],
  ['65', 'Hautes-Pyrénées', 'des Hautes-Pyrénées'], ['66', 'Pyrénées-Orientales', 'des Pyrénées-Orientales'],
  ['67', 'Bas-Rhin', 'du Bas-Rhin'], ['68', 'Haut-Rhin', 'du Haut-Rhin'], ['69', 'Rhône', 'du Rhône'],
  ['70', 'Haute-Saône', 'de la Haute-Saône'], ['71', 'Saône-et-Loire', 'de Saône-et-Loire'], ['72', 'Sarthe', 'de la Sarthe'],
  ['73', 'Savoie', 'de la Savoie'], ['74', 'Haute-Savoie', 'de la Haute-Savoie'], ['75', 'Paris', 'de Paris'],
  ['76', 'Seine-Maritime', 'de la Seine-Maritime'], ['77', 'Seine-et-Marne', 'de Seine-et-Marne'], ['78', 'Yvelines', 'des Yvelines'],
  ['79', 'Deux-Sèvres', 'des Deux-Sèvres'], ['80', 'Somme', 'de la Somme'], ['81', 'Tarn', 'du Tarn'],
  ['82', 'Tarn-et-Garonne', 'de Tarn-et-Garonne'], ['83', 'Var', 'du Var'], ['84', 'Vaucluse', 'du Vaucluse'],
  ['85', 'Vendée', 'de la Vendée'], ['86', 'Vienne', 'de la Vienne'], ['87', 'Haute-Vienne', 'de la Haute-Vienne'],
  ['88', 'Vosges', 'des Vosges'], ['89', 'Yonne', "de l'Yonne"], ['90', 'Territoire de Belfort', 'du Territoire de Belfort'],
  ['91', 'Essonne', "de l'Essonne"], ['92', 'Hauts-de-Seine', 'des Hauts-de-Seine'],
  ['93', 'Seine-Saint-Denis', 'de la Seine-Saint-Denis'], ['94', 'Val-de-Marne', 'du Val-de-Marne'], ['95', "Val-d'Oise", "du Val-d'Oise"],
  ['2A', 'Corse-du-Sud', 'de la Corse-du-Sud'], ['2B', 'Haute-Corse', 'de la Haute-Corse'],
];

export const DEPARTEMENTS_METROPOLE = DEPARTEMENTS.map(([code, nom, de]) => ({
  label: code === '75' ? 'Ville de Paris (75)' : `Département ${de} (${code})`,
  dans: code === '75' ? 'à Paris (75)' : `dans le département ${de} (${code})`,
  code: `FR-DEP-${code}`,
  niveau: 'departement',
  scope: 'metropole',
  pays: 'France',
  maille: 'commune',
  echelle: 'communale',
  unite: 'communes',
}));

const COMMUNES = [
  ['75056', 'Paris', '75'], ['69123', 'Lyon', '69'], ['13055', 'Marseille', '13'], ['31555', 'Toulouse', '31'],
  ['33063', 'Bordeaux', '33'], ['59350', 'Lille', '59'], ['44109', 'Nantes', '44'], ['67482', 'Strasbourg', '67'],
  ['35238', 'Rennes', '35'], ['34172', 'Montpellier', '34'], ['06088', 'Nice', '06'], ['30189', 'Nîmes', '30'],
  ['49007', 'Angers', '49'], ['63113', 'Clermont-Ferrand', '63'], ['37261', 'Tours', '37'], ['21231', 'Dijon', '21'],
  ['29019', 'Brest', '29'], ['87085', 'Limoges', '87'], ['74010', 'Annecy', '74'], ['13001', 'Aix-en-Provence', '13'],
  ['17300', 'La Rochelle', '17'], ['66136', 'Perpignan', '66'], ['57463', 'Metz', '57'], ['14118', 'Caen', '14'],
];

export const COMMUNES_METROPOLE = COMMUNES.map(([insee, nom, dept]) => ({
  label: `Commune de ${nom} (${insee})`,
  dans: `à ${nom} (${insee})`,
  code: `FR-COM-${insee}`,
  niveau: 'commune',
  scope: 'metropole',
  pays: 'France',
  maille: 'quartier IRIS',
  echelle: 'IRIS',
  unite: 'quartiers IRIS',
}));

const EPCIS = [
  'Bordeaux Métropole', 'Nantes Métropole', 'Rennes Métropole', 'Toulouse Métropole',
  'Eurométropole de Strasbourg', 'Métropole du Grand Paris', 'Aix-Marseille-Provence',
  'Métropole Européenne de Lille', 'Clermont Auvergne Métropole', 'Dijon Métropole',
  'Angers Loire Métropole', 'Tours Métropole Val de Loire', 'Montpellier Méditerranée Métropole',
  'Brest Métropole', 'Nice Côte d’Azur', 'Orléans Métropole',
];

const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');

export const EPCIS_METROPOLE = EPCIS.map((nom) => ({
  label: nom,
  dans: `dans ${nom}`,
  code: `FR-EPCI-${slug(nom)}`,
  niveau: 'epci',
  scope: 'metropole',
  pays: 'France',
  maille: 'commune',
  echelle: 'intercommunale',
  unite: 'communes',
}));

export const DOM_TERRITOIRES = [
  { label: 'Département de la Guadeloupe (971)', dans: 'en Guadeloupe (971)', code: 'FR-DOM-971', niveau: 'departement', scope: 'dom', pays: 'France', maille: 'commune', echelle: 'communale', unite: 'communes' },
  { label: 'Département de la Martinique (972)', dans: 'en Martinique (972)', code: 'FR-DOM-972', niveau: 'departement', scope: 'dom', pays: 'France', maille: 'commune', echelle: 'communale', unite: 'communes' },
  { label: 'Département de la Guyane (973)', dans: 'en Guyane (973)', code: 'FR-DOM-973', niveau: 'departement', scope: 'dom', pays: 'France', maille: 'commune', echelle: 'communale', unite: 'communes' },
  { label: 'Département de La Réunion (974)', dans: 'à La Réunion (974)', code: 'FR-DOM-974', niveau: 'departement', scope: 'dom', pays: 'France', maille: 'commune', echelle: 'communale', unite: 'communes' },
  { label: 'Département de Mayotte (976)', dans: 'à Mayotte (976)', code: 'FR-DOM-976', niveau: 'departement', scope: 'dom', pays: 'France', maille: 'commune', echelle: 'communale', unite: 'communes' },
  { label: 'Commune des Abymes (97101)', dans: 'aux Abymes (97101)', code: 'FR-COM-97101', niveau: 'commune', scope: 'dom', pays: 'France', maille: 'quartier', echelle: 'locale', unite: 'quartiers' },
  { label: 'Commune de Fort-de-France (97209)', dans: 'à Fort-de-France (97209)', code: 'FR-COM-97209', niveau: 'commune', scope: 'dom', pays: 'France', maille: 'quartier', echelle: 'locale', unite: 'quartiers' },
  { label: 'Commune de Cayenne (97302)', dans: 'à Cayenne (97302)', code: 'FR-COM-97302', niveau: 'commune', scope: 'dom', pays: 'France', maille: 'quartier', echelle: 'locale', unite: 'quartiers' },
  { label: 'Commune de Saint-Denis (97411)', dans: 'à Saint-Denis de La Réunion (97411)', code: 'FR-COM-97411', niveau: 'commune', scope: 'dom', pays: 'France', maille: 'quartier', echelle: 'locale', unite: 'quartiers' },
  { label: 'Commune de Mamoudzou (97611)', dans: 'à Mamoudzou (97611)', code: 'FR-COM-97611', niveau: 'commune', scope: 'dom', pays: 'France', maille: 'quartier', echelle: 'locale', unite: 'quartiers' },
];

/* Pays déjà couverts par les couches, registres ou flux ATLAS (Italie, pays
 * voisins, Amériques, Australie, Brésil, Argentine, etc.). */
const ETRANGER = [
  ['Italie', 'Lombardie', 'en Italie (Lombardie)'], ['Italie', 'Latium', 'en Italie (Latium)'], ['Italie', 'Piémont', 'en Italie (Piémont)'], ['Italie', 'Campanie', 'en Italie (Campanie)'],
  ['Belgique', 'Bruxelles-Capitale', 'en Belgique (Bruxelles-Capitale)'], ['Belgique', 'Flandre', 'en Belgique (Flandre)'], ['Belgique', 'Wallonie', 'en Belgique (Wallonie)'],
  ['Luxembourg', 'Grand-Duché', 'au Luxembourg'],
  ['Suisse', 'Canton de Zurich', 'en Suisse (canton de Zurich)'], ['Suisse', 'Canton de Genève', 'en Suisse (canton de Genève)'], ['Suisse', 'Canton de Vaud', 'en Suisse (canton de Vaud)'], ['Suisse', 'Bâle-Ville', 'en Suisse (Bâle-Ville)'],
  ['Espagne', 'Communauté de Madrid', 'en Espagne (Madrid)'], ['Espagne', 'Catalogne', 'en Espagne (Catalogne)'], ['Espagne', 'Andalousie', 'en Espagne (Andalousie)'], ['Espagne', 'Communauté valencienne', 'en Espagne (Valence)'],
  ['Allemagne', 'Berlin', 'en Allemagne (Berlin)'], ['Allemagne', 'Bavière', 'en Allemagne (Bavière)'], ['Allemagne', 'Rhénanie-du-Nord-Westphalie', 'en Allemagne (Rhénanie-du-Nord-Westphalie)'], ['Allemagne', 'Bade-Wurtemberg', 'en Allemagne (Bade-Wurtemberg)'],
  ['Portugal', 'Lisbonne', 'au Portugal (Lisbonne)'], ['Portugal', 'Porto', 'au Portugal (Porto)'], ['Portugal', 'Algarve', 'au Portugal (Algarve)'],
  ['Pays-Bas', 'Amsterdam', 'aux Pays-Bas (Amsterdam)'], ['Pays-Bas', 'Rotterdam', 'aux Pays-Bas (Rotterdam)'], ['Pays-Bas', 'Randstad', 'aux Pays-Bas (Randstad)'],
  ['Royaume-Uni', 'Grand Londres', 'au Royaume-Uni (Grand Londres)'], ['Royaume-Uni', 'Grand Manchester', 'au Royaume-Uni (Grand Manchester)'], ['Royaume-Uni', 'Écosse', 'au Royaume-Uni (Écosse)'],
  ['Irlande', 'Dublin', 'en Irlande (Dublin)'], ['Irlande', 'Cork', 'en Irlande (Cork)'], ['Irlande', 'Dún Laoghaire-Rathdown', 'en Irlande (Dún Laoghaire-Rathdown)'],
  ['Norvège', 'Rogaland', 'en Norvège (Rogaland)'], ['Norvège', 'Stavanger', 'en Norvège (Stavanger)'], ['Norvège', 'Oslo', 'en Norvège (Oslo)'],
  ['Suède', 'Stockholm', 'en Suède (Stockholm)'], ['Suède', 'Göteborg', 'en Suède (Göteborg)'],
  ['Danemark', 'Copenhague', 'au Danemark (Copenhague)'], ['Danemark', 'Aarhus', 'au Danemark (Aarhus)'],
  ['Pologne', 'Varsovie', 'en Pologne (Varsovie)'], ['Pologne', 'Cracovie', 'en Pologne (Cracovie)'], ['Pologne', 'Silésie', 'en Pologne (Silésie)'],
  ['Autriche', 'Vienne', 'en Autriche (Vienne)'], ['Autriche', 'Tyrol', 'en Autriche (Tyrol)'],
  ['Canada', 'Québec', 'au Canada (Québec)'], ['Canada', 'Ontario', 'au Canada (Ontario)'], ['Canada', 'Colombie-Britannique', 'au Canada (Colombie-Britannique)'],
  ['États-Unis', 'Boston', 'aux États-Unis (Boston)'], ['États-Unis', 'Santa Monica', 'aux États-Unis (Santa Monica)'], ['États-Unis', 'Californie', 'aux États-Unis (Californie)'], ['États-Unis', 'Texas', 'aux États-Unis (Texas)'],
  ['Australie', 'Victoria', 'en Australie (Victoria)'], ['Australie', 'Kingston', 'en Australie (Kingston)'], ['Australie', 'Wimmera', 'en Australie (Wimmera)'], ['Australie', 'Nouvelle-Galles du Sud', 'en Australie (Nouvelle-Galles du Sud)'],
  ['Brésil', 'Belo Horizonte', 'au Brésil (Belo Horizonte)'], ['Brésil', 'São Paulo', 'au Brésil (São Paulo)'],
  ['Argentine', 'Buenos Aires', 'en Argentine (Buenos Aires)'], ['Argentine', 'Provinces argentines', 'en Argentine (provinces)'],
];

export const TERRITOIRES_ETRANGER = ETRANGER.map(([pays, zone, dans]) => ({
  label: `${pays} — ${zone}`,
  dans,
  code: `INT-${slug(pays)}-${slug(zone)}`,
  niveau: 'region',
  scope: 'etranger',
  pays,
  maille: 'zone locale',
  echelle: 'locale',
  unite: 'zones locales',
}));

export const TERRITOIRES = [
  ...DEPARTEMENTS_METROPOLE,
  ...COMMUNES_METROPOLE,
  ...EPCIS_METROPOLE,
  ...DOM_TERRITOIRES,
  ...TERRITOIRES_ETRANGER,
];
