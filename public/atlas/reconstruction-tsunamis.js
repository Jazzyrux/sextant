// Extraits de relevés de terrain. Les coordonnées des événements cadrent un
// relevé de la série. Elles ne désignent pas les épicentres des séismes.
(() => {
  'use strict';
  const degrees = (d, m, s = 0) => d + m / 60 + s / 3600;
  const japan = {
    source: 'Port and Airport Research Institute (PARI) · annexe 4, tabl. 4.1, p. 193 et 196',
    url: 'https://www.pari.go.jp/PDF/345903759.pdf#page=88',
    datum: 'Mer locale à l’arrivée estimée du tsunami, après correction de marée',
  };
  const thailand = {
    source: 'Tsuji et al. (2006) · Earth, Planets and Space 58, tabl. 1, p. 225 et § 3',
    url: 'https://doi.org/10.1186/BF03353382',
    datum: 'Marée astronomique locale à l’arrivée du tsunami, sans correction météorologique',
  };
  // PARI: corrected trace height, not CDL, raw height or ground elevation.
  // A blank depth in the table is absent here. Zero is a reported measurement.
  const jp = [
    ['3-3','Hachinohe · port de pêche',[40,31,37.72],[141,32,7.72],5.40,'I',2.47],
    ['3-4','Hashikami · 大蛇',[40,28,27.90],[141,38,44.60],8.64,'I',2.70],
    ['3-5','Kuji · 玉の脇',[40,10,58.71],[141,48,10.61],13.37,'R',0],
    ['3-6','Kuji · 諏訪下',[40,11,35.13],[141,47,35.35],8.22,'I',4.37],
    ['3-7','Kuji · 半崎',[40,13,9.55],[141,48,54.28],8.69,'I',3.18],
    ['4-1','Shizugawa · escalier du refuge',[38,40,25.4],[141,26,42.6],15.91,'I'],
    ['4-3','Utatsu · versant',[38,44,16.5],[141,31,50.5],12.32,'R'],
    ['4-4','Utatsu · versant',[38,43,59.6],[141,32,43.1],12.75,'R'],
    ['4-5','Utatsu · jardin',[38,44,6.4],[141,32,39.1],13.54,'R'],
    ['4-6','Utatsu · jardin',[38,43,1.7],[141,31,31.9],12.99,'R'],
    ['4-7','Utatsu · gare',[38,43,3.6],[141,31,9.3],14.75,'I'],
    ['4-8','Utatsu · versant',[38,42,52.0],[141,31,11.2],15.45,'R'],
    ['4-9','Shizugawa · mairie',[38,40,40.0],[141,26,48.6],13.96,'I'],
  ].map(([record,place,north,east,height,type,depth])=>({
    ...japan, record, reliability:'A', lat:degrees(...north), lon:degrees(...east), height,
    label:place+' · '+record, kind:type==='R'?'runup':'inundation',
    ...(depth===undefined?{}:{depth,depthDatum:'Sol local'}),
  }));

  // Table 1 gives longitude first, in degrees and decimal minutes. W refers
  // to a water mark on a structure, H to additional witness testimony.
  const th = [
    [24,'Ban Nam Kim',8,51.590,16.501,4.1,'W'],
    [25,'Ban Nam Kim',8,51.159,16.347,5.8,'W'],
    [26,'Ban Nam Kim',8,51.530,16.340,6.4,'W'],
    [30,'Thai Muang · centre d’accueil',8,26.150,14.303,6.3,'H,W'],
    [33,'Nai Rai',8,18.585,16.395,5.3,'H,W'],
    [37,'Chalong',7,49.262,20.682,4.0,'W'],
  ].map(([record,place,n,minutes,east,height,evidence])=>({
    ...thailand, record:String(record), reliability:'A', evidence,
    lat:degrees(n,minutes), lon:degrees(98,east), height,
    label:place+' · '+record, kind:'inundation',
  }));

  function event(id,name,date,metadata,points,center,description) {
    const {lat,lon} = points.find(p=>p.record===center);
    return {id,name,date,lat,lon,...metadata,description,points};
  }

  window.AtlasTsunamis = [
    event('tohoku-2011','Tōhoku · Japon','2011-03-11',japan,jp,'3-5',
      'Traces d’inondation et limites de remontée sur les versants ou à terre, classées A. Les cotes en mètres sont rapportées à la mer à l’arrivée. Seules les profondeurs renseignées se mesurent depuis le sol.'),
    event('andaman-2004','Côte d’Andaman · Thaïlande','2004-12-26',thailand,th,'25',
      'Traces d’eau sur des structures, classées A et relevées en 2005. Cotes en mètres corrigées de la marée à l’arrivée du tsunami. La profondeur sur le sol et la limite de remontée ne sont pas renseignées ici.'),
  ];
})();
