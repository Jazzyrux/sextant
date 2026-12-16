(()=>{
  'use strict'
  const MAP_URL='/api/starnet/map'
  let mapRequest=null

  function mount(element,mission,task,onVerified){
    if(!element||!task?.id||!mission?.id||task.proof||mission.proof)return
    element.innerHTML=`<details><summary>Fiche préparatoire Starnet</summary>
      <p>Le modèle reçoit l’objectif, la condition d’arrêt, les identifiants et l’échéance. La fiche ne confirme aucune prestation.</p>
      <form>
        <label>Identifiant de l’agent<input name="agentId" required maxlength="120" placeholder="Identifiant du registre"></label>
        <label>Modèle facultatif<input name="model" maxlength="120" placeholder="Par défaut sur le serveur"></label>
        <label><input type="checkbox" required> Autoriser un calcul potentiellement facturé pour ce mandat.</label>
        <button type="submit">Demander ou retrouver la fiche</button>
      </form><output aria-live="polite"></output></details>`
    const form=element.querySelector('form'),status=element.querySelector('output')
    const submit=form.querySelector('button')
    form.onsubmit=async event=>{
      event.stopPropagation()
      event.preventDefault()
      if(submit.disabled)return
      if(typeof window.atlasRequest!=='function'){status.textContent='Connexion au serveur requise.';return}
      submit.disabled=true
      status.textContent='Vérification du mandat…'
      try{
        const receipt=await window.atlasRequest('/api/starnet/mandate',{
          missionId:mission.id,taskId:task.id,confirm:true,
          agentId:form.elements.agentId.value.trim(),model:form.elements.model.value.trim()
        })
        if(receipt?.missionId!==mission.id||receipt?.taskId!==task.id||
          !receipt.runId||!/^[a-f0-9]{64}$/.test(receipt.deliverable?.sha256))throw Error('Preuve non vérifiable.')
        status.textContent='Fiche vérifiée · '+receipt.runId+' · SHA-256 '+receipt.deliverable.sha256
        form.hidden=true
        await onVerified?.(receipt)
      }catch(error){status.textContent=error.message||'Serveur indisponible.'}
      finally{submit.disabled=false}
    }
  }

  // One quiet status line in the existing HUD: loading, then hidden on success.
  // A failed map request stays written in the HUD instead of only in the console.
  function setStatus(state,message){
    try{
      if(document?.documentElement?.dataset)document.documentElement.dataset.starnetState=state
      const el=document.getElementById?.('starnetStatus')
      if(!el)return
      el.hidden=!message
      el.textContent=message||''
      if(el.dataset)el.dataset.state=state
    }catch{/* statut purement informatif */}
  }

  // StarNet points on the globe: offices, register carriers, real entities and
  // reference cities. Each point carries its own position basis, so the place
  // sheet can state a derived position instead of hiding it.
  async function loadMap(){
    if(mapRequest)return mapRequest
    if(!window.ATLAS_LIVE?.setExternal)return null
    setStatus('loading','StarNet · chargement de la carte…')
    mapRequest=(async()=>{
      const response=await fetch(MAP_URL,{headers:{Accept:'application/json'},credentials:'same-origin'})
      if(!response.ok)throw Error('StarNet carte HTTP '+response.status)
      const payload=await response.json()
      const points=Array.isArray(payload?.points)?payload.points:[]
      const layer=payload?.layer||{}
      window.ATLAS_LIVE.setExternal(layer.id||'starnet',points,{
        label:layer.label||'StarNet',
        color:layer.color||'#8ff0d0',
        alpha:Number.isFinite(Number(layer.alpha))?Number(layer.alpha):0.95,
        sourceUrl:MAP_URL
      })
      window.ATLAS_STARNET.payload=payload
      setStatus('ready','')
      return payload
    })()
    try{return await mapRequest}catch(error){
      mapRequest=null
      setStatus('error','StarNet indisponible · '+(error?.message||'erreur réseau'))
      console.warn('[starnet] carte indisponible',error?.message||error)
      return null
    }
  }

  // infocards.js loads after this file. Its warning box already knows how to
  // show a derived position; we add the explicit "position estimée" line with
  // the basis and the note from the point attributes.
  function enhanceEstimated(el,point){
    if(!el||typeof el.querySelector!=='function')return
    const attributes=point?.attributes||point?.properties||{}
    if(attributes.positionEstimated!==true)return
    const basis=attributes.positionBasis?String(attributes.positionBasis):''
    const note=attributes.positionNote?String(attributes.positionNote):''
    const text='Position estimée'+(basis?' ('+basis+')':'')+(note?' : '+note:'')
    const article=el.querySelector('.atlas-infocard')||el
    const warning=typeof article.querySelector==='function'?article.querySelector('.ic-warning'):null
    if(warning){
      warning.textContent=warning.textContent?warning.textContent+' '+text:text
      return
    }
    const documentRef=el.ownerDocument||article.ownerDocument
    if(typeof documentRef?.createElement!=='function')return
    const node=documentRef.createElement('p')
    node.className='ic-warning'
    node.textContent=text
    const hero=typeof article.querySelector==='function'?article.querySelector('.ic-hero'):null
    if(hero&&typeof hero.after==='function')hero.after(node)
    else if(typeof article.insertBefore==='function')article.insertBefore(node,article.firstChild||null)
  }

  function installInfoCardWarning(){
    const original=window.atlasInfoCard
    if(typeof original!=='function')return false
    if(original.__starnetEstimatedWarning)return true
    const wrapped=function(point){
      const el=original.apply(this,arguments)
      try{enhanceEstimated(el,point)}catch(error){console.warn('[starnet] fiche',error)}
      return el
    }
    wrapped.__starnetEstimatedWarning=true
    window.atlasInfoCard=wrapped
    return true
  }

  function boot(){
    installInfoCardWarning()
    loadMap()
  }

  if(typeof document!=='undefined'){
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true})
    else boot()
  }

  window.ATLAS_STARNET={mount,map:loadMap,refreshCard:installInfoCardWarning}
})()
