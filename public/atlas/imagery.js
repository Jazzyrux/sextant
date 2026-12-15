;(()=>{
 'use strict'
 const valid=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180
 const safe=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}}
 function nearby(items,origin,photos){
  const rad=Math.PI/180
  const rows=[]
  for(const x of items){
   const [lon,lat]=photos?(Array.isArray(x?.geometry?.coordinates)?x.geometry.coordinates:[]):[x?.lon,x?.lat]
   if(!valid(lat,lon)||!x.id||(!photos&&x.sourceKind==='fallback'))continue
   const h=Math.sin((lat-origin.lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(origin.lat*rad)*Math.sin((lon-origin.lon)*rad/2)**2
   const props=x.properties||{}
   rows.push({lat,lon,id:String(x.id),km:12742*Math.asin(Math.sqrt(Math.min(1,h))),
    name:photos?'Panoramax · '+(props.datetime||'date inconnue'):x.name||x.city||String(x.id),
    source:photos?'Panoramax':x.provider||'Catalogue des caméras',readAt:photos?props.datetime||null:null,
    credit:photos?[props['geovisio:producer']||'Contributeurs Panoramax',props.license||'Licence à vérifier sur la fiche'].join(' · '):x.city,
    url:photos?'https://api.panoramax.xyz/#'+new URLSearchParams({pic:x.id,focus:'pic'}):safe(x.sourceUrl),
    image:photos?safe(x.assets?.thumb?.href):null})
  }
  return rows.sort((a,b)=>a.km-b.km)
 }
 let pending
 window.atlasImagery=()=>{
  pending?.abort()
  const p=selected&&valid(selected.lat,selected.lon)?selected:{lat,lon,name:'Centre de la carte'}
  const el=panel('imagery','Imagerie de terrain','<div class="tile"><strong>'+esc(p.name)+'</strong><p>'+p.lat.toFixed(4)+'°, '+p.lon.toFixed(4)+'°</p><p>La recherche de rue transmet la zone à Panoramax. Les photos sont datées. Le catalogue des caméras indique des emplacements, sans garantie de diffusion.</p></div><div class="row"><button data-view="photo">Photos de rue</button><button data-view="camera">Caméras</button></div><p role="status">Choisis une source.</p><div data-results></div>')
  const body=el.querySelector('.body'),status=body.querySelector('[role=status]'),out=body.querySelector('[data-results]')
  body.hidden=false
  let rows=[],n=0
  function draw(){
   const r=rows[n]
   out.innerHTML='<article class="tile"><small>'+(n+1)+' / '+rows.length+' · '+r.km.toFixed(2)+' km</small><h3>'+esc(r.name)+'</h3>'+
    (r.image?'<img alt="Aperçu de rue" style="width:100%;border-radius:10px" referrerpolicy="no-referrer">':'')+
    '<p>'+esc([r.source,r.credit].filter(Boolean).join(' · '))+'</p>'+
    (r.url?'<a style="color:var(--mint)" target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">Consulter la source ↗</a>':'')+
    '<div class="row"><button data-view="prev" '+(!n?'disabled':'')+'>Précédent</button><button data-view="next" '+(n===rows.length-1?'disabled':'')+'>Suivant</button></div><button data-view="center">Localiser</button> <button data-view="study">Analyser ici</button></article>'
   const img=out.querySelector('img')
   if(img){img.onerror=()=>img.replaceWith('Aperçu indisponible');img.src=r.image}
  }
  body.onclick=async e=>{
   const a=e.target.closest('button')?.dataset.view
   if(!a)return
   if(a==='center')return focus({...rows[n]},Math.max(zoom,14))
   if(a==='study')return window.atlasAnalyzeAt(rows[n])
   if(a==='prev'||a==='next'){n+=a==='prev'?-1:1;return draw()}
   pending?.abort()
   const job=pending=new AbortController(),photos=a==='photo'
   out.replaceChildren();status.textContent='Recherche en cours…'
   const bbox=[Math.max(-180,p.lon-.015),Math.max(-90,p.lat-.015),Math.min(180,p.lon+.015),Math.min(90,p.lat+.015)]
   try{
    const response=await fetch(photos?'https://api.panoramax.xyz/api/search?bbox='+bbox.join(',')+'&limit=60':'/api/cctv/sources',
     {signal:AbortSignal.any([job.signal,AbortSignal.timeout(15000)]),credentials:photos?'omit':'same-origin',referrerPolicy:'no-referrer'})
    if(!response.ok)throw Error()
    const json=await response.json()
    if(job.signal.aborted||!el.isConnected)return
    rows=nearby(photos?json.features:json.sources,p,photos);n=0
    status.textContent=rows.length?(photos?'Photos les plus proches parmi 60 résultats maximum':'Caméras classées par distance'):'Aucun résultat géolocalisé dans cette réponse.'
    if(rows.length)draw()
   }catch{if(!job.signal.aborted)status.textContent='Source indisponible. Réessaie ou change de source.'}
  }
 }
})()
