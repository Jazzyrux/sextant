(()=>{
  'use strict';
  const str=value=>String(value??'');
  const escape=value=>str(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=value=>str(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const stamp=value=>value&&Number.isFinite(+new Date(value))?new Date(value).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'date inconnue';
  const labels={pending:'À livrer',prepared:'Fiche disponible',delivered:'Livraison enregistrée',draft:'Brouillon',archive:'Archive locale'};
  const options=entries=>Object.entries(entries).map(([id,label])=>`<option value="${escape(id)}">${escape(label)}</option>`).join('');
  const plural=(count,label)=>count+' '+label+(count>1?'s':'');
  function readLocal(){
    const db=JSON.parse(localStorage.getItem('atlas.coordination.1')||'{"missions":[],"tasks":[]}');
    if(!Array.isArray(db?.missions)||!Array.isArray(db.tasks))throw Error('Registre illisible');
    const tasks=new Map();
    for(const t of db.tasks){
      if(!t?.mid)continue;
      if(!tasks.has(t.mid))tasks.set(t.mid,[]);
      tasks.get(t.mid).push(t);
    }
    return db.missions.filter(m=>m&&typeof m.id==='string'&&m.id).map(m=>({...m,tasks:tasks.get(m.id)||[]}));
  }
  function describe(m,t,index){
    const r=t.receipt;
    const receipt=m.remote&&r?.verified===true&&r.runId&&/^[a-f0-9]{64}$/.test(r.deliverable?.sha256)?r:null;
    const state=m.remote?(t.proof?'delivered':receipt?'prepared':'pending'):(t.proof||m.proof?'archive':'draft');
    const due=t.date||m.due;
    const limit=Date.parse(due+'T23:59:59.999Z');
    const late=m.remote&&!t.proof&&limit<Date.now();
    const search=norm([m.title,m.id,m.account,t.id,t.human,t.role,t.goal,receipt?.agentId,receipt?.runId,t.deliveredBy].join(' '));
    return {m,t,index,receipt,state,due,late,search};
  }
  function card({t,m,receipt,state,due,late,index}){
    const tag=late?'#ffb992':state==='delivered'?'#bbed91':'#90dbec';
    const head=receipt?`<details><summary>Fiche Starnet · ${stamp(receipt.completedAt)}</summary>
      <p>Agent · ${escape(receipt.agentId)}<br>Exécution · ${escape(receipt.runId)}</p>
      <small>SHA-256 · ${escape(receipt.deliverable.sha256)}</small></details>`:'';
    const delivery=t.proof?`<details><summary>${m.remote?'Dépôt fournisseur':'Référence locale'} · ${stamp(t.deliveredAt)}</summary>
      <p>${escape(t.deliveredBy||'Auteur inconnu')}</p><small>${escape(t.proof)}</small></details>`:'';
    return `<article class="tile" style="border-left:3px solid ${tag};overflow-wrap:anywhere">
      <small style="color:${tag}">${labels[state]}${late?' · En retard':''}</small>
      <p><strong>${escape(t.goal||'Mandat sans titre')}</strong></p>
      <small>${escape(t.human||'Responsable à préciser')} · ${escape(t.role||'Équipe à préciser')}</small>
      <p>Échéance · ${escape(due||'À préciser')}</p>
      ${head}${delivery}
      <small>${m.remote?(m.refreshed?'Lu sur le serveur · ':'Copie locale · ')+stamp(m.refreshed||m.synced):'Sur cet appareil'}</small>
      <div><button type="button" data-mission="${index}">${escape(m.title||m.id)}</button></div>
    </article>`;
  }
  window.atlasWorkQueue=()=>{
    const section=panel('workqueue','Travaux Starnet',`
      <div style="display:grid;gap:9px">
        <strong data-totals aria-live="polite"></strong>
        <small>Une fiche prépare le travail. Seul le dépôt fournisseur compte comme livraison.</small>
        <input type="search" aria-label="Rechercher un mandat" placeholder="Mission, responsable, agent ou exécution">
        <div class="two"><select aria-label="Filtrer les travaux" data-filter>${options({all:'Tous les états',late:'En retard',...labels})}</select>
        <select aria-label="Regrouper par" data-group>${options({mission:'Par mission',human:'Par responsable',state:'Par état',account:'Par compte'})}</select></div>
        <details><summary>Vérifier une mission sur le serveur</summary>
          <p>Lecture seule. La mise à jour reste dans ce panneau.</p>
          <select aria-label="Mission à actualiser" data-source></select>
          <button type="button" data-refresh>Actualiser la mission</button>
        </details>
        <small role="status"></small>
        <div data-results></div>
        <button type="button" data-more>Afficher la suite</button>
      </div>`);
    const body=section.querySelector('.body');
    body.hidden=false;
    const get=selector=>body.querySelector(selector);
    const mission=get('[data-source]'),refresh=get('[data-refresh]'),status=get('[role=status]');
    const query=get('input'),filter=get('[data-filter]'),group=get('[data-group]'),results=get('[data-results]'),more=get('[data-more]');
    let list=[],limit=30;
    try{list=readLocal()}catch{status.textContent='Lecture du registre local impossible. Aucune donnée modifiée.'}
    mission.innerHTML=list.map((m,index)=>m.remote?`<option value="${index}">${escape(m.title||m.id)}</option>`:'').join('');
    if(!mission.innerHTML){
      mission.innerHTML='<option>Aucune mission serveur</option>';
      mission.disabled=refresh.disabled=true;
    }
    function draw(){
      const terms=norm(query.value).split(/\s+/).filter(Boolean);
      const all=list.flatMap((m,i)=>m.tasks.filter(Boolean).map(t=>describe(m,t,i)));
      const rows=all.filter(r=>terms.every(term=>r.search.includes(term))&&
        (filter.value==='all'||filter.value===r.state||(filter.value==='late'&&r.late)));
      rows.sort((a,b)=>Number(b.late)-Number(a.late)||str(a.due||'9999').localeCompare(str(b.due||'9999')));
      get('[data-totals]').textContent=plural(rows.length,'mandat')+' · '+rows.filter(r=>r.late).length+' en retard · '+plural(rows.filter(r=>r.receipt).length,'fiche');
      const groups=new Map();
      for(const r of rows.slice(0,limit)){
        const key=({mission:r.index,human:r.t.human,state:labels[r.state],account:r.m.account})[group.value]??'Non renseigné';
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(r);
      }
      results.innerHTML=Array.from(groups,([key,items])=>`<h3>${escape(group.value==='mission'?items[0].m.title||items[0].m.id:key)}</h3>${items.map(card).join('')}`).join('')||
        (all.length?'<p>Aucun mandat pour ce filtre.</p>':'<p>Ajoute un mandat dans Missions pour commencer.</p>');
      more.hidden=rows.length<=limit;
    }
    query.oninput=group.onchange=filter.onchange=()=>{limit=30;draw()};
    more.onclick=()=>{limit+=30;draw()};
    results.onclick=e=>{
      const item=e.target.closest('[data-mission]');
      if(!item)return;
      const id=list[Number(item.dataset.mission)]?.id;
      if(id&&typeof window.atlasOpenMission==='function')window.atlasOpenMission(id);
      else status.textContent='Ouvre le dossier depuis Missions.';
    };
    refresh.onclick=async()=>{
      if(refresh.disabled)return;
      const i=Number(mission.value),m=list[i];
      if(!m?.remote)return;
      refresh.disabled=mission.disabled=true;
      status.textContent='Lecture du dossier…';
      try{
        const {mission:remote}=await window.atlasRequest('/api/atlas/missions?id='+encodeURIComponent(m.id));
        if(!remote||remote.id!==m.id||!Array.isArray(remote.tasks))throw Error('Mission invalide');
        list[i]={...remote,remote:true,refreshed:Date.now()};
        status.textContent='Dossier actualisé · '+stamp(list[i].refreshed);
        draw();
      }catch{
        status.textContent='Actualisation impossible. Les données affichées restent celles de la dernière lecture.';
      }finally{refresh.disabled=mission.disabled=false}
    };
    draw();
  };
})();
