// Repères fixes pour le cadrage. Les étapes n'ont pas de position horizontale
// individuelle vérifiée. Ne jamais leur attribuer les coordonnées du repère.
(() => {
  'use strict';
  const ntsb = 'NTSB · AAR-14/01, tableau 1, p. 9';
  const report = 'https://www.ntsb.gov/investigations/accidentreports/reports/aar1401.pdf';
  const drac = 'Ministère de la Culture · DRAC Île-de-France';
  const rescue = 'https://www.culture.gouv.fr/regions/drac-ile-de-france/actualites/actualite-a-la-une/les-premiers-mois-cruciaux-du-sauvetage-de-notre-dame-de-paris';
  const assembly = 'Assemblée nationale · rapport n° 1918';
  const bill = 'https://www.assemblee-nationale.fr/dyn/docs/RAPPANR5L15B1918.raw';
  const dms = (d,m,s) => d+m/60+s/3600;

  // Heure locale PDT, hauteur radio en pieds, vitesse indiquée en nœuds.
  // La dernière mesure radio vaut 5 pieds à l'impact selon le tableau publié.
  const approach = [
    ['11:26:54.900',1000,150.5,'Passage à 1 000 pieds de hauteur radio.'],
    ['11:26:58.600',917,146.7,'L’observateur signale le taux de descente.'],
    ['11:26:59.500',891,147.6,'L’équipage annonce la courte finale à la tour.'],
    ['11:27:05.100',723,146.0,'L’observateur signale de nouveau le taux de descente.'],
    ['11:27:07.500',658,144.4,'La tour autorise l’atterrissage.'],
    ['11:27:10.800',581,141.3,'L’équipage confirme l’autorisation pour la piste 28L.'],
    ['11:27:14.800',500,136.7,'À 500 pieds, l’avion est légèrement au-dessus du plan d’approche.'],
    ['11:27:15.100',495,135.9,'La vitesse passe sous les 137 nœuds sélectionnés.'],
    ['11:27:17.500',447,134.4,'L’équipage confirme la fin de la liste de vérification avant atterrissage.'],
    ['11:27:19.800',404,134.0,'Les feux de guidage indiquent que l’avion est sur le plan d’approche.'],
    ['11:27:23.300',344,130.5,'La vitesse passe sous la référence de 132 nœuds.'],
    ['11:27:24.100',331,129.7,'Trois feux rouges et un blanc signalent une approche légèrement basse.'],
    ['11:27:31.000',219,121.9,'Les quatre feux rouges indiquent une approche trop basse.'],
    ['11:27:32.300',198,120.4,'Annonce automatique des 200 pieds.'],
    ['11:27:33.600',180,117.6,'Le pilote chargé de la surveillance signale la faible hauteur.'],
    ['11:27:39.300',124,113.9,'Le poste de pilotage enregistre quatre sonneries.'],
    ['11:27:41.600',102,111.8,'Annonce automatique des 100 pieds.'],
    ['11:27:42.800',90,109.8,'Le pilote chargé de la surveillance attire l’attention sur la vitesse.'],
    ['11:27:43.200',86,109.1,'La manette de poussée droite avance.'],
    ['11:27:43.700',81,108.4,'La manette de poussée gauche avance.'],
    ['11:27:44.700',68,106.9,'L’automanette passe du mode HOLD au mode THR.'],
    ['11:27:46.400',46,103.6,'Le vibreur de manche se déclenche.'],
    ['11:27:47.800',29,103.8,'L’équipage demande une remise des gaz.'],
    ['11:27:48.600',21,104.7,'Le vibreur de manche s’arrête.'],
    ['11:27:50.300',5,105.5,'L’avion heurte la digue avant la piste 28L.']
  ];
  window.AtlasEvents = [
    {
      id:'asiana-214',name:'Vol Asiana 214 · San Francisco',date:'2013-07-06',
      lat:dms(37,36,42.1529),lon:-dms(122,21,30.0312),
      locationSource:'NTSB · DCA13MA120, pièce 13A, tableau 1, seuil initial 28L',
      locationUrl:'https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=pdf&FileName=Aircraft+Performance+13-Exhibit+13A+Crash+Site+Factual+Report+and+Attachments+1-10-Master.pdf&ID=398730',
      source:ntsb,url:report,
      description:'Dernière minute de l’approche à San Francisco. La carte situe le seuil initial de la piste 28L. Les étapes donnent la hauteur radio au-dessus de la surface. Le tableau ne fournit pas de positions GPS par étape.',
      events:approach.map(([clock,radioAltitudeFt,airspeedKt,label])=>({
        time:'2013-07-06T'+clock+'-07:00',label,source:ntsb,url:report,
        radioAltitudeFt,airspeedKt,altitude:radioAltitudeFt*0.3048,
        altitudeUnit:'m',altitudeReference:'radio'
      }))
    },
    {
      id:'notre-dame-2019',name:'Incendie de Notre-Dame de Paris',date:'2019-04-15',
      lat:dms(48,51,11),lon:dms(2,20,59),
      locationSource:'Wikidata · Q2981',locationUrl:'https://www.wikidata.org/wiki/Q2981',
      source:drac,url:rescue,
      description:'La carte situe la cathédrale. Les horaires dépendent des récits officiels. Le rapport parlementaire situe à 2 h le moment où le feu est considéré comme éteint. La DRAC situe la fin de la lutte à 9 h 50.',
      events:[
        {time:'2019-04-15T18:45+02:00',approximate:true,label:'Vers 18 h 45, la direction de la DRAC et le conservateur régional sont prévenus.',source:drac,url:rescue},
        {time:'2019-04-15T19:45+02:00',label:'La flèche s’effondre, selon la chronologie de la DRAC.',source:drac,url:rescue},
        {time:'2019-04-15T22:30+02:00',approximate:true,label:'Vers 22 h 30, les pompiers reprennent le contrôle du sinistre selon le rapport parlementaire.',source:assembly,url:bill},
        {time:'2019-04-16T02:00+02:00',label:'Le rapport parlementaire indique que le feu est alors considéré comme éteint.',source:assembly,url:bill},
        {time:'2019-04-16T09:50+02:00',label:'La DRAC situe à cette heure la fin de la lutte contre le feu.',source:drac,url:rescue}
      ]
    }
  ];
})();
