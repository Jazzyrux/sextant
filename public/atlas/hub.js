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
 const tools=[
  ['insights','Analyser les environs','Distances, sources et limites des observations','M12 2v5m0 10v5M2 12h5m10 0h5M12 4a8 8 0 1 0 .01 0M12 10v4',()=>window.atlasInsights()],
  ['geofiles','Importer sur la carte','GPX et GeoJSON · fichiers locaux','M4 15v5h16v-5M12 16V3m-6 6 6-6 6 6',()=>window.atlasGeoFiles()],
  ['explore','Parcourir les lieux','Visite guidée de la sélection et des épingles','M6 3v18l14-9z',()=>window.atlasExplore()],
  ['territories','Comparer des territoires','Relevés et périmètres dans Sources','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',()=>{
    document.querySelector('#atlasNav button:nth-child(4)').click()
    const box=document.querySelector('#atlasDirectory .intersection')
    if(box){box.open=true;box.scrollIntoView({block:'nearest'})}
  }],
  ['operations','Piloter les missions','Blocages, échéances et prochaines actions','M4 3h16v18H4zM7 8l2 2 3-4m2 3h3M7 15h10',()=>window.atlasOperations()],
  ['workqueue','Suivre Starnet','Mandats, reçus et livraisons','M4 5h16v5H4zM4 14h16v5H4zM7 7v1m0 8v1',()=>window.atlasWorkQueue()],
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
     '<button type="button" data-atlas-tool="'+id+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg><span><strong>'+label+'</strong><small>'+hint+'</small></span></button>').join('')+'</div>'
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
