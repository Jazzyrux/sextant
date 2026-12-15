(()=>{
  'use strict'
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
  window.ATLAS_STARNET={mount}
})()
