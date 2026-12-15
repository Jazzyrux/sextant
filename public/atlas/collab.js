(()=>{
  'use strict'
  const labels={comment:'Message',opinion:'Avis',decision:'Décision du mandant',yes:'Favorable',revise:'À revoir',no:'Défavorable'}
  const endpoint='/api/atlas/collab'
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  function article(entry){
    return `<article class="tile" style="overflow-wrap:anywhere"><small>v${entry.revision} · ${escape(entry.author)} · ${entry.role==='owner'?'Mandant':'Fournisseur'} · ${new Date(entry.at).toLocaleString('fr-FR')}</small>
      <h3>${labels[entry.action]}${entry.verdict?' · '+labels[entry.verdict]:''}</h3>
      ${entry.replyTo?'<small>Réponse à la version '+entry.replyTo+'</small>':''}
      <p style="white-space:pre-wrap">${escape(entry.text)}</p></article>`
  }
  window.atlasCollab=(id='')=>{
    let dossiers=[]
    try{dossiers=JSON.parse(localStorage.getItem('atlas.coordination.1'))?.missions.filter(m=>m.remote)||[]}catch{}
    const el=panel('collab','Discussion de mission',`<section id="atlasCollab">
      <form data-load><label>Identifiant de mission<input required name="mission" value="${escape(id)}" list="atlasRemoteIds" autocomplete="off"></label>
      <datalist id="atlasRemoteIds">${dossiers.map(m=>`<option value="${escape(m.id)}">${escape(m.title)}</option>`).join('')}</datalist>
      <button>Ouvrir ou actualiser</button></form>
      <p role="status"></p><div data-thread></div></section>`)
    const root=el.querySelector('#atlasCollab'),load=root.querySelector('[data-load]'),field=load.elements.mission
    const status=root.querySelector('[role=status]'),thread=root.querySelector('[data-thread]')
    let busy=false,activeId=null
    function render(data,draft){
      const {id,title,version,entries,before,closed,owner}=data
      activeId=id
      thread.innerHTML=`<h2>${escape(title)}</h2><small>Version ${version} · ${owner?'Mandant':'Fournisseur'}</small>
        ${closed?'<p>Mission clôturée · lecture seule</p>':version>0&&entries[0]?.revision!==version?'<p>Historique · actualise pour contribuer.</p>':`
        <p>Visible par le mandant et tous les fournisseurs de cette mission. Une décision ne confirme aucune prestation.</p>
        <form data-write>
        <label>Contribution<select name="action"><option value="comment">Message</option><option value="opinion">Avis</option>${owner?'<option value="decision">Décision du mandant</option>':''}</select></label>
        <label hidden>Position<select name="verdict"><option value="">Choisir</option><option value="yes">Favorable</option><option value="revise">À revoir</option><option value="no">Défavorable</option></select></label>
        <label>Réponse à la version (facultatif)<input type="number" name="replyTo" min="1" max="${version}"></label>
        <textarea name="text" aria-label="Message" maxlength="2000" rows="4" required style="width:100%;background:#112133;color:inherit;padding:8px" placeholder="Motif, point à éclaircir ou prochaine étape"></textarea>
        <button>Publier dans la mission</button></form>`}
        <h3>Contributions</h3>${entries.map(article).join('')||'<p>Pas encore de contribution.</p>'}
        ${before?'<button data-more>Voir les précédentes</button>':''}`
      const form=thread.querySelector('[data-write]')
      if(form){
        const fields=form.elements
        if(draft){
          for(const k of ['action','text','verdict','replyTo'])if(draft[k]!=null)fields[k].value=draft[k]
          if(!fields.action.value)fields.action.value='comment'
        }
        fields.action.onchange=()=>{
          const needed=fields.action.value!=='comment'
          fields.verdict.parentElement.hidden=!needed
          fields.verdict.required=needed
        }
        fields.action.onchange()
        form.onsubmit=e=>{
          e.preventDefault()
          const values=Object.fromEntries(new FormData(form))
          if(!values.text.trim()){status.textContent='Saisis un message.';return}
          send({...values,replyTo:values.replyTo?Number(values.replyTo):null,id,version})
        }
      }
      const more=thread.querySelector('[data-more]')
      if(more)more.onclick=()=>send({action:'get',id,before})
    }
    async function send(body){
      if(busy)return
      const previous=thread.querySelector('[data-write]')
      const draft=previous&&body.action==='get'&&activeId===body.id?Object.fromEntries(new FormData(previous)):null
      if(draft?.text.trim()&&body.before){status.textContent='Conserve ton texte avant de changer de page.';return}
      if(activeId!==body.id){thread.innerHTML='';activeId=null}
      busy=true;status.textContent='Synchronisation…'
      root.querySelectorAll('button,input,textarea,select').forEach(n=>n.disabled=true)
      try{
        const result=await window.atlasRequest(endpoint,body)
        if(result?.id!==body.id||!Array.isArray(result.entries))throw Error('Réponse de mission invalide')
        render(result,draft)
        status.textContent=body.action==='get'?(draft?.text?'Texte conservé. Vérifie les nouvelles contributions.':'Discussion actualisée.'):'Contribution publiée.'
      }catch(error){
        status.textContent=error.message||'Service indisponible'
      }finally{
        busy=false
        root.querySelectorAll('button,input,textarea,select').forEach(n=>n.disabled=false)
      }
    }
    load.onsubmit=e=>{e.preventDefault();send({action:'get',id:field.value.trim()})}
    field.oninput=()=>{if(activeId!==field.value.trim()){thread.innerHTML='';activeId=null;status.textContent=''}}
    if(id)send({action:'get',id})
  }
})()
