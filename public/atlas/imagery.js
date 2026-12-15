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
 // Same viewer in the floating panel and the top layer. No global provider key.
 function streetViewer(host,trigger){
  const wrap=document.createElement('section')
  wrap.id='sl-viewer-wrap';wrap.hidden=true
  wrap.innerHTML=`<div class="row" style="flex-wrap:wrap">
   <button type="button" id="sl-viewer-expand" aria-pressed="false"><span class="sl-btn-text">Agrandir</span></button>
   <div role="radiogroup" aria-label="Cadrage"><button type="button" role="radio" data-sl-render="fit">Adapter</button>
   <button type="button" role="radio" data-sl-render="fill">Remplir</button></div>
   <button type="button" id="sl-viewer-close" aria-label="Fermer la photo">×</button></div>
   <p hidden id="sl-viewer-error" role="alert"></p><div id="sl-viewer"></div><small></small>`
  const error=document.createElement('p')
  error.hidden=true;error.id='sl-error';error.setAttribute('role','alert')
  host.append(error,wrap)
  const expand=wrap.querySelector('#sl-viewer-expand'),inside=wrap.querySelector('#sl-viewer-error')
  const frame=wrap.querySelector('#sl-viewer'),buttons=[...wrap.querySelectorAll('[data-sl-render]')]
  let current=null,mode='fit',floating=false,message='',destroyed=false,resizeJob=0
  const expanded=()=>document.fullscreenElement===wrap||floating
  function feedback(text){
   message=text
   for(const region of [error,inside]){
    const show=!!text&&((region===inside)===expanded())
    region.textContent=show?text:''
    region.hidden=!show
   }
  }
  function resize(){
   if(resizeJob||wrap.hidden)return
   resizeJob=requestAnimationFrame(()=>{
    resizeJob=0
    if(wrap.hidden||destroyed)return
    const width=frame.clientWidth
    if(!width)return
    const height=(expanded()?Math.max(160,window.innerHeight-160):Math.min(380,Math.round(width*0.65)))+'px'
    if(frame.style.height!==height)frame.style.height=height
   })
  }
  function fit(value){
   mode=value
   for(const b of buttons){
    const active=b.dataset.slRender===value
    b.setAttribute('aria-checked',String(active))
    b.tabIndex=active?0:-1
    b.classList.toggle('is-active',active)
    b.style.color=active?'var(--mint)':''
   }
   if(frame.firstElementChild)frame.firstElementChild.style.objectFit=value==='fill'?'cover':'contain'
  }
  for(const b of buttons){
   b.onclick=()=>fit(b.dataset.slRender)
   b.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    const next=e.key==='Home'?0:e.key==='End'?1:1-buttons.indexOf(b)
    fit(buttons[next].dataset.slRender);buttons[next].focus()
   }
  }
  function sync(){
   const full=expanded()
   expand.setAttribute('aria-pressed',String(full))
   expand.querySelector('span').textContent=full?'Réduire':'Agrandir'
   wrap.style.cssText=full?'position:fixed;inset:0;width:100%;height:100dvh;box-sizing:border-box;padding:16px;background:#071522;color:#eef7fa;overflow:auto':''
   feedback(message);resize()
  }
  function shrink(){
   if(floating){floating=false;wrap.hidePopover();wrap.removeAttribute('popover')}
   if(document.fullscreenElement===wrap)document.exitFullscreen().catch(()=>feedback('Sortie du plein écran impossible'))
   sync()
  }
  function fullscreenChange(){if(!destroyed)sync()}
  window.addEventListener('resize',resize)
  document.addEventListener('fullscreenchange',fullscreenChange)
  wrap.addEventListener('toggle',e=>{
   if(e.target===wrap&&floating&&e.newState==='closed'){floating=false;wrap.removeAttribute('popover');sync()}
  })
  function escape(e){
   if(e.key==='Escape'&&expanded()){e.preventDefault();e.stopImmediatePropagation();shrink()}
  }
  document.addEventListener('keydown',escape,true)
  expand.onclick=async()=>{
   if(expanded())return shrink()
   try{
    if(wrap.requestFullscreen&&document.fullscreenEnabled!==false){
     await wrap.requestFullscreen()
     if(destroyed||wrap.hidden)return shrink()
    }else{
     wrap.setAttribute('popover','auto');wrap.showPopover();floating=true
    }
    sync()
   }catch{wrap.removeAttribute('popover');feedback('Agrandissement indisponible')}
  }
  function close(){
   if(expanded())shrink()
   wrap.hidden=true;current=null
   frame.replaceChildren();feedback('')
  }
  wrap.querySelector('#sl-viewer-close').onclick=()=>{close();trigger.focus()}
  function show(row){
   if(!row?.image)return close()
   if(current===row)return
   current=row;wrap.hidden=false
   expand.hidden=!(wrap.requestFullscreen&&document.fullscreenEnabled!==false)&&!(wrap.showPopover&&wrap.hidePopover)
   const image=document.createElement('img')
   image.alt=row.name;image.referrerPolicy='no-referrer';image.style.cssText='width:100%;height:100%;display:block'
   image.onerror=()=>{if(current===row&&frame.firstElementChild===image)feedback('Aperçu indisponible')}
   wrap.querySelector('small').textContent=row.credit||''
   feedback('');frame.replaceChildren(image);fit(mode);resize()
   image.src=row.image
  }
  function destroy(){
   if(destroyed)return
   destroyed=true;close()
   window.removeEventListener('resize',resize)
   document.removeEventListener('fullscreenchange',fullscreenChange)
   document.removeEventListener('keydown',escape,true)
   observer.disconnect();wrap.remove();error.remove()
  }
  const observer=new MutationObserver(()=>{if(!wrap.isConnected)destroy()})
  observer.observe(document.body,{childList:true,subtree:true})
  return {show,close,destroy,wrap}
 }
 window.atlasStreetViewer=streetViewer
 let viewer
 let pending
 window.atlasImagery=()=>{
  pending?.abort()
  viewer?.destroy()
  const p=selected&&valid(selected.lat,selected.lon)?selected:{lat,lon,name:'Centre de la carte'}
  const el=panel('imagery','Imagerie de terrain','<div class="tile"><strong>'+esc(p.name)+'</strong><p>'+p.lat.toFixed(4)+'°, '+p.lon.toFixed(4)+'°</p><p>La recherche de rue transmet la zone à Panoramax. Les photos sont datées. Le catalogue des caméras indique des emplacements, sans garantie de diffusion.</p></div><div class="row"><button data-view="photo">Photos de rue</button><button data-view="camera">Caméras</button></div><p role="status">Choisis une source.</p><div data-results></div>')
  const body=el.querySelector('.body'),status=body.querySelector('[role=status]'),out=body.querySelector('[data-results]')
  body.hidden=false
  const holder=document.createElement('div')
  out.before(holder)
  const view=viewer=streetViewer(holder,body.querySelector('[data-view=photo]'))
  let rows=[],n=0
  function draw(){
   const r=rows[n]
   out.innerHTML='<article class="tile"><small>'+(n+1)+' / '+rows.length+' · '+r.km.toFixed(2)+' km</small><h3>'+esc(r.name)+'</h3>'+
    '<p>'+esc([r.source,r.credit].filter(Boolean).join(' · '))+'</p>'+
    (r.url?'<a style="color:var(--mint)" target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">Consulter la source ↗</a>':'')+
    '<div class="row"><button data-view="prev" '+(!n?'disabled':'')+'>Précédent</button><button data-view="next" '+(n===rows.length-1?'disabled':'')+'>Suivant</button></div><button data-view="center">Localiser</button> <button data-view="study">Analyser ici</button></article>'
   view.show(r)
  }
  body.onclick=async e=>{
   const a=e.target.closest('button')?.dataset.view
   if(!a)return
   if(a==='center')return focus({...rows[n]},Math.max(zoom,14))
   if(a==='study')return window.atlasAnalyzeAt(rows[n])
   if(a==='prev'||a==='next'){n+=a==='prev'?-1:1;return draw()}
   pending?.abort()
   const job=pending=new AbortController(),photos=a==='photo'
   view.close();out.replaceChildren();status.textContent='Recherche en cours…'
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

