(()=>{
  'use strict';
  const kinds={vessel:'Navire',crew:'Équipage',other:'Autre'};
  const opts=Object.entries(kinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
  const money=new Intl.NumberFormat('fr-AU',{style:'currency',currency:'AUD'});
  const time=d=>new Date(d).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'});
  const drafts=()=>{
    try{return JSON.parse(localStorage.getItem('atlas.coordination.1')).missions.filter(m=>!m.remote&&!m.proof&&m.start&&m.end)}
    catch{return []}
  };
  const input=(name,label,type='text',attrs='')=>`<label>${label}<input name="${name}" type="${type}" maxlength="160" ${attrs}></label>`;
  const dates=required=>input('start','Début local','datetime-local',required)+input('end','Fin locale','datetime-local',required);
  const call=body=>window.atlasRequest('/api/atlas/market',body);
  function values(form){
    const data=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
    for(const k of ['start','end'])if(data[k])data[k]=new Date(data[k]).toISOString();
    for(const k of ['capacity','cost'])if(data[k])data[k]=Number(data[k]);else delete data[k];
    return data;
  }
  window.atlasMarket=(missionId)=>{
    const el=panel('market','Marché des ressources',`
      <h2>Offres disponibles</h2><p>Prix en AUD pour le créneau. Ajouter une offre ne réserve rien. Le fournisseur doit encore confirmer.</p>
      <details ${missionId?'open':''}><summary>Composer une sortie nautique</summary>
      <form data-compose>
        <label>Mission<select required name="missionId"></select></label>
        <p data-summary></p>
        ${input('zone','Zone exacte des offres','text','required placeholder="Ex. Port de Melbourne"')}
        <small>Le libellé exact de la zone est requis. Seules les ressources avec une offre publiée peuvent être vérifiées.</small>
        <button>Comparer les combinaisons</button>
      </form>
      <div data-bundles aria-live="polite"></div></details>
      <form data-search>
        ${input('q','Ressource ou fournisseur','search')}${input('zone','Zone desservie')}
        <div class="two"><label>Type<select name="kind"><option value="">Tous</option>${opts}</select></label>
        ${input('capacity','Places min.','number','min="0" step="1"')}</div>
        <details><summary>Créneau à couvrir</summary>${dates('')}</details>
        <div class="row"><button>Rechercher</button><button type="button" data-mine>Mes offres</button></div>
      </form>
      <details data-create><summary>Publier comme fournisseur</summary>
      <form data-publish>
        <label>Type<select name="kind">${opts}</select></label>
        ${input('name','Nom de la ressource','text','required')}
        ${input('assetId','Identifiant stable de la ressource','text','required')}
        ${input('provider','Nom du fournisseur','text','required')}
        ${input('zone','Zone desservie','text','required')}
        ${dates('required')}
        ${input('capacity','Places passagers','number','min="1" required')}
        ${input('cost','Prix total AUD','number','min="0" step="0.01" required')}
        <label>Lien public de l’offre<input name="source" type="url" maxlength="2048" required placeholder="https://…"></label>
        <small>Ton compte est identifié par le serveur. Les informations seront visibles par les membres autorisés.</small>
        <button>Publier l’offre</button>
      </form></details>
      <p role="status"></p><div data-list></div>`);
    const body=el.querySelector('.body');body.hidden=false;
    const q=s=>body.querySelector(s),list=q('[data-list]'),status=q('[role=status]'),search=q('[data-search]'),publish=q('[data-publish]');
    let filters={},page=null,busy=false;
    const message=s=>{status.textContent=s;status.scrollIntoView({block:'nearest'})};
    async function attempt(fn){
      if(busy)return;
      busy=true;body.setAttribute('aria-busy','true');
      status.textContent='Chargement…';
      try{await fn()}catch(e){message(e.message||'Demande interrompue')}
      finally{busy=false;body.removeAttribute('aria-busy')}
    }
    const composer=q('[data-compose]'),chooser=composer.elements.missionId,area=composer.elements.zone;
    const summary=q('[data-summary]'),results=q('[data-bundles]');
    let recommendations=[],snapshot='';
    const choices=drafts();
    chooser.innerHTML='<option value="">Choisir un brouillon</option>'+choices.map(m=>`<option value="${esc(m.id)}">${esc(m.title)} · ${time(m.start)}</option>`).join('');
    chooser.value=choices.some(m=>m.id===missionId)?missionId:'';
    const chosen=()=>drafts().find(m=>m.id===chooser.value);
    function reset(){
      snapshot='';recommendations=[];results.innerHTML='';
    }
    chooser.onchange=()=>{
      reset();
      const m=chosen();
      area.value=m?.items?.find(x=>x.zone)?.zone||'';
      summary.textContent=m?`${m.pax} passagers · ${money.format(m.budget)} · ${time(m.start)} – ${time(m.end)} · ${m.loc?.name||'Lieu à préciser'}`:
        choices.length?'Sélectionne une mission à compléter.':'Crée un brouillon dans Missions pour commencer.';
    };
    chooser.onchange();
    area.oninput=reset;
    function requestPlan(){
      const m=chosen();
      if(!m)throw Error('Brouillon introuvable. Rouvre le marché.');
      const {id,start,end,pax,owner,budget,items}=m;
      return {action:'compose',zone:area.value.trim(),mission:{id,start,end,pax,owner,budget,items}};
    }
    function displayPlans(result){
      recommendations=result.bundles;
      const labels={zone:'Hors zone',schedule:'Créneau non couvert',duplicate:'Déjà affectée ou même mandant',conflict:'Ressource réservée',budget:'Prix hors plafond'};
      const exclusions=Object.entries(result.rejected).filter(([,n])=>n>0).map(([k,n])=>labels[k]+' · '+n);
      results.innerHTML=`<h3>${recommendations.length} proposition(s) · ${esc(area.value.trim())}</h3>
        <small>Déjà au brouillon · ${money.format(result.existing)}. Les montants incluent les offres existantes. Une offre d’équipage au minimum, effectif à vérifier avant engagement.</small>
        ${result.partial?'<p>Recherche partielle. Le prix minimal n’est pas garanti.</p>':''}
        ${result.reasons.map(r=>`<p>${esc(r)}</p>`).join('')}
        ${recommendations.map((plan,i)=>`<article class="tile" style="overflow-wrap:anywhere">
          <h3>${money.format(plan.cost)} · ${plan.seats} places</h3>
          <small>Marge sur le plafond · ${money.format(plan.remaining)}</small>
          ${plan.offers.map(o=>`<p><strong>${esc(o.name)}</strong> · ${money.format(o.cost)}<br>
          ${kinds[o.kind]}${o.capacity?' · '+o.capacity+' places':''} · ${esc(o.provider)}<br>
          <a href="${esc(o.source)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Vérifier l’offre</a></p>`).join('')}
          <button type="button" data-bundle="${i}">Ajouter au brouillon</button>
        </article>`).join('')}
        ${exclusions.length?`<details><summary>Offres écartées</summary>${exclusions.map(x=>`<p>${esc(x)}</p>`).join('')}</details>`:''}`;
      results.scrollIntoView({block:'nearest'});
    }
    composer.onsubmit=e=>{
      e.preventDefault();
      attempt(async()=>{
        reset();
        const request=requestPlan(),fingerprint=JSON.stringify(request);
        const response=await call(request);
        if(!results.isConnected)return;
        if(fingerprint!==JSON.stringify(requestPlan()))return message('Le brouillon ou la zone a changé. Relance le calcul.');
        snapshot=fingerprint;
        displayPlans(response);
        status.textContent='Comparaison terminée. Aucune réservation effectuée.';
      });
    };
    async function addBundle(i){
      const request=requestPlan(),plan=recommendations[i],signature=snapshot;
      if(!plan||signature!==JSON.stringify(request))return message('Brouillon modifié. Relance le calcul.');
      const fresh=await call(request);
      if(!results.isConnected)return;
      if(signature!==snapshot||signature!==JSON.stringify(requestPlan()))return message('Sélection modifiée. Relance le calcul.');
      const match=fresh.bundles.find(candidate=>candidate.cost===plan.cost&&candidate.offers.length===plan.offers.length&&candidate.offers.every((o,j)=>o.id===plan.offers[j].id));
      if(!match){displayPlans(fresh);return message('Les disponibilités ont changé. Vérifie les nouvelles propositions.')}
      const ok=await window.atlasAddBundle(match.offers,request.mission.id);
      if(ok!==false)reset();
      message(ok===false?'Ajout refusé':'Offres ajoutées au brouillon. Aucun paiement ni réservation.');
    }
    function draw(){
      const {offers,total,offset,limit}=page;
      const mine=filters.mine;
      const choices=drafts().filter(m=>!missionId||m.id===missionId);
      list.innerHTML=(mine?'':choices.length?
        `<label>Brouillon à compléter<select data-draft>${choices.map(m=>`<option value="${esc(m.id)}">${esc(m.title)} · ${time(m.start)}</option>`).join('')}</select></label>`:
        '<p>Crée un brouillon dans Missions pour ajouter une offre.</p>')+
        offers.map((o,i)=>{
          const state=o.withdrawnAt?'Retirée':Date.parse(o.end)<=Date.now()?'Expirée':'Disponible';
          return `<article class="tile" style="overflow-wrap:anywhere"><small>${kinds[o.kind]} · ${esc(o.zone)} · ${state}</small>
          <h3>${esc(o.name)} · ${money.format(o.cost)}</h3>
          <p>${esc(o.provider)} · ${esc(o.providerId)}${o.capacity?' · '+o.capacity+' places':''}</p>
          <p>${time(o.start)} – ${time(o.end)}</p><small>Publiée le ${time(o.createdAt)}</small>
          <div class="row"><a href="${esc(o.source)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Offre source</a>
          ${state!=='Disponible'?'':mine?`<button data-remove="${i}">Retirer</button>`:choices.length?`<button data-add="${i}">Ajouter au brouillon</button>`:''}</div></article>`
        }).join('')+`<div class="row">${offset?`<button data-page="${Math.max(0,offset-limit)}">Précédent</button>`:''}
        ${offset+limit<total?`<button data-page="${offset+limit}">Suivant</button>`:''}</div>`;
    }
    async function load(next,offset=0,prefix=''){
      const result=await call({action:'search',...next,offset});
      if(!list.isConnected)return;
      filters=next;page=result;draw();
      message(prefix+(filters.mine?'Mes offres · ':'')+result.total+' offre(s) trouvée(s)');
    }
    publish.elements.kind.onchange=()=>{
      const vessel=publish.elements.kind.value==='vessel';
      publish.elements.capacity.disabled=!vessel;
      publish.elements.capacity.closest('label').hidden=!vessel;
    };
    search.onsubmit=e=>{e.preventDefault();attempt(()=>load(values(search)))};
    publish.onsubmit=e=>{
      e.preventDefault();
      attempt(async()=>{
        const offer={capacity:0,...values(publish)};
        await call({action:'publish',offer});
        publish.reset();publish.elements.kind.onchange();q('[data-create]').open=false;
        await load({mine:true},0,'Offre publiée. ');
      });
    };
    body.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      const d=b.dataset;
      if('bundle' in d)return attempt(()=>addBundle(+d.bundle));
      if('mine' in d)return attempt(()=>load({mine:true}));
      if('page' in d)return attempt(()=>load(filters,+d.page));
      if('remove' in d)return attempt(async()=>{
        const o=page.offers[d.remove];
        if(!confirm('Retirer '+o.name+' du marché ?'))return message('Offre conservée');
        await call({action:'withdraw',id:o.id});
        await load(filters,0,'Offre retirée. ');
      });
      if('add' in d)return attempt(async()=>{
        const draft=q('[data-draft]').value;
        const {offer}=await call({action:'get',id:page.offers[d.add].id});
        if(!list.isConnected)return;
        const added=await window.atlasAddOffer(offer,draft);
        message(added===false?'Offre non ajoutée':'Offre ajoutée au brouillon');
      });
    };
  };
})();
