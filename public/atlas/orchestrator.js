(()=>{
  'use strict';
  const key='atlas.orchestration.v1';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const amount=n=>(n/100).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' AUD';
  const cents=value=>{
    const n=Number(value);
    return value!==null&&String(value).trim()&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<1e-5?Math.round(n*100):NaN;
  };
  const validReceipt=task=>task.receipt?.verified===true&&!!task.receipt.runId&&/^[a-f0-9]{64}$/.test(task.receipt.deliverable?.sha256);
  const cutoff=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)?Date.parse(d+'T23:59:59.999Z'):NaN;
  function schedule(m,plan,now=Date.now()){
    const configs=new Map(plan.map(p=>[p.id,p]));
    const nodes=m.tasks.map(task=>{
      const config=configs.get(task.id)||{};
      const received=validReceipt(task);
      return {task,agent:received?task.receipt.agentId:config.agent||'',deps:Array.isArray(config.deps)?config.deps:[],
        cost:cents(config.cost),priority:Number(config.priority)||2,received,done:received||!!task.proof};
    });
    const byId=new Map(nodes.map(n=>[n.task.id,n]));
    const resources=m.items.reduce((sum,i)=>sum+cents(i.cost),0);
    const maximum=cents(m.budget)-resources;
    const allocated=nodes.reduce((sum,n)=>sum+(n.received&&Number.isFinite(n.cost)?n.cost:0),0);
    const unknown=nodes.some(n=>n.received&&!Number.isFinite(n.cost));
    const budgetOk=Number.isSafeInteger(maximum)&&!unknown;
    let remaining=maximum-allocated;
    const sorted=[],pending=new Set(nodes);
    const compare=(a,b)=>a.priority-b.priority||String(a.task.date).localeCompare(String(b.task.date))||String(a.task.id).localeCompare(String(b.task.id));
    while(pending.size){
      const options=Array.from(pending).filter(n=>n.done||n.deps.every(id=>!pending.has(byId.get(id)))).sort(compare);
      if(!options.length)break;
      const n=options[0];pending.delete(n);sorted.push(n);
      const task=n.task;
      if(task.proof)n.reason='Livraison enregistrée';
      else if(n.received)n.reason='Fiche vérifiée · livraison attendue';
      else if(m.proof)n.reason='Mission clôturée';
      else if(n.deps.some(id=>!byId.has(id)))n.reason='Prérequis introuvable';
      else if(![m.due,task.date].every(d=>cutoff(d)>=now))n.reason='Échéance dépassée ou invalide';
      else if(!task.stop||!task.goal)n.reason='Mandat incomplet';
      else if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(n.agent))n.reason='Agent à préciser';
      else if(!Number.isFinite(n.cost))n.reason='Estimation à préciser';
      else if(!budgetOk)n.reason='Budget à rapprocher';
      else if(n.deps.some(id=>!byId.get(id).done))n.reason='Prérequis en attente';
      else if(n.cost>remaining)n.reason='Hors enveloppe';
      else{n.ready=true;n.reason='Admissible';remaining-=n.cost}
    }
    for(const node of pending){node.reason='Cycle de dépendances ou branche bloquée';sorted.push(node)}
    return {nodes:sorted,maximum,remaining,allocated,budgetOk,next:sorted.find(n=>n.ready)};
  }
  function local(){
    const db=JSON.parse(localStorage.getItem('atlas.coordination.1')||'{}');
    return (db.missions||[]).filter(m=>m.remote&&m.id).map(m=>({...m,tasks:(db.tasks||[]).filter(t=>t.mid===m.id&&t.id)}));
  }
  function readPlan(id){
    try{const value=JSON.parse(localStorage.getItem(key+':'+id)||'[]');if(Array.isArray(value))return value.filter(p=>p?.id)}catch{}
    return [];
  }
  window.atlasOrchestrator=(missionId)=>{
    const pane=panel('orchestrator','Ordonnancement Starnet',`
      <h2>Plan des mandats</h2>
      <p>Ordonne les fiches préparatoires. Une fiche ne remplace pas la livraison du fournisseur.</p>
      <label>Mission synchronisée<select data-pick></select></label>
      <div class="row"><button data-sync>Relire les reçus</button><button data-open>Ouvrir la mission</button></div>
      <div data-sharing hidden>
        <small data-version></small>
        <div class="row"><button data-fetch>Consulter le plan serveur</button><button data-publish>Publier le plan</button></div>
        <p><small>Configure chaque mandat ouvert. Le plafond inclut les ressources et toutes les fiches, même en attente.</small></p>
        <div data-compare></div>
      </div>
      <p role="status"></p>
      <div data-estimate></div><div data-run></div><div data-list></div>`);
    const body=pane.querySelector('.body');body.hidden=false;
    const get=s=>body.querySelector(s);
    const pick=get('[data-pick]'),sync=get('[data-sync]'),status=get('[role=status]'),list=get('[data-list]'),run=get('[data-run]'),open=get('[data-open]');
    let missions;
    try{missions=local()}catch{status.textContent='Registre local illisible. Aucun mandat modifié.';return}
    pick.innerHTML=missions.map((m,i)=>`<option value="${i}">${esc(m.title||m.id)}</option>`).join('');
    if(!missions.length){
      pick.disabled=sync.disabled=true;
      status.textContent='Enregistre une mission avec ses mandats pour préparer le plan.';
      open.textContent='Ouvrir le cockpit';open.onclick=()=>window.atlasOperations?.();return;
    }
    let m,plan,verified=false,model,revision=0;
    const sharing=get('[data-sharing]'),fetchPlan=get('[data-fetch]'),publish=get('[data-publish]'),compare=get('[data-compare]');
    let baseVersion=0,conflict=false;
    sharing.hidden=false;
    function remember(){
      try{
        localStorage.setItem(key+':'+m.id,JSON.stringify(plan));
        localStorage.setItem(key+':'+m.id+':base',String(baseVersion));
      }catch{status.textContent+=' Copie locale indisponible.'}
    }
    async function transfer(action){
      if(sync.disabled)return;
      const id=m.id,start=++revision;
      const request={action,missionId:id};
      if(action==='save'){
        request.version=baseVersion;
        request.steps=plan.map(p=>({...p,cost:cents(p.cost)/100}));
      }
      verified=false;
      pick.disabled=sync.disabled=fetchPlan.disabled=publish.disabled=list.inert=true;
      compare.innerHTML=run.innerHTML='';
      status.textContent='Échange avec le registre…';
      try{
        const {plan:snapshot}=await window.atlasRequest('/api/atlas/plans',request);
        if(start!==revision||!pick.isConnected)return;
        if(snapshot?.missionId!==id||!Array.isArray(snapshot.steps)||!Number.isSafeInteger(snapshot.version))throw Error('Réponse de plan invalide.');
        if(action==='save'){
          baseVersion=snapshot.version;plan=snapshot.steps;conflict=false;remember();
          status.textContent='Version '+baseVersion+' publiée. Relis les reçus avant de continuer.';
        }else if(!snapshot.version){
          status.textContent='Aucune version serveur. Ton plan local est conservé.';
        }else{
          conflict=baseVersion!==snapshot.version;
          status.textContent=conflict?'Autre version disponible. Ton plan reste local jusqu’à ton choix.':'Plan serveur consulté. Aucune modification locale.';
          const label=id=>m.tasks.find(t=>t.id===id)?.goal||id;
          compare.innerHTML=`<section class="tile"><strong>Version ${snapshot.version} · ${esc(new Date(snapshot.updatedAt).toLocaleString('fr-FR'))}</strong>
            ${snapshot.steps.map(step=>`<p>${esc(label(step.id))} · ${esc(step.agent)} · ${amount(cents(step.cost))}<br><small>Priorité ${esc(step.priority)} · Prérequis · ${esc(step.deps.map(label).join(', ')||'aucun')}</small></p>`).join('')}
            <button data-accept>Remplacer le plan local par cette version</button></section>`;
          compare.querySelector('[data-accept]').onclick=()=>{
            if(m.id!==id||sync.disabled)return;
            plan=snapshot.steps;baseVersion=snapshot.version;conflict=false;verified=false;revision++;
            compare.innerHTML='';status.textContent='Version '+baseVersion+' chargée. Relis les reçus avant de continuer.';
            remember();draw();
          };
        }
      }catch(error){
        status.textContent=(error.message||'Serveur indisponible')+' Le plan local est conservé.';
        if(/conflit/i.test(error.message))conflict=true;
      }finally{
        if(start===revision&&pick.isConnected){
          pick.disabled=sync.disabled=fetchPlan.disabled=list.inert=false;
          draw();
        }
      }
    }
    fetchPlan.onclick=()=>transfer('get');
    publish.onclick=()=>transfer('save');
    function draw(){
      get('[data-version]').textContent=(baseVersion?'Version de départ '+baseVersion:'Plan local')+(conflict?' · Conflit à résoudre':'');
      publish.disabled=conflict||!!m.proof||!plan.length;
      model=schedule(m,plan);
      const {maximum,remaining,allocated,nodes,budgetOk,next}=model;
      run.innerHTML='';
      get('[data-estimate]').innerHTML=`<div class="tile">
        <strong>${nodes.filter(n=>n.done).length} / ${nodes.length} étapes couvertes</strong>
        <p>${verified?'Dernière lecture serveur':'Aperçu de la copie locale'}</p>
        ${budgetOk?`Après ressources · ${amount(maximum)}<br>Fiches déjà produites · ${amount(allocated)}<br>Solde après étapes admissibles · ${amount(remaining)}`:'Estime les fiches déjà produites pour calculer le solde.'}
        <p><small>Estimations locales en AUD. Le fournisseur peut facturer un montant différent. Les étapes bloquées ne réservent aucun budget.</small></p>
      </div>`;
      const canRun=next&&!conflict&&verified&&m.tasks.every(t=>Object.hasOwn(t,'receipt'));
      if(next)run.innerHTML=`<p><strong>Prochaine fiche · ${esc(next.task.goal)}</strong></p><button data-prepare ${canRun?'':'disabled'}>Préparer la demande</button><small>${canRun?' Une confirmation explicite sera nécessaire.':' Relis les reçus avec le compte propriétaire.'}</small>`;
      if(canRun)get('[data-prepare]').onclick=()=>{
        if(!window.ATLAS_STARNET?.mount){status.textContent='Service Starnet indisponible.';return}
        const id=m.id,version=revision;
        window.ATLAS_STARNET.mount(run,m,next.task,async()=>{
          if(version!==revision||id!==m.id||!pick.isConnected)return;
          await refresh();
        });
        const agent=run.querySelector('[name=agentId]');
        if(agent){agent.value=next.agent;agent.readOnly=true}
        const details=run.querySelector('details');if(details)details.open=true;
      };
      list.innerHTML=nodes.map((n,i)=>{
        const {task:t}=n;
        const deps=nodes.map((other,j)=>other===n?'':`<label style="display:block"><input type="checkbox" data-dep="${j}" ${n.deps.includes(other.task.id)?'checked':''}> ${esc(other.task.goal)}</label>`).join('');
        const fields=`<label>Agent<input data-agent maxlength="120" value="${esc(n.agent)}" ${n.done?'readonly':''}></label>
          <label>Estimation en AUD<input data-cost type="number" min="0" step="0.01" value="${Number.isFinite(n.cost)?n.cost/100:''}"></label>
          ${n.done?'':`<label>Priorité<select data-priority>${['Haute','Normale','Basse'].map((p,k)=>`<option value="${k+1}" ${n.priority===k+1?'selected':''}>${p}</option>`).join('')}</select></label>
          ${deps?`<fieldset><legend>Prérequis</legend>${deps}</fieldset>`:''}`}
          <button data-save="${i}">Enregistrer et recalculer</button>`;
        return `<article class="tile" style="overflow-wrap:anywhere"><small>${esc(t.date)} · ${esc(t.human)}</small>
          <p><strong>${i+1}. ${esc(t.goal)}</strong></p>
          <p>${esc(n.agent||t.role)} · ${n.reason}</p>
          ${n.received?`<small>Exécution ${esc(t.receipt.runId)}</small>`:''}
          ${!t.proof||n.received?`<details><summary>Paramètres du plan</summary>${fields}</details>`:''}</article>`;
      }).join('')||'<p>Cette mission ne contient aucun mandat.</p>';
    }
    list.onclick=e=>{
      const target=e.target.closest('[data-save]');if(!target)return;
      const node=model.nodes[Number(target.dataset.save)],card=target.closest('article');
      const price=card.querySelector('[data-cost]');
      if(!Number.isFinite(cents(price.value))){status.textContent='Renseigne une estimation positive ou nulle à deux décimales.';return}
      const value={id:node.task.id,agent:card.querySelector('[data-agent]').value.trim(),cost:price.value,
        priority:Number(card.querySelector('[data-priority]')?.value||2),
        deps:Array.from(card.querySelectorAll('[data-dep]:checked'),box=>model.nodes[Number(box.dataset.dep)].task.id)};
      plan=[...plan.filter(p=>p.id!==value.id),value];
      revision++;verified=false;compare.innerHTML='';
      try{localStorage.setItem(key+':'+m.id,JSON.stringify(plan));status.textContent='Plan enregistré sur cet appareil. Relis les reçus avant de continuer.'}
      catch{status.textContent='Stockage indisponible. Plan conservé dans ce panneau uniquement.'}
      draw();
    };
    async function refresh(){
      if(sync.disabled)return;
      const id=m.id,start=++revision;
      verified=false;pick.disabled=sync.disabled=true;run.innerHTML='';list.inert=true;
      status.textContent='Lecture des mandats…';
      try{
        const {mission}=await window.atlasRequest('/api/atlas/missions?id='+encodeURIComponent(id));
        if(start!==revision||!pick.isConnected)return;
        if(mission?.id!==id||!Array.isArray(mission.tasks)||!Array.isArray(mission.items))throw Error();
        m={...mission,remote:true};verified=true;
        status.textContent='Mandats relus. Aucun calcul lancé.';
      }catch{status.textContent='Lecture impossible. Les demandes restent bloquées.'}
      finally{pick.disabled=sync.disabled=list.inert=false;if(start===revision&&pick.isConnected)draw()}
    }
    pick.onchange=()=>{
      m=missions[Number(pick.value)];plan=readPlan(m.id);verified=false;revision++;
      baseVersion=0;conflict=false;compare.innerHTML='';
      try{baseVersion=Number(localStorage.getItem(key+':'+m.id+':base'))||0}catch{}
      status.textContent='Plan local · aucune demande automatique.';draw();
    };
    open.onclick=()=>window.atlasOpenMission?.(m.id);
    sync.onclick=refresh;
    if(missionId){const at=missions.findIndex(x=>x.id===missionId);if(at<0){status.textContent="Synchronise d’abord cette mission et ses mandats.";pick.disabled=sync.disabled=open.disabled=true;return}pick.value=String(at)}
    pick.onchange();
  };
})();
