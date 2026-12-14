/* ATLAS V2: deterministic synthetic fixtures. No API connection or live data.
 * Coordinates are rounded map anchors. Organisations, capacities, scores,
 * relations, events and dates are invented for the prototype.
 * Sources T001–T008 describe documentation reviewed in this session; they are
 * candidate integrations, never the provenance of the synthetic records.
 */
(function () {
  'use strict';
  var places = [
    ['dunes','Port des Dunes',43.3,5.4,'Démonstrateur','Europe','logistics','Port fictif'],
    ['rotterdam','Rotterdam',51.92,4.48,'Pays-Bas','Europe','logistics','Corridor portuaire'],
    ['lisbon','Lisbonne',38.72,-9.14,'Portugal','Europe','energy','Métropole'],
    ['dakar','Dakar',14.69,-17.45,'Sénégal','Afrique','climate','Territoire côtier'],
    ['singapore','Singapour',1.35,103.82,'Singapour','Asie','companies','Hub régional'],
    ['melbourne','Melbourne',-37.81,144.96,'Australie','Océanie','climate','Métropole'],
    ['london','Londres',51.51,-0.13,'Royaume-Uni','Europe','companies','Métropole'],
    ['paris','Paris',48.86,2.35,'France','Europe','companies','Métropole'],
    ['berlin','Berlin',52.52,13.4,'Allemagne','Europe','energy','Métropole'],
    ['stockholm','Stockholm',59.33,18.07,'Suède','Europe','energy','Hub régional'],
    ['istanbul','Istanbul',41.01,28.98,'Turquie','Europe','logistics','Corridor portuaire'],
    ['casablanca','Casablanca',33.57,-7.59,'Maroc','Afrique','logistics','Corridor portuaire'],
    ['accra','Accra',5.6,-0.19,'Ghana','Afrique','companies','Hub régional'],
    ['lagos','Lagos',6.52,3.38,'Nigeria','Afrique','logistics','Métropole'],
    ['nairobi','Nairobi',-1.29,36.82,'Kenya','Afrique','energy','Hub régional'],
    ['capetown','Le Cap',-33.92,18.42,'Afrique du Sud','Afrique','climate','Territoire côtier'],
    ['dubai','Dubaï',25.2,55.27,'Émirats arabes unis','Asie','logistics','Hub régional'],
    ['mumbai','Mumbai',19.08,72.88,'Inde','Asie','companies','Métropole'],
    ['delhi','Delhi',28.61,77.21,'Inde','Asie','climate','Métropole'],
    ['bangkok','Bangkok',13.76,100.5,'Thaïlande','Asie','climate','Métropole'],
    ['jakarta','Jakarta',-6.21,106.85,'Indonésie','Asie','climate','Territoire côtier'],
    ['tokyo','Tokyo',35.68,139.69,'Japon','Asie','energy','Métropole'],
    ['seoul','Séoul',37.57,126.98,'Corée du Sud','Asie','companies','Métropole'],
    ['sydney','Sydney',-33.87,151.21,'Australie','Océanie','logistics','Corridor portuaire'],
    ['auckland','Auckland',-36.85,174.76,'Nouvelle-Zélande','Océanie','climate','Territoire côtier'],
    ['sanfrancisco','San Francisco',37.77,-122.42,'États-Unis','Amérique du Nord','companies','Métropole'],
    ['newyork','New York',40.71,-74.01,'États-Unis','Amérique du Nord','companies','Métropole'],
    ['mexicocity','Mexico',19.43,-99.13,'Mexique','Amérique du Nord','climate','Métropole'],
    ['saopaulo','São Paulo',-23.55,-46.63,'Brésil','Amérique du Sud','companies','Métropole'],
    ['buenosaires','Buenos Aires',-34.6,-58.38,'Argentine','Amérique du Sud','logistics','Corridor portuaire'],
    ['bogota','Bogotá',4.71,-74.07,'Colombie','Amérique du Sud','energy','Hub régional'],
    ['vancouver','Vancouver',49.28,-123.12,'Canada','Amérique du Nord','energy','Corridor portuaire']
  ].map(function (p,i) { return { id:p[0],name:p[1],lat:p[2],lon:p[3],country:p[4],region:p[5],layer:p[6],type:p[7],strength:Math.round((0.54+(i*7%39)/100)*100)/100,synthetic:true }; });

  var categories = [
    ['energy','Énergie','bolt','#d9ff85'],['logistics','Flux & logistique','route','#74d8ce'],['companies','Entreprises & marchés','building','#b8e8c4'],['climate','Climat & météo','sun','#f0ca87'],
    ['water','Eau & littoraux','water','#77bfee'],['land','Sols & territoires','map','#c9ba91'],['nature','Biodiversité & vivant','leaf','#8ad5a0'],['infrastructure','Infrastructures','network','#c7b5f2'],
    ['population','Population & usages','users','#e7b2bd'],['economy','Économie & échanges','chart','#e5d18c'],['risk','Risques & continuité','shield','#e6a39a'],['knowledge','Preuves & couverture','database','#a4c8e9']
  ].map(function (c) { return {id:c[0],name:c[1],icon:c[2],color:c[3]}; });

  var layerRows = {
    energy:[
      ['flexibility','Flexibilité des usages','energy','heat','indice','Décalage possible d’un usage dans un créneau fictif.'],
      ['storage','Réserves de stockage','energy','hex','kWh simulés','Répartition d’une réserve et de sa marge de mobilisation.'],
      ['production','Sites de production','energy','points','unités fictives','Implantations proposées pour tester une lecture de capacité.'],
      ['exchange','Échanges énergétiques','energy','arcs','flux relatif','Relations de complémentarité entre deux points du jeu.'],
      ['access','Accès à une ressource','energy','rings','minutes simulées','Zone de desserte illustrative d’un point de ressource.'],
      ['pressure','Tension sur la demande','energy','heat','indice','Écart construit entre demande attendue et capacité proposée.']
    ],
    logistics:[
      ['corridors','Corridors de service','logistics','arcs','liaisons fictives','Itinéraires proposés reliant besoins et capacités.'],
      ['relays','Relais et entrepôts','logistics','points','sites fictifs','Points intermédiaires où une activité pourrait être reprise.'],
      ['delays','Délais additionnels','logistics','heat','jours simulés','Retards introduits par les hypothèses d’un choc.'],
      ['lastmile','Desserte de proximité','logistics','rings','minutes simulées','Périmètres de desserte autour des relais de démonstration.'],
      ['spare','Capacité logistique libre','logistics','hex','lots par semaine','Marge d’une capacité fictive avant nouvelle affectation.'],
      ['dependency','Dépendances de transit','logistics','arcs','poids relatif','Relais communs dont plusieurs trajectoires dépendent.']
    ],
    companies:[
      ['capacity','Capacités disponibles','companies','points','missions par semaine','Offres fictives à qualifier avant tout engagement.'],
      ['needs','Besoins non couverts','companies','heat','indice','Concentration synthétique des demandes encore ouvertes.'],
      ['suppliers','Relations fournisseurs','companies','arcs','relations fictives','Liens d’approvisionnement présents dans le graphe local.'],
      ['specialisms','Spécialisations','companies','hex','familles de services','Répartition de compétences des entités du jeu.'],
      ['coverage','Zones de service','companies','rings','périmètre simulé','Aire de travail hypothétique d’un opérateur.'],
      ['complement','Complémentarités','companies','arcs','adéquation relative','Rapprochements proposés entre deux activités.']
    ],
    climate:[
      ['exposure','Exposition à un épisode','climate','heat','indice fictif','Perturbation locale inventée pour tester un scénario.'],
      ['heat','Stress de chaleur','climate','hex','indice fictif','Plages d’activité réduites dans un épisode synthétique.'],
      ['rain','Précipitations de scénario','climate','heat','mm simulés','Champ de pluie construit, sans mesure ni prévision réelle.'],
      ['wind','Vent et contraintes','climate','arcs','direction illustrative','Orientation d’un épisode et liens potentiellement exposés.'],
      ['windows','Fenêtres opérationnelles','climate','rings','heures simulées','Créneaux compatibles avec les contraintes choisies.'],
      ['sensors','Points de comparaison','climate','points','stations fictives','Emplacements de contrôle dans le protocole de démonstration.']
    ],
    water:[
      ['balance','Bilan de ressource','climate','hex','indice','Balance fictive entre réserve et usages proposés.'],
      ['reservoirs','Réserves et retenues','energy','points','réserves fictives','Points de stockage d’eau dans un scénario local.'],
      ['catchments','Bassins de desserte','climate','rings','périmètres fictifs','Aires associées à une ressource du démonstrateur.'],
      ['flows','Continuités hydriques','logistics','arcs','liens relatifs','Relations amont-aval illustratives entre points.'],
      ['quality','Qualité à confirmer','climate','heat','indice de dossier','Couverture documentaire d’une hypothèse de qualité.'],
      ['coast','Pression littorale','climate','heat','indice','Interaction synthétique entre usages et exposition côtière.']
    ],
    land:[
      ['uses','Occupation proposée','companies','hex','classes fictives','Assemblage de classes d’usage pour explorer un territoire.'],
      ['permeability','Perméabilité des sols','climate','heat','indice fictif','Réponse du sol supposée dans un scénario de ruissellement.'],
      ['sites','Sites à requalifier','companies','points','sites fictifs','Emplacements imaginés pour une activité nouvelle.'],
      ['access','Accès au foncier','companies','rings','distance relative','Périmètres d’accès sans présumer un droit d’usage.'],
      ['fragmentation','Fragmentation des usages','climate','hex','indice','Discontinuités introduites entre classes de territoire.'],
      ['recovery','Potentiel de récupération','climate','heat','temps relatif','Temps hypothétique avant récupération d’une fonction.']
    ],
    nature:[
      ['habitats','Habitats de démonstration','climate','hex','classes fictives','Motifs synthétiques ne localisant aucune espèce réelle.'],
      ['corridors','Continuités écologiques','climate','arcs','liaisons fictives','Liens d’habitat proposés dans une expérience de carte.'],
      ['refuges','Zones refuges','climate','rings','périmètres fictifs','Espaces théoriques de maintien d’une fonction écologique.'],
      ['phenology','Saisonnalité du vivant','climate','heat','phase relative','Variation temporelle fictive d’une activité biologique.'],
      ['services','Services écosystémiques','companies','points','fonctions proposées','Dossiers de fonctions naturelles à vérifier.'],
      ['pressure','Pressions cumulées','climate','heat','indice','Superposition illustrative de contraintes écologiques.']
    ],
    infrastructure:[
      ['nodes','Nœuds de service','logistics','points','équipements fictifs','Équipements imaginés et fonctions qu’ils assureraient.'],
      ['network','Réseaux techniques','logistics','arcs','connexions fictives','Connexions nécessaires à un service du modèle.'],
      ['maintenance','Besoin de maintenance','companies','heat','indice de charge','Distribution fictive des interventions à prévoir.'],
      ['redundancy','Redondance disponible','logistics','hex','alternatives fictives','Capacité de reprise après retrait d’un nœud.'],
      ['coverage','Couverture de réseau','companies','rings','périmètres fictifs','Aires de couverture construites pour une expérience.'],
      ['bottlenecks','Points de saturation','logistics','heat','indice','Nœuds où la demande synthétique excède l’offre.']
    ],
    population:[
      ['demand','Besoins de service','companies','heat','indice agrégé','Demande synthétique agrégée, sans données personnelles.'],
      ['access','Accessibilité des usages','companies','rings','minutes simulées','Temps théoriques d’accès à un service.'],
      ['rhythms','Rythmes d’activité','companies','hex','plages fictives','Occupation temporelle proposée d’un territoire.'],
      ['skills','Compétences agrégées','companies','points','collectifs fictifs','Capacités collectives sans identifier des personnes.'],
      ['mobility','Mobilité de scénario','logistics','arcs','flux agrégés fictifs','Déplacements construits pour comparer des options.'],
      ['gaps','Écarts de desserte','companies','heat','indice','Écart fictif entre un besoin et une capacité accessible.']
    ],
    economy:[
      ['demand','Demande solvable à tester','companies','heat','indice d’hypothèse','Intérêt supposé qui reste distinct d’un achat observé.'],
      ['trade','Échanges interterritoires','logistics','arcs','flux relatifs','Transactions imaginées entre unités de démonstration.'],
      ['cost','Pression sur les coûts','companies','hex','indice fictif','Répartition de coûts hypothétiques dans un scénario.'],
      ['ventures','Cellules exploratoires','companies','points','unités fictives','Projets locaux pouvant devenir des dossiers d’étude.'],
      ['reach','Marché accessible','companies','rings','périmètres hypothétiques','Champ commercial proposé sans présumer de vente.'],
      ['complement','Synergies de portefeuille','companies','arcs','relations proposées','Ressources et besoins potentiellement complémentaires.']
    ],
    risk:[
      ['concentration','Concentration des dépendances','logistics','heat','indice fictif','Accumulation de liens vers un même fournisseur.'],
      ['cascade','Propagation d’un choc','logistics','arcs','liens de scénario','Chemins possibles d’une perturbation dans le graphe.'],
      ['exposure','Exposition combinée','climate','hex','indice de scénario','Contraintes conjointes, sans probabilité calibrée.'],
      ['fallback','Solutions de repli','companies','points','options à qualifier','Alternatives qui nécessitent encore une preuve.'],
      ['buffer','Marge de continuité','energy','rings','réserve relative','Marge synthétique avant interruption d’un service.'],
      ['unknowns','Inconnues décisives','companies','heat','questions ouvertes','Lieux où une information manquante change la décision.']
    ],
    knowledge:[
      ['coverage','Couverture documentaire','companies','hex','indice de fixture','Densité des preuves disponibles dans le jeu local.'],
      ['sources','Origines des dossiers','companies','points','sources synthétiques','Points auxquels une fixture est rattachée.'],
      ['lineage','Chaînes de provenance','companies','arcs','relations de preuve','Chemins reliant une assertion à son dossier source.'],
      ['freshness','Ancienneté des versions','companies','heat','jours fictifs','Ancienneté simulée, sans mesure de fraîcheur réelle.'],
      ['conflicts','Contradictions à revoir','companies','rings','dossiers en conflit','Assertions synthétiques qui ne concordent pas.'],
      ['verification','Valeur d’une vérification','companies','heat','priorité illustrative','Questions proposées avant une décision engageante.']
    ]
  };
  var pad = function(n) { return String(n).padStart(3,'0'); };
  var sources = [];
  categories.forEach(function(c,i) {
    [0,1].forEach(function(j) { sources.push({id:'S'+pad(i*2+j+1),name:c.name+' · '+(j?'registre d’hypothèses':'matrice de démonstration'),type:j?'Registre synthétique':'Jeu synthétique',coverage:'32 lieux · '+c.name,cadence:j?'À la revue fictive':'Snapshot local',status:(i+j)%7===0?'review':(i+j)%9===0?'stale':'ready',records:0,quality:66+(i*7+j*11)%31,license:'Fixture créée pour ce prototype ; aucun droit de tiers présumé.',lastUpdated:'2026-'+String(8+(i%4)).padStart(2,'0')+'-'+String(5+(i*3+j)%22).padStart(2,'0'),synthetic:true,category:c.id,description:j?'Registre local des hypothèses, inconnues et contre-preuves de la démonstration.':'Valeurs déterministes inventées pour rendre les fonctions du prototype testables.',limits:'Ni mesure réelle, ni prévision, ni donnée d’une organisation existante.'}); });
  });
  var layers = [];
  categories.forEach(function(c,i) { layerRows[c.id].forEach(function(l,j) { layers.push({id:c.id+'-'+l[0],name:l[1],category:c.id,channel:l[2],style:l[3],color:c.color,unit:l[4],description:l[5],sourceId:'S'+pad(i*2+(j<3?1:2)),cadence:'Version synthétique',synthetic:true}); }); });

  var archetypes = [
    {brand:'HelioSupply',type:'Opérateur',sector:'Logistique',unit:'lots / semaine',offer:'Relais et petites tournées',need:'Une demande récurrente dans un créneau compatible',description:'Combine plusieurs petites demandes dans une tournée proposée.',question:'Une tournée partagée peut-elle couvrir le besoin sans créer un relais fragile ?'},
    {brand:'OrbePièces',type:'Fournisseur',sector:'Maintenance',unit:'kits / semaine',offer:'Lots de pièces regroupés',need:'Un volume confirmé avant de constituer le stock',description:'Prépare des kits de maintenance dans un périmètre fictif.',question:'La rotation et le prix acceptable justifient-ils un petit stock local ?'},
    {brand:'CirrusPreuve',type:'Laboratoire',sector:'Données & qualité',unit:'dossiers / semaine',offer:'Qualification de dossiers',need:'Des sources identifiées et réutilisables',description:'Examine la provenance, les unités et la cohérence des dossiers.',question:'La preuve couvre-t-elle vraiment le périmètre de la décision ?'},
    {brand:'LumenRelais',type:'Infrastructure',sector:'Énergie',unit:'créneaux / semaine',offer:'Créneaux d’usage flexibles',need:'Une compatibilité technique et horaire à établir',description:'Explore un partage de créneaux et de réserves fictives.',question:'Le déplacement d’un usage reste-t-il compatible avec le service ?'},
    {brand:'NoriaTerrain',type:'Collectif',sector:'Eau & environnement',unit:'relevés / semaine',offer:'Protocoles de vérification',need:'Une question locale et un protocole validé',description:'Prépare des observations de terrain sans exécuter de mission réelle.',question:'Quelle mesure permettrait de départager deux hypothèses ?'},
    {brand:'SillageService',type:'Service',sector:'Services territoriaux',unit:'missions / semaine',offer:'Interventions coordonnées',need:'Des accès et une disponibilité à reconfirmer',description:'Propose une continuité de service entre plusieurs points de desserte.',question:'Quelle partie du service reste disponible après un choc commun ?'},
    {brand:'VireoAtelier',type:'Opérateur',sector:'Réparation & réemploi',unit:'interventions / semaine',offer:'Remise en service de matériel',need:'Des pièces traçables et des compétences disponibles',description:'Teste la complémentarité d’une réparation et d’un stock de repli.',question:'Le réemploi peut-il réduire le besoin de remplacement ?'},
    {brand:'PrismeUsages',type:'Laboratoire',sector:'Études de demande',unit:'entretiens fictifs / semaine',offer:'Protocoles d’essai de demande',need:'Une offre précise et un groupe de test autorisé',description:'Distingue un intérêt déclaré d’une demande effectivement validée.',question:'Quelle expérience limitée donnerait une preuve de demande ?'},
    {brand:'CanopéeTrame',type:'Collectif',sector:'Écologie fonctionnelle',unit:'parcelles fictives / semaine',offer:'Lecture des continuités',need:'Un périmètre écologique et des observations appropriées',description:'Compare des options de continuité sans localiser d’espèces menacées.',question:'Quelle fonction serait préservée par une continuité supplémentaire ?'},
    {brand:'BorealStock',type:'Infrastructure',sector:'Stockage',unit:'lots / semaine',offer:'Réserve et préparation de lots',need:'Une règle de réapprovisionnement explicite',description:'Met en scène une réserve mobilisable et son risque de concentration.',question:'Le stock apporte-t-il une vraie alternative au relais principal ?'},
    {brand:'AsteriaQualité',type:'Service',sector:'Audit de données',unit:'contrôles / semaine',offer:'Contrôle de cohérence des sources',need:'Une unité, une version et un droit d’usage documentés',description:'Repère les incompatibilités avant une fusion de données.',question:'Deux valeurs sont-elles réellement comparables ?'},
    {brand:'MéridienFlux',type:'Fournisseur',sector:'Coordination B2B',unit:'dossiers / semaine',offer:'Rapprochement de capacités',need:'Une validation distincte de chaque partie',description:'Propose une coopération entre besoins complémentaires.',question:'Quels engagements conditionnels rendraient la coopération testable ?'}
  ];
  var statuses = ['À qualifier','Capacité déclarative','Test à concevoir','Preuve manquante'];
  var entities = [];
  places.forEach(function(p,i) { for(var j=0;j<3;j++) {
    var n=i*3+j,a=archetypes[(i*2+j)%archetypes.length],id='E'+pad(n+1),s1='S'+pad((n*3)%24+1),s2='S'+pad((n*3+1)%24+1);
    entities.push({id:id,name:a.brand+' · '+(p.id==='dunes'?'Dunes':p.name),type:a.type,placeId:p.id,country:p.country,region:p.region,sector:a.sector,status:statuses[(i+j)%statuses.length],risk:18+(n*17)%70,opportunity:31+(n*23)%64,capacity:12+(n*13)%113,capacityUnit:a.unit,headcount:4+(n*11)%88,lat:p.lat+((j-1)*0.045),lon:p.lon+((j-1)*0.065),links:[],sourceIds:[s1,s2],description:a.description+' Organisation entièrement fictive, ancrée à '+p.name+' pour la démonstration.',needs:a.need,offers:a.offer,hypothesis:a.question,contradiction:null,falsifier:'Une contrainte d’accès, un droit absent ou une capacité déjà engagée peut invalider cette hypothèse.',quality:48+(n*19)%50,updatedAt:'2026-'+String(8+n%4).padStart(2,'0')+'-'+String(4+n%24).padStart(2,'0'),fictional:true,history:[{date:'2026-08-12',title:'Dossier synthétique créé',description:'Identité de démonstration et périmètre initial.'},{date:'2026-10-09',title:'Capacité déclarative ajoutée',description:'Valeur inventée, sans engagement externe.'},{date:'2026-11-21',title:'Hypothèse de travail révisée',description:'Une preuve manquante est conservée dans le dossier.'}]});
  } });
  var relationNames={supply:'Approvisionnement',service:'Service partagé',evidence:'Preuve',dependency:'Dépendance commune',complement:'Complémentarité'};
  var relations=[];
  function addRelation(a,b,type,note) { relations.push({id:'R'+pad(relations.length+1),source:a.id,target:b.id,type:type,weight:Math.round((0.35+(relations.length*7%60)/100)*100)/100,sourceId:a.sourceIds[0],description:note,synthetic:true}); }
  places.forEach(function(p,i){var a=entities[i*3],b=entities[i*3+1],c=entities[i*3+2],next=entities[((i+1)%places.length)*3];addRelation(a,b,'supply','Approvisionnement proposé dans le dossier local.');addRelation(b,c,'evidence','Qualification à documenter avant réemploi de la preuve.');addRelation(c,a,'service','Service complémentaire à confirmer.');addRelation(a,next,'complement','Complémentarité entre deux territoires du scénario.');if(i%2===0)addRelation(a,entities[((i+5)%places.length)*3+1],'dependency','Dépendance partagée, introduite pour tester un choc corrélé.');});
  relations.forEach(function(r){[r.source,r.target].forEach(function(id){var e=entities.find(function(x){return x.id===id;}),other=r.source===id?r.target:r.source;if(e.links.indexOf(other)===-1)e.links.push(other);});});

  var eventTexts = [
    ['energy','Un créneau de flexibilité apparaît','Le scénario introduit une plage d’usage complémentaire ; aucune disponibilité réelle n’est affirmée.'],
    ['logistics','Un relais commun devient critique','Deux chemins fictifs utilisent le même intermédiaire et doivent être réexaminés ensemble.'],
    ['companies','Une capacité déclarative est ajoutée','Une valeur synthétique apparaît dans un dossier, sans constituer un engagement.'],
    ['climate','Un épisode réduit une plage de service','Un choc inventé sert à comparer une option de continuité.'],
    ['water','Une hypothèse de ressource change','La réserve de démonstration est modifiée pour éprouver une décision.'],
    ['land','Un usage de site est proposé','Un projet fictif ajoute une fonction sans présumer de droits fonciers.'],
    ['nature','Une continuité entre habitats est testée','Le protocole synthétique explore une fonction écologique sans observation réelle.'],
    ['infrastructure','Une alternative partage un nœud','La redondance apparente doit être vérifiée dans le graphe de dépendances.'],
    ['population','Un besoin de service se déplace','Un rythme d’usage agrégé et fictif change de créneau.'],
    ['economy','Une preuve de demande reste ouverte','L’intérêt d’un prospect inventé ne suffit pas à valider une vente.'],
    ['risk','Un choc corrélé est introduit','Deux unités du jeu sont exposées à une même dépendance.'],
    ['knowledge','Deux versions ne concordent plus','Un conflit synthétique d’unité ou de périmètre nécessite une revue.']
  ];
  var events=Array.from({length:36},function(_,i){var p=places[i%32],t=eventTexts[i%12],year=2018+i%9;return{id:'EV'+pad(i+1),title:t[1]+' · '+p.name,placeId:p.id,entityId:entities[(i%32)*3+i%3].id,category:t[0],severity:i%5===0?'high':i%3===0?'medium':'low',year:year,date:year+'-'+String(1+i%12).padStart(2,'0')+'-'+String(3+i%24).padStart(2,'0'),sourceId:'S'+pad(i%24+1),description:t[2],synthetic:true};});

  /* These are documentary integration targets, not connected sources. */
  var sourceTargets=[
    {id:'T001',name:'Overture Maps · GERS',type:'Référentiel géographique',coverage:'Identifiants et objets de la carte de référence',cadence:'Selon les publications du fournisseur',status:'candidate',records:null,quality:null,license:'Vérifier les conditions par thème et les attributions amont.',lastUpdated:'Aucune donnée importée',url:'https://docs.overturemaps.org/gers/',description:'La documentation décrit GERS et le rapprochement de données au moyen d’identifiants de la carte de référence.',limits:'La stabilité, les types couverts et les changements d’identifiants doivent être examinés. Aucun raccordement ici.',synthetic:false,connected:false},
    {id:'T002',name:'OpenStreetMap · Overpass',type:'API géographique',coverage:'Objets OSM sélectionnés par requête',cadence:'Selon instance et jeu interrogé',status:'candidate',records:null,quality:null,license:'Examiner ODbL, attributions et politique de l’instance utilisée.',lastUpdated:'Aucune donnée importée',url:'https://wiki.openstreetmap.org/wiki/Overpass_API',description:'Overpass est une API de lecture permettant de sélectionner des objets de la base OSM.',limits:'Périmètre, limites de ressources et complétude locale doivent être contrôlés. Aucune requête API du prototype.',synthetic:false,connected:false},
    {id:'T003',name:'Copernicus Data Space',type:'Observation de la Terre',coverage:'Catalogues et produits documentés par collection',cadence:'Selon mission et collection',status:'candidate',records:null,quality:null,license:'Droits et conditions à vérifier pour la collection et le service choisis.',lastUpdated:'Aucune donnée importée',url:'https://documentation.dataspace.copernicus.eu/',description:'La documentation présente notamment les catalogues OData/STAC, l’accès S3 et les outils de traitement.',limits:'Authentification, produits, couverture et quotas dépendent du service. Aucun service activé ici.',synthetic:false,connected:false},
    {id:'T004',name:'NASA · Earthdata Search',type:'Observation de la Terre',coverage:'Catalogue de données des sciences de la Terre',cadence:'Selon produit et instrument',status:'candidate',records:null,quality:null,license:'Conditions, accès et usages à examiner pour chaque produit.',lastUpdated:'Aucune donnée importée',url:'https://search.earthdata.nasa.gov/',description:'Le catalogue permet une recherche par thème, période et aire géographique.',limits:'Découvrir un produit ne prouve ni son adéquation ni son accès effectif dans ATLAS.',synthetic:false,connected:false},
    {id:'T005',name:'Eurostat · API de diffusion',type:'Statistiques publiques',coverage:'Jeux statistiques et métadonnées Eurostat',cadence:'Selon les mises à jour du fournisseur',status:'candidate',records:null,quality:null,license:'Vérifier les conditions de réutilisation et les exceptions applicables.',lastUpdated:'Aucune donnée importée',url:'https://ec.europa.eu/eurostat/web/user-guides/data-browser/api-data-access/api-introduction',description:'L’API donne un accès programmatique aux données et métadonnées dans les formats documentés.',limits:'La documentation indique une base contenant les versions les plus récentes ; l’historique des imports exige un dispositif propre.',synthetic:false,connected:false},
    {id:'T006',name:'Banque mondiale · Indicators API',type:'Statistiques publiques',coverage:'Séries d’indicateurs et métadonnées',cadence:'Selon série et publication',status:'candidate',records:null,quality:null,license:'Vérifier la licence et les conditions propres à chaque jeu.',lastUpdated:'Aucune donnée importée',url:'https://datahelpdesk.worldbank.org/knowledgebase/articles/889392-about-the-indicators-api-documentation',description:'La documentation présente les appels de la version 2 de l’API Indicators.',limits:'Définitions, révisions et différences de couverture demandent une revue avant comparaison.',synthetic:false,connected:false},
    {id:'T007',name:'OpenAlex · API documentaire',type:'Connaissance scientifique',coverage:'Index documentaire de la recherche',cadence:'Selon les mises à jour du fournisseur',status:'candidate',records:null,quality:null,license:'Vérifier les conditions actuelles, la provenance et le droit de réemploi.',lastUpdated:'Aucune donnée importée',url:'https://help.openalex.org/',description:'La documentation expose les données, les modalités d’accès et l’API REST d’OpenAlex.',limits:'Un enregistrement bibliographique ne valide pas une conclusion scientifique. Aucune clé ni connexion créée.',synthetic:false,connected:false},
    {id:'T008',name:'GLEIF · API des LEI',type:'Identité des organisations',coverage:'Données de référence LEI et relations documentées',cadence:'Selon les publications du fournisseur',status:'candidate',records:null,quality:null,license:'Vérifier les conditions d’utilisation du service et des données.',lastUpdated:'Aucune donnée importée',url:'https://www.gleif.org/en/lei-data/gleif-api',description:'L’API documente la recherche d’entités légales, d’identifiants et de relations organisationnelles.',limits:'Les entités sans LEI et les exceptions de déclaration restent à traiter. Aucun registre exhaustif présumé.',synthetic:false,connected:false}
  ];
  var cases = [
    ['E001','La capacité peut-elle être promise à un client ?','needs-evidence','Une capacité déclarative ne vaut pas engagement confirmé.'],
    ['E002','Les deux déclarations de capacité concordent-elles ?','contradicted','Le registre fictif indique 42 lots et la seconde pièce 29 pour le même créneau.'],
    ['E003','Le dossier possède-t-il une origine identifiée ?','supported-in-fixture','Deux identifiants de fixtures sont effectivement rattachés au dossier.'],
    ['E010','Le créneau proposé a-t-il été accepté par les parties ?','needs-evidence','Aucun accord des parties ne figure dans le jeu.'],
    ['E011','Une unité de capacité est-elle documentée ?','supported-in-fixture','Le champ capacityUnit fournit l’unité de la valeur synthétique.'],
    ['E012','Les deux mesures de la pièce sont-elles comparables ?','contradicted','Une pièce est hebdomadaire et l’autre mensuelle ; les unités diffèrent.'],
    ['E025','Le dossier possède-t-il des liens de relation ?','supported-in-fixture','Des relations de démonstration rattachent cette entité à d’autres dossiers.'],
    ['E026','Une disponibilité réelle est-elle établie ?','needs-evidence','Les fixtures ne contiennent aucune preuve terrain ni réservation confirmée.'],
    ['E027','Le droit de réemploi est-il cohérent entre les pièces ?','contradicted','Une pièce autorise le partage et une autre le restreint dans ce cas synthétique.'],
    ['E043','La capacité possède-t-elle une source rattachée ?','needs-evidence','Ce dossier a volontairement été laissé sans source pour tester l’abstention.'],
    ['E044','Le lieu de référence du dossier est-il explicite ?','supported-in-fixture','Le champ placeId pointe vers un lieu du jeu.'],
    ['E045','Les deux dossiers désignent-ils des capacités indépendantes ?','contradicted','Deux noms fictifs désignent ici la même ressource ; les compter deux fois serait erroné.']
  ];
  var evaluationCases=cases.map(function(c,i){var e=entities.find(function(x){return x.id===c[0];});if(c[2]==='contradicted')e.contradiction=c[3];if(e.id==='E043')e.sourceIds=[];return{id:'CASE-'+pad(i+1),entityId:e.id,question:c[1],label:c[2],evidence:e.sourceIds.slice(),rationale:c[3],split:'demo-only',synthetic:true};});
  sources.forEach(function(s){s.records=entities.filter(function(e){return e.sourceIds.indexOf(s.id)!==-1;}).length+layers.filter(function(l){return l.sourceId===s.id;}).length+events.filter(function(e){return e.sourceId===s.id;}).length;});
  var data={version:'2.0-synthetic',disclaimer:'Jeu local entièrement synthétique, hors coordonnées arrondies des villes. Les sources-cibles réelles ne sont pas connectées.',places:places,categories:categories,layers:layers,entities:entities,relations:relations,relationTypes:relationNames,events:events,sources:sources,sourceTargets:sourceTargets,evaluationCases:evaluationCases,defaultLayers:['energy-flexibility','logistics-corridors','companies-capacity','climate-exposure']};
  data.getEntity=function(id){return data.entities.find(function(e){return e.id===id;})||null;};
  data.getPlace=function(id){return data.places.find(function(p){return p.id===id;})||null;};
  data.getSource=function(id){return data.sources.concat(data.sourceTargets||[]).find(function(s){return s.id===id;})||null;};
  window.ATLAS_USER_LEGACY=data;
}());
