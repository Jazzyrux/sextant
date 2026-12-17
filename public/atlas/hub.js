;(()=>{
 'use strict'
 const assistant=$('searchAI')
 const launch=document.createElement('button')
 launch.id='atlasHubLaunch'
 launch.textContent='Outils'
 launch.setAttribute('aria-haspopup','dialog')
 launch.setAttribute('aria-controls','atlasHub')
 launch.title='Outils de la carte · Alt + J'
 assistant.before(launch)
 assistant.hidden=true
 const hub=document.createElement('dialog')
 hub.id='atlasHub'
 hub.setAttribute('aria-labelledby','atlasHubTitle')
 document.body.append(hub)
 const groups={insights:'Explorer',replay:'Modéliser',cases:'Catalogue B2B',operations:'Agir ensemble',assistant:'Autres outils'}
 const tools=[
  ['insights','Analyser les environs','Distances, sources et limites des observations','M12 2v5m0 10v5M2 12h5m10 0h5M12 4a8 8 0 1 0 .01 0M12 10v4',()=>window.atlasInsights()],
  ['geofiles','Importer sur la carte','GPX et GeoJSON · fichiers locaux','M4 15v5h16v-5M12 16V3m-6 6 6-6 6 6',()=>window.atlasGeoFiles()],
  ['explore','Parcourir les lieux','Visite guidée de la sélection et des épingles','M6 3v18l14-9z',()=>window.atlasExplore()],
  ['territories','Comparer des territoires','Relevés et périmètres dans Sources','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',()=>{
    document.querySelector('#atlasNav button:nth-child(4)').click()
    const box=document.querySelector('#atlasDirectory .intersection')
    if(box){box.open=true;box.scrollIntoView({block:'nearest'})}
  }],
  ['imagery','Imagerie de terrain','Photos de rue et catalogue des caméras','M3 6h5l2-3h4l2 3h5v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',()=>window.atlasImagery()],
  ['replay','Reconstruction 3D','Archives, observations et phases Revit','M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10',()=>window.atlasReconstruction()],
  ['twin','Historique territorial','Captures datées, comparaison et rejeu','M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4 0v5l4 2',()=>window.atlasTwin()],
  ['scenarios','Tester des scénarios','Prévisions sur tes séries et facteurs','M3 4v16h18M6 15l5-6 4 3 6-8',()=>window.atlasScenarios()],
  ['compute','Calcul spatial local','Répartition par distance et calcul parallèle','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',()=>window.atlasCompute()],
  ['cases','Catalogue des cas B2B','10 000 cas d’usage · recherche, filtres, CSV','M4 3h16v18H4zM8 8h8M8 12h8M8 16h5',()=>window.ATLAS_CASE_CATALOGUE?.open?.()],
  ['operations','Piloter les missions','Blocages, échéances et prochaines actions','M4 3h16v18H4zM7 8l2 2 3-4m2 3h3M7 15h10',()=>window.atlasOperations()],
  ['workqueue','Suivre Starnet','Mandats, reçus et livraisons','M4 5h16v5H4zM4 14h16v5H4zM7 7v1m0 8v1',()=>window.atlasWorkQueue()],
  ['orchestrator','Planifier les agents','Dépendances, priorités et budget','M9 3h6v5H9zM12 8v5M5 17v-4h14v4M2 17h6v4H2zM16 17h6v4h-6z',()=>window.atlasOrchestrator()],
  ['collab','Délibérer en équipe','Discussion, avis et décisions de mission','M3 3h14v10H9l-5 4v-4H3zM11 17h6l4 4V8',()=>window.atlasCollab()],
  ['market','Marché des ressources','Offres, créneaux et capacités','M3 10l3-7h12l3 7M5 10v11h14V10M2 10h20M10 21v-7h4v7',()=>window.atlasMarket()],
  ['assistant','Questionner ATLAS','Assistant local · reprend ta recherche','M3 4h18v13H9l-6 4zM7 9h10m-10 4h6',()=>assistant.click()],
  ['sales','Importer des ventes','Tableaux CSV et GeoJSON de points','M3 19h18M6 15v-4m6 4V4m6 11V8',()=>openImport()]
 ]
 function open(){
  if(hub.open)return
  const enabled=window.ATLAS_LIVE?.enabledIds?.()||[]
  const placeName=selected?.name||'Centre de la carte'
  const origin=selected||{lat,lon}
  const coords=[origin.lat,origin.lon].every(Number.isFinite)?origin.lat.toFixed(3)+'°, '+origin.lon.toFixed(3)+'°':''
  const count=pins.length
  hub.innerHTML='<header><div><small>ATLAS &nbsp; / &nbsp; OUTILS</small><h2 id="atlasHubTitle"></h2></div><button type="button" aria-label="Fermer les outils">×</button></header>'+
    '<p></p><div class="hubGrid">'+tools.map(([id,label,hint,path])=>
     (groups[id]?'<h3>'+groups[id]+'</h3>':'')+'<button type="button" data-atlas-tool="'+id+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg><span><strong>'+label+'</strong><small>'+hint+'</small></span></button>').join('')+'</div>'
  hub.querySelector('h2').textContent=placeName
  hub.querySelector('p').textContent=[coords,enabled.length+' relevé'+(enabled.length===1?' actif':'s actifs'),count+' épingle'+(count===1?'':'s')].filter(Boolean).join('  ·  ')
  $('results').classList.remove('open')
  hub.showModal()
  hub.scrollTop=0
 }
 launch.onclick=open
 hub.onclick=e=>{
  const button=e.target.closest('button')
  if(!button)return
  const tool=tools.find(([id])=>id===button.dataset.atlasTool)
  hub.close()
  if(tool)tool[4]()
 }
 hub.addEventListener('keydown',e=>e.stopPropagation())
 document.addEventListener('keydown',e=>{
  if(e.altKey&&e.code==='KeyJ'&&!e.repeat&&!document.querySelector('dialog[open]')){
   e.preventDefault();open()
  }
 })
})()
