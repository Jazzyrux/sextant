/* ATLAS: user workspaces restored around the same globe, without admin screens. */
(function (global) {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const number = (value,digits=0) => value!==null&&value!==undefined&&Number.isFinite(Number(value))?new Intl.NumberFormat('fr-FR',{maximumFractionDigits:digits}).format(Number(value)):'—';
  const metricText = m => !m?'—':(m.value==null?'—':String(m.value).trim()!==''&&Number.isFinite(Number(m.value))?number(m.value,m.precision??2):String(m.value))+(m.unit?' '+m.unit:'');
  const array = value => Array.isArray(value)?value:[];
  const short = (value,n=25) => String(value||'').length>n?String(value).slice(0,n-1)+'…':String(value||'');
  const tags = {ready:'Version du jeu',review:'À examiner',stale:'Version ancienne',candidate:'Non connecté'};
  const severity = {high:'Priorité haute',medium:'À examiner',low:'Contexte'};
  const relationColors = {supply:'#9ce3b6',service:'#78c8e5',evidence:'#b6aae9',dependency:'#edbd7d',complement:'#b9d58b'};
  const badge = (text,tone='') => `<span class="exw-badge ${tone?'exw-'+tone:''}">${escape(text)}</span>`;
  const button = (label,action,id='',extra='') => `<button type="button" data-exw-action="${escape(action)}" data-id="${escape(id)}" ${extra}>${escape(label)}</button>`;
  const empty = (title,text='') => `<div class="exw-empty"><strong>${escape(title)}</strong><p>${escape(text)}</p></div>`;
  const field = (label,value) => `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`;
  const pointId = e => e.legacyId?'LX-'+e.legacyId:/^E\d+$/.test(e.id||'')?'LX-'+e.id:e.id;
  const nature = p => {const declared=p.rawSpatial?.nature||p.nature;return p.imported||declared==='user-import'?'personal':declared==='public-geography'?'public-geography':declared==='synthetic'?'synthetic':p.kind==='city'?'public-geography':'synthetic';};
  const natureLabel = p => ({personal:'Import personnel','public-geography':'Référentiel géographique',synthetic:'Démonstration',candidate:'Source à connecter'})[typeof p==='string'?p:nature(p)];
  const names={signals:'Signaux & évolutions',entities:'Explorer les dossiers',detail:'Dossier contextuel',relations:'Relations & dépendances',sources:'Sources & provenance',reports:'Mon dossier de travail'};

  function mount(options={}) {
    let selectedId=null, detailTab='overview', selectedSource=null;
    let signalFilter={text:'',priority:'all',period:'history'}, directoryFilter={text:'',kind:'all',scope:'all'};
    let relationFilter='all', sourceFilter={text:'',tab:'reference'};
    let report={title:'Lecture de la scène ATLAS',notes:'',sections:['selection','sources','scene','zones']};
    const opened=new Map();
    const deferredRefresh=new Set();
    let lastRefresh='',refreshMode=false;
    const context=()=>options.getContext?.()||{};
    const legacy=()=>context().legacy||global.ATLAS_USER_LEGACY||{entities:[],events:[],places:[],relations:[],sources:[],sourceTargets:[],layers:[],categories:[],relationTypes:{}};
    const spatial=()=>context().legacySpatial||global.ATLAS_USER_SPATIAL||null;
    const allPoints=()=>array(context().points);
    const findLegacy=id=>{const val=id&&typeof id==='object'?id.legacyId||id.id:id;return array(legacy().entities).find(e=>e.id===String(val||'').replace(/^LX-/,''))||null;};
    function findPoint(id) {const value=id&&typeof id==='object'?id.id:id;if(!value)return null;return allPoints().find(p=>p.id===value||p.legacyId===value)||allPoints().find(p=>p.id==='LX-'+value)||findLegacy(value);}
    function selectedLegacy() {
      const selected=context().selected;
      return findLegacy(selectedId)||findLegacy(selected)||array(legacy().entities).find(e=>selected?.country&&e.country===selected.country)||array(legacy().entities).find(e=>e.placeId==='paris')||array(legacy().entities)[0];
    }
    function pointForEntity(e) {return findPoint(pointId(e))||{...e,id:pointId(e),legacyId:e.id,kind:'company',fictional:true};}
    function source(id) {return array(legacy().sources).concat(array(legacy().sourceTargets)).find(s=>s.id===id)||spatial()?.getSource?.(id);}
    function sourcesForPoint(p) {const e=findLegacy(p),s=p.rawSpatial||p;return [...new Set(array(e?.sourceIds).concat(array(s.sourceIds),s.sourceId?[s.sourceId]:[],s.generatorSourceId?[s.generatorSourceId]:[]))].map(source).filter(Boolean);}
    function sourceStatus(s) {return tags[s.status]||(s.kind==='public-geography'?'Référence chargée':s.kind==='synthetic'?'Jeu de démonstration':'Origine déclarée');}
    function sourceVersion(s) {return dateLabel(s.lastUpdated||(s.snapshot&&typeof s.snapshot==='object'?s.snapshot.retrievedAt||s.snapshot.date:s.snapshot)||s.version);}
    function sourceNature(s) {return s.kind==='public-geography'?'public-geography':s.status==='candidate'?'candidate':'synthetic';}
    function actions(id,{graph=true}={}) {return `<div class="exw-actions">${button('Voir sur le globe','focus',id)}${button('Épingler','pin',id)}${graph?button('Relations','relations',id):''}${button('Conserver','collect',id)}${button('Veiller','watch',id)}</div>`;}
    function header(kicker,title,text) {return `<div class="exw-intro"><div class="exw-kicker">${escape(kicker)}</div><h2>${escape(title)}</h2>${text?`<p>${escape(text)}</p>`:''}</div>`;}
    function makePanel(view,html) {
      const contents=`<div class="exw-root" data-exw-view="${view}">${html}</div>`;
      let el=opened.get(view);
      if(refreshMode&&el?.isConnected){const body=el.querySelector('.body'),scroll=body.scrollTop;body.innerHTML=contents;queueMicrotask(()=>{if(el.isConnected)body.scrollTop=scroll;});}
      else el=options.panel('exw-'+view,names[view]||'ATLAS',contents);
      el.classList.add('exw-workspace');
      opened.set(view,el);
      deferredRefresh.delete(view);
      bind(el);
      return el;
    }
    function bind(el) {
      el.querySelectorAll('[data-exw-action]').forEach(control=>control.addEventListener('click',()=>{
        const a=control.dataset.exwAction,id=control.dataset.id;
        const p=findPoint(id),e=findLegacy(id);
        if(a==='focus'&&p)options.focusPoint?.(pointId(p));
        else if(a==='pin'&&p){options.pinPoint?.(pointId(p));options.toast?.('Fiche épinglée dans la scène');}
        else if(a==='detail')open('detail',id);
        else if(a==='relations')open('relations',id);
        else if(a==='source'){selectedSource=id;sourceFilter.tab=/^T/.test(id)?'candidates':'demo';open('sources');}
        else if(a==='map-relations'){if(e)options.showRelations?.(e.id);else if(p)options.showRelations?.(pointId(p));}
        else if(a==='collect'||a==='watch'||a==='compare')options.onAction?.(a,{id:p?pointId(p):id});
        else if(a==='layer')options.onAction?.('legacy-layer',{id});
        else if(a==='sources')open('sources');
        else if(a==='report')open('reports');
        else if(a==='ask')options.onAction?.('ai',{id:p?pointId(p):id,prompt:'Explique ce dossier, ses limites et les points à vérifier.'});
      }));
    }
    function relationsFor(id) {return array(legacy().relations).filter(r=>r.source===id||r.target===id);}
    function relationName(type) {return legacy().relationTypes?.[type]||type;}
    function dateLabel(date) {const m=String(date||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?`${m[3]}/${m[2]}/${m[1]}`:date||'Date non renseignée';}
    function monthlySales(p) {return p.imported?p.sales:p.sales!=null?Math.round(p.sales*(.63+(Number(context().month)||0)*.037)):null;}
    function historyChart(rows,currentYear=2026) {
      const data=rows.filter(h=>h.value!=null&&Number.isFinite(Number(h.value))&&Number.isFinite(Number(h.year))).sort((a,b)=>a.year-b.year);
      if(data.length<2)return '';
      const min=Math.min(...data.map(h=>h.value)),max=Math.max(...data.map(h=>h.value)),span=max-min||1,x=i=>35+i/(data.length-1)*306,y=v=>115-(v-min)/span*78;
      const past=data.map((h,i)=>({h,i})).filter(o=>o.h.year<=2026),future=data.map((h,i)=>({h,i})).filter(o=>o.h.year>=2026),marker=data.findIndex(h=>h.year===Number(currentYear));
      return `<figure class="exw-history-chart"><figcaption>Série synthétique · ${data[0].year}–${data[data.length-1].year}</figcaption><svg viewBox="0 0 370 150" role="img" aria-label="Série fictive, de ${number(min,2)} à ${number(max,2)} ${escape(data[0].unit||'')}. Après 2026, projection illustrative."><path d="M35 35V115H342" fill="none" stroke="#426658"/><path d="M35 75H342" stroke="#294a3c" stroke-dasharray="3 5"/><polyline points="${past.map(o=>x(o.i)+','+y(o.h.value)).join(' ')}" fill="none" stroke="#b7df9d" stroke-width="2"/><polyline points="${future.map(o=>x(o.i)+','+y(o.h.value)).join(' ')}" fill="none" stroke="#d5b783" stroke-width="2" stroke-dasharray="4 4"/>${marker>=0?`<line x1="${x(marker)}" y1="29" x2="${x(marker)}" y2="120" stroke="#7a9a6b" stroke-dasharray="2 4"/><circle cx="${x(marker)}" cy="${y(data[marker].value)}" r="4" fill="#d5efb6"/>`:''}<text x="30" y="30" fill="#91ad99" font-size="10">${number(max,2)}</text><text x="30" y="132" fill="#91ad99" font-size="10">${data[0].year}</text><text x="185" y="144" text-anchor="middle" fill="#9fb5a4" font-size="10">${escape(data[0].unit||'Indice synthétique')}</text><text x="342" y="132" text-anchor="end" fill="#d5b783" font-size="10">${data[data.length-1].year}</text></svg><small>Pointillé : scénario illustratif après 2026. Aucune prévision calibrée.</small></figure>`;
    }
    function pointOverview(p,s) {
      const isPrivate=p.kind==='private',isGeo=nature(p)==='public-geography',metric=s.metric||p.measure;
      let html=`<p class="exw-description">${escape(p.imported?'Valeurs issues du fichier que vous avez importé.':s.description|| (isGeo?'Lieu de référence géographique. Ses coordonnées situent les objets disponibles dans le globe.':'Objet du jeu de démonstration, localisé pour explorer l’interface.'))}</p>`;
      if(metric&&!isGeo)html+=`<div class="exw-metric"><span>${escape(metric.label||'Mesure illustrative')}</span><strong>${escape(metricText(metric))}</strong><small>${s.year?'Année '+s.year+' · ':''}${s.year>2026?'Projection illustrative':'Valeur synthétique'}</small>${s.secondaryMetric?`<div>${escape(s.secondaryMetric.label)} <b>${escape(metricText(s.secondaryMetric))}</b></div>`:''}</div>`;
      html+=`<dl class="exw-facts">${field('Lieu',s.placeName||p.city||p.country||'Non renseigné')}${field('Coordonnées',number(p.lat,4)+'°, '+number(p.lon,4)+'°')}${isPrivate?field(p.imported?'Ventes importées':'Ventes du mois',number(monthlySales(p))+' €')+field('Stock déclaré',number(p.stock))+field('Unités déclarées',number(p.units))+field('Marge déclarée',p.margin==null?'Non renseignée':number(p.margin*100)+' %'):!metric&&!isGeo?field('Indice illustratif',number(p.value)):''}${s.date?field('Date du scénario',dateLabel(s.date)):''}</dl>`;
      if(s.kind==='observation')html+=historyChart(s.history,s.year);
      if(s.positionNote)html+=`<div class="exw-note">${escape(s.positionNote)}</div>`;
      if(p.imported)html+='<div class="exw-note">Une importation sans période ne constitue pas une série historique. Ses montants restent constants dans la chronologie.</div>';
      if(isGeo){
        const distance=spatial()?.distanceKm;
        const nearby=allPoints().filter(q=>q.id!==p.id&&q.kind!=='city').map(q=>({p:q,km:distance?distance(p.lat,p.lon,q.lat,q.lon):Math.hypot(p.lat-q.lat,(p.lon-q.lon)*Math.cos(p.lat*Math.PI/180))*111.2})).filter(q=>q.km<=80).sort((a,b)=>a.km-b.km).slice(0,6);
        html+=`<h3>Objets dans un rayon de 80 km</h3>${nearby.length?nearby.map(q=>`<article class="exw-relation-row"><div><strong>${escape(q.p.name)}</strong><p>${number(q.km,1)} km · ${escape(natureLabel(q.p))}</p></div>${button('Ouvrir','detail',q.p.id)}</article>`).join(''):empty('Aucun objet dans ce voisinage','Changez d’échelle pour explorer une autre zone.')}`;
      }
      return html;
    }

    function signals() {
      const d=legacy(),ctx=context();
      const el=makePanel('signals',header('OBSERVER LE CHANGEMENT','Signaux & évolutions','Un fil de démonstration relié aux dossiers et aux lieux du globe.')+
        `<div class="exw-filter-row"><input type="search" id="exw-signal-search" aria-label="Rechercher un signal" placeholder="Lieu, événement, sujet…" value="${escape(signalFilter.text)}"><select id="exw-signal-priority" aria-label="Priorité du signal"><option value="all">Toutes les priorités</option><option value="high">Priorité haute</option><option value="medium">À examiner</option><option value="low">Contexte</option></select></div><div class="exw-pills" aria-label="Période des signaux"><button data-period="history">Historique du jeu</button><button data-period="month">Mois affiché</button></div><div class="exw-count" id="exw-signal-count"></div><div id="exw-signal-results"></div><p class="exw-footnote">Les dates et événements du fil sont synthétiques. Aucune veille distante n’est exécutée.</p>`);
      const render=()=>{
        const q=normal(signalFilter.text),month=Number(context().month)||0;
        const rows=array(d.events).filter(e=>(signalFilter.priority==='all'||e.severity===signalFilter.priority)&&(!q||normal(e.title+' '+e.description).includes(q))&&(signalFilter.period!=='month'||(e.year===2026&&Number(e.date.slice(5,7))-1===month))).sort((a,b)=>b.date.localeCompare(a.date));
        el.querySelector('#exw-signal-count').textContent=`${rows.length} signaux · ${signalFilter.period==='month'?'mois de la chronologie':'2018–2026 · historique synthétique'}`;
        el.querySelector('#exw-signal-results').innerHTML=rows.length?rows.map(e=>{const p=d.places.find(p=>p.id===e.placeId),entity=findLegacy(e.entityId),signal=allPoints().find(p=>p.spatialId===e.id||p.rawSpatial?.id===e.id),id=signal?.id||e.entityId;return `<article class="exw-signal"><div class="exw-signal-line"><time>${escape(dateLabel(e.date))}</time>${badge(severity[e.severity]||'Contexte',e.severity==='high'?'amber':'')}</div><h3>${escape(e.title)}</h3><p>${escape(e.description)}</p><div class="exw-meta">${escape(p?.name||e.placeId)} · ${escape(entity?.name||'')}</div><div class="exw-actions">${button('Dossier','detail',id)}${button('Centrer','focus',id)}${button('Origine','source',e.sourceId)}${button('Veiller ici','watch',id)}</div></article>`;}).join(''):empty('Aucun signal dans ce filtre','Changez de mois ou affichez l’historique du jeu.');
        el.querySelectorAll('[data-period]').forEach(b=>b.classList.toggle('active',b.dataset.period===signalFilter.period));bind(el.querySelector('#exw-signal-results'));
      };
      const input=el.querySelector('#exw-signal-search');input.oninput=()=>{signalFilter.text=input.value;render();};
      const priority=el.querySelector('#exw-signal-priority');priority.value=signalFilter.priority;priority.onchange=()=>{signalFilter.priority=priority.value;render();};
      el.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{signalFilter.period=b.dataset.period;render();});
      render();return el;
    }

    function directory() {
      let pageSize=45;
      const el=makePanel('entities',header('DE LA CARTE AU DOSSIER','Les acteurs de la scène','Retrouvez les dossiers ATLAS et vos établissements dans une même lecture.')+
        `<input type="search" id="exw-entity-search" aria-label="Rechercher un dossier" placeholder="Nom, pays, secteur, besoin…" value="${escape(directoryFilter.text)}"><div class="exw-filter-row"><select id="exw-entity-kind" aria-label="Type de dossier"><option value="all">Tous les dossiers</option><option value="atlas">Dossiers ATLAS</option><option value="private">Mes établissements</option><option value="imported">Imports personnels</option></select><select id="exw-entity-scope" aria-label="Périmètre des dossiers"><option value="all">Tous les lieux</option><option value="visible">Dans le champ</option><option value="contradicted">Avec contradiction</option></select></div><div class="exw-count" id="exw-entity-count"></div><div id="exw-entity-results"></div>`);
      const render=()=>{
        const ctx=context(),visibleIds=new Set(array(ctx.visible).map(p=>p.id)),q=normal(directoryFilter.text);
        const all=array(legacy().entities).map(e=>({...e,_atlas:true,_pointId:'LX-'+e.id})).concat(allPoints().filter(p=>p.kind==='private').map(p=>({...p,_pointId:p.id})));
        const rows=all.filter(e=>(directoryFilter.kind==='all'||directoryFilter.kind==='atlas'&&e._atlas||directoryFilter.kind==='private'&&!e._atlas||directoryFilter.kind==='imported'&&e.imported)&&(directoryFilter.scope!=='visible'||visibleIds.has(e._pointId))&&(directoryFilter.scope!=='contradicted'||e.contradiction)&&(!q||normal([e.name,e.country,e.sector,e.needs,e.offers].join(' ')).includes(q)));
        el.querySelector('#exw-entity-count').textContent=`${rows.length} dossiers · ${Math.min(rows.length,pageSize)} affichés`;
        el.querySelector('#exw-entity-results').innerHTML=rows.length?rows.slice(0,pageSize).map(e=>`<article class="exw-entity-row"><div class="exw-entity-row-head"><button class="exw-title-button" data-exw-action="detail" data-id="${escape(e._pointId)}">${escape(e.name)}</button>${badge(e.imported?'Import privé':e._atlas?'Dossier fictif':'Ventes démo',e.imported?'lime':'')}</div><p>${escape(e.sector||'Distribution')} · ${escape(e.country||'Pays non renseigné')}</p>${e._atlas?`<div class="exw-inline-stats"><span>Exposition <b>${number(e.risk)}/100</b></span><span>Qualité <b>${number(e.quality)}/100</b></span><span>${relationsFor(e.id).length} liens</span></div>`:`<div class="exw-inline-stats"><span>Ventes <b>${number(monthlySales(e))} €</b></span><span>Stock <b>${number(e.stock)}</b></span></div>`}${e.contradiction?`<p class="exw-warning">${escape(e.contradiction)}</p>`:''}<div class="exw-actions">${button('Globe','focus',e._pointId)}${button('Épingler','pin',e._pointId)}${button('Conserver','collect',e._pointId)}</div></article>`).join('')+(rows.length>pageSize?'<button type="button" class="exw-more" id="exw-directory-more">Afficher les 45 suivants</button>':''):empty('Aucun dossier dans ce périmètre','Élargissez le champ ou retirez un filtre.');
        bind(el.querySelector('#exw-entity-results'));
        const more=el.querySelector('#exw-directory-more');if(more)more.onclick=()=>{pageSize+=45;render();};
      };
      const query=el.querySelector('#exw-entity-search');query.oninput=()=>{directoryFilter.text=query.value;pageSize=45;render();};
      for(const [id,key] of [['exw-entity-kind','kind'],['exw-entity-scope','scope']]){const input=el.querySelector('#'+id);input.value=directoryFilter[key];input.onchange=()=>{directoryFilter[key]=input.value;pageSize=45;render();};}
      render();return el;
    }

    function detail(id) {
      if(id)selectedId=typeof id==='object'?id.id||id.legacyId:id;
      const target=selectedId||context().selected,candidate=findPoint(target)||(target&&typeof target==='object'?target:null),e=findLegacy(candidate),p=e?pointForEntity(e):candidate;
      if(!p)return makePanel('detail',empty('Choisissez un objet','Un point, un dossier ou une parcelle peut servir de point de départ.'));
      const idToUse=pointId(p),isPrivate=p.kind==='private',s=p.rawSpatial||p;
      const el=makePanel('detail',`<div class="exw-detail-head">${badge(e?'Organisation fictive':natureLabel(p),p.imported?'lime':nature(p)==='public-geography'?'blue':'')}<h2>${escape(p.name)}</h2><p>${escape(e?.sector||p.country||'')} ${e?'· '+escape(e.country):''}</p></div><div class="exw-tabs" role="tablist" aria-label="Sections du dossier">${[['overview','Synthèse'],['relations','Relations'],['evidence','Preuves'],['history','Historique']].map(([id,label])=>`<button role="tab" data-detail-tab="${id}" aria-selected="${detailTab===id}">${label}</button>`).join('')}</div><div id="exw-detail-body"></div>${actions(idToUse,{graph:!!e})}<div class="exw-actions exw-secondary-actions">${button('Comparer','compare',idToUse)}${button('Questionner ATLAS','ask',idToUse)}</div>`);
      function render(){
        let html='';
        if(detailTab==='overview') {
          if(e) html=`<p class="exw-description">${escape(e.description)}</p><dl class="exw-facts">${field('Capacité déclarative',number(e.capacity)+' '+(e.capacityUnit||''))}${field('Effectif fictif',number(e.headcount))}${field('Version',dateLabel(e.updatedAt))}${field('Sources rattachées',String(array(e.sourceIds).length))}</dl><div class="exw-two-scores"><div><span>Exposition illustrative</span><b>${number(e.risk)} <small>/100</small></b><i style="--exw-meter:${Math.min(100,e.risk||0)}%;--exw-color:#e3b17d"></i></div><div><span>Qualité du dossier</span><b>${number(e.quality)} <small>/100</small></b><i style="--exw-meter:${Math.min(100,e.quality||0)}%;--exw-color:#9bd7af"></i></div></div><div class="exw-pair"><section><h3>Propose</h3><p>${escape(e.offers)}</p></section><section><h3>Recherche</h3><p>${escape(e.needs)}</p></section></div><section class="exw-question"><h3>${escape(e.hypothesis)}</h3><p>${escape(e.falsifier)}</p></section>${e.contradiction?`<section class="exw-warning"><strong>Versions à départager</strong><p>${escape(e.contradiction)}</p></section>`:''}`;
          else html=pointOverview(p,s);
        }
        if(detailTab==='relations') {
          const rows=e?relationsFor(e.id):[];
          html=rows.length?`<p class="exw-note">Relations explicites du jeu synthétique. Leur présence ne constitue pas un contrat.</p>${rows.map(r=>{const other=findLegacy(r.source===e.id?r.target:r.source);return `<article class="exw-relation-row"><span style="background:${relationColors[r.type]||'#abc'}"></span><div><strong>${escape(relationName(r.type))}</strong><p>${escape(other?.name||'Dossier absent')}</p><small>${r.source===e.id?'Lien sortant':'Lien entrant'} · ${escape(r.description)}</small></div>${other?button('Ouvrir','detail',other.id):''}</article>`;}).join('')}<div class="exw-actions">${button('Relier sur le globe','map-relations',e.id)}${button('Explorer le réseau','relations',e.id)}</div>`:empty('Aucun lien vérifié dans le dossier','La proximité de deux objets n’établit pas une relation commerciale.');
          if(!e&&s.entityId){const related=findLegacy(s.entityId);if(related)html+=`<section class="exw-question"><h3>Dossier de contexte</h3><p>${escape(s.relationNote||'Cet objet est rattaché au dossier du scénario. Ce rattachement ne prouve pas un lien économique réel.')}</p>${button(related.name,'detail',related.id)}</section>`;}
        }
        if(detailTab==='evidence') {
          const rows=sourcesForPoint(p);
          html=rows.length?`<p>${nature(p)==='public-geography'?'Les noms et coordonnées proviennent du référentiel géographique indiqué ci-dessous.':'Les pièces ci-dessous documentent le scénario de démonstration, sans preuve terrain indépendante.'}</p>${rows.map(src=>`<article class="exw-source-mini"><div>${badge(sourceStatus(src),src.kind==='public-geography'?'blue':src.status==='ready'?'':'amber')}<h3>${escape(src.name)}</h3><p>${escape(src.description)}</p><small>${escape(src.id)} · ${escape(sourceVersion(src))}</small></div>${button('Lire la source','source',src.id)}</article>`).join('')}`:empty(p.imported?'Origine : fichier personnel':'Aucune pièce rattachée',p.imported?'L’utilisateur a fourni ces valeurs ; elles ne sont pas vérifiées par une source indépendante.':'Une valeur absente reste inconnue. Aucune preuve n’est ajoutée pour compléter ce dossier.');
          if(e?.contradiction)html+=`<div class="exw-warning">${escape(e.contradiction)}</div>`;
          html+=`<div class="exw-actions">${button('Voir la provenance de la scène','sources')}</div>`;
        }
        if(detailTab==='history') {
          const rows=(e?array(e.history).map(h=>({...h,scope:'Dossier'})).concat(array(legacy().events).filter(v=>v.entityId===e.id).map(v=>({...v,scope:'Événement',title:v.title}))):array(s.history).map(h=>({...h,scope:h.year>2026?'Projection illustrative':'Scénario historique'}))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
          html=rows.length?`${historyChart(rows,s.year)}<p class="exw-note">Historique synthétique du dossier. Après 2026, les valeurs sont des projections illustratives, sans modèle calibré.</p><ol class="exw-history">${rows.map(h=>`<li><time>${escape(dateLabel(h.date))}</time><div><small>${escape(h.scope)}</small><h3>${escape(h.title||metricText({value:h.value,unit:h.unit}))}</h3>${h.description?`<p>${escape(h.description)}</p>`:''}${h.sourceId?button('Source','source',h.sourceId):''}</div></li>`).join('')}</ol>`:empty('Aucune série temporelle renseignée',p.imported?'Le fichier importé reste la source des montants affichés.':'Ce point ne possède pas d’historique documentaire.');
          if(isPrivate&&!p.imported&&p.sales!=null){const months=['Jan.','Fév.','Mars','Avr.','Mai','Juin','Juil.','Août','Sept.','Oct.','Nov.','Déc.'];html=`<p class="exw-note">Décomposition mensuelle fictive de 2026. Le mois actif est mis en évidence.</p><div class="exw-month-series">${months.map((m,i)=>`<div class="${i===Number(context().month)?'active':''}"><span>${m}</span><i style="--exw-meter:${63+i*3.7}%"></i><b>${number(Math.round(p.sales*(.63+i*.037)))} €</b></div>`).join('')}</div>`;}
        }
        const body=el.querySelector('#exw-detail-body');body.innerHTML=html;bind(body);
        el.querySelectorAll('[data-detail-tab]').forEach(b=>{const active=b.dataset.detailTab===detailTab;b.setAttribute('aria-selected',String(active));b.classList.toggle('active',active);});
      }
      el.querySelectorAll('[data-detail-tab]').forEach(b=>b.onclick=()=>{detailTab=b.dataset.detailTab;render();});render();return el;
    }

    function graph(id) {
      if(id)selectedId=typeof id==='object'?id.id:id;
      const e=selectedLegacy();if(!e)return makePanel('relations',empty('Choisissez un dossier','Les liens explicites apparaîtront autour de son point sur le globe.'));
      const all=relationsFor(e.id),types=[...new Set(all.map(r=>r.type))];
      const el=makePanel('relations',header('SUIVRE LES LIENS',e.name,'Un voisinage explicite du jeu de démonstration, en complément de sa projection géographique.')+
        `<div class="exw-filter-row"><select id="exw-graph-entity" aria-label="Dossier central du réseau">${array(legacy().entities).map(v=>`<option value="${escape(v.id)}">${escape(v.name)}</option>`).join('')}</select><select id="exw-graph-type" aria-label="Type de relation"><option value="all">Tous les liens</option>${Object.entries(legacy().relationTypes||{}).map(([value,label])=>`<option value="${escape(value)}">${escape(label)}</option>`).join('')}</select></div><div id="exw-graph-drawing"></div><div class="exw-actions">${button('Projeter les liens sur le globe','map-relations',e.id)}${button('Dossier central','detail',e.id)}</div><div id="exw-graph-list"></div><p class="exw-footnote">Les poids appartiennent au scénario de démonstration. Ils ne sont ni des probabilités ni des volumes de transactions réelles.</p>`);
      const render=()=>{
        const rs=all.filter(r=>relationFilter==='all'||r.type===relationFilter),neighbors=rs.slice(0,10).map((r,i)=>({r,e:findLegacy(r.source===e.id?r.target:r.source),angle:-Math.PI/2+i*Math.PI*2/Math.max(1,Math.min(rs.length,10))})).filter(n=>n.e);
        const cx=200,cy=145,rx=135,ry=102;
        const edges=neighbors.map(n=>{const x=cx+Math.cos(n.angle)*rx,y=cy+Math.sin(n.angle)*ry;return `<path d="M${cx},${cy} Q${(cx+x)/2+14},${(cy+y)/2-12} ${x},${y}" stroke="${relationColors[n.r.type]||'#abc'}" stroke-width="${1+n.r.weight*2}" fill="none" opacity=".65"/>`;}).join('');
        const nodes=neighbors.map(n=>{const x=cx+Math.cos(n.angle)*rx,y=cy+Math.sin(n.angle)*ry;return `<g data-exw-action="detail" data-id="${escape(n.e.id)}" role="button" tabindex="0" aria-label="Ouvrir ${escape(n.e.name)}"><circle cx="${x}" cy="${y}" r="18" fill="#173a3d" stroke="${relationColors[n.r.type]||'#abc'}"/><text x="${x}" y="${y+4}" text-anchor="middle" fill="#e4f1e6" font-size="10">${escape(n.e.id)}</text><text x="${x}" y="${y+33}" text-anchor="middle" fill="#a8c7be" font-size="10">${escape(short(n.e.name.split(' · ')[0],16))}</text></g>`;}).join('');
        el.querySelector('#exw-graph-drawing').innerHTML=rs.length?`<svg class="exw-graph" viewBox="0 0 400 310" role="img" aria-label="${rs.length} relations autour de ${escape(e.name)}">${edges}${nodes}<circle cx="${cx}" cy="${cy}" r="31" fill="#2a4e3d" stroke="#d1f2a7" stroke-width="1.4"/><text x="${cx}" y="${cy-2}" text-anchor="middle" fill="#e0f4c6" font-size="12">${escape(e.id)}</text><text x="${cx}" y="${cy+14}" text-anchor="middle" fill="#b5ceb0" font-size="9">${rs.length} liens</text></svg>`:empty('Aucun lien pour ce filtre','Choisissez un autre type de relation.');
        el.querySelector('#exw-graph-list').innerHTML=rs.map(r=>{const n=findLegacy(r.source===e.id?r.target:r.source);return `<article class="exw-relation-row"><span style="background:${relationColors[r.type]||'#abc'}"></span><div><strong>${escape(relationName(r.type))}</strong><p>${escape(n?.name||'Dossier absent')}</p><small>${r.source===e.id?'Sortant':'Entrant'} · poids illustratif ${number(r.weight,2)}</small></div>${n?button('Lire','detail',n.id):''}</article>`;}).join('');
        bind(el.querySelector('#exw-graph-drawing'));bind(el.querySelector('#exw-graph-list'));
        el.querySelectorAll('.exw-graph [role=button]').forEach(n=>n.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open('detail',n.dataset.id);}});
      };
      const central=el.querySelector('#exw-graph-entity');central.value=e.id;central.onchange=()=>graph(central.value);
      const type=el.querySelector('#exw-graph-type');type.value=relationFilter;type.onchange=()=>{relationFilter=type.value;render();};render();return el;
    }

    function sourceInspector(s) {
      if(!s)return '';
      const related=array(legacy().entities).filter(e=>array(e.sourceIds).includes(s.id));
      const linkedLayers=array(legacy().layers).filter(l=>l.sourceId===s.id);
      return `<section class="exw-source-detail"><div class="exw-kicker">${escape(s.id)} · ${s.kind==='public-geography'?'GÉOGRAPHIE PUBLIQUE':s.status==='candidate'?'DOCUMENTATION D’UNE SOURCE CANDIDATE':'SOURCE DU DÉMONSTRATEUR'}</div><h3>${escape(s.name)}</h3>${badge(sourceStatus(s),s.status==='candidate'||s.kind==='public-geography'?'blue':s.status==='ready'?'':'amber')}<p>${escape(s.description)}</p><dl class="exw-facts">${field('Couverture',s.coverage||(s.kind==='public-geography'?'Référentiel mondial 1:50m':'Non renseignée'))}${field('Cadence',s.cadence||'Version locale')}${field('Version',sourceVersion(s))}${field('Licence / usage',s.license||'À préciser')}</dl><div class="exw-note">${escape(s.limits)}</div>${s.url?`<a class="exw-external" href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">Consulter la documentation officielle</a>`:''}${related.length?`<h4>${related.length} dossiers rattachés</h4><div class="exw-source-links">${related.slice(0,8).map(e=>button(short(e.name,35),'detail',e.id)).join('')}</div>`:''}${linkedLayers.length?`<h4>Couches de cette source</h4>${linkedLayers.map(l=>`<div class="exw-layer-row"><div><strong>${escape(l.name)}</strong><p>${escape(l.description)}</p><small>${escape(l.unit)} · ${escape(l.cadence)}</small></div>${button('Sur le globe','layer',l.id)}</div>`).join('')}`:''}</section>`;
    }
    function sources() {
      const d=legacy(),el=makePanel('sources',header('SAVOIR CE QUE L’ON REGARDE','Sources & couverture','Une référence géographique, une valeur fictive et un import personnel ont des origines différentes.')+
        `<div class="exw-pills">${[['reference','Dans cette scène'],['demo','Sources des dossiers'],['candidates','À connecter'],['layers','Couches métiers']].map(([id,label])=>`<button data-source-tab="${id}">${label}</button>`).join('')}</div><input type="search" id="exw-source-search" aria-label="Rechercher une source ou une couche" placeholder="Source, couverture, sujet…" value="${escape(sourceFilter.text)}"><div id="exw-source-results"></div><div id="exw-source-detail"></div>`);
      const render=()=>{
        let html='',q=normal(sourceFilter.text);
        if(sourceFilter.tab==='reference') {
          const imports=allPoints().filter(p=>p.imported);
          html=`<article class="exw-source-card">${badge('Géographie de référence','blue')}<h3>Natural Earth</h3><p>Fond mondial et contours simplifiés. La géographie est distincte des mesures métier de démonstration.</p><dl class="exw-facts">${field('Usage','Référentiel géographique')}${field('Finesse','Monde / régions, sans cadastre')}${field('Mesures métier','Non fournies par ce fond')}</dl></article><article class="exw-source-card">${badge('Données de démonstration')}<h3>Jeux ATLAS locaux</h3><p>${array(d.entities).length} dossiers, ${array(d.relations).length} relations et ${array(d.events).length} événements synthétiques. Les mesures et leurs historiques servent à explorer les fonctions.</p></article><article class="exw-source-card">${badge('Espace personnel','lime')}<h3>${imports.length} points importés</h3><p>${imports.length?'Valeurs conservées dans la session du navigateur. Leur origine est le fichier fourni par l’utilisateur.':'Aucun fichier personnel n’est chargé. Les établissements de la marque de démonstration restent fictifs.'}</p><p class="exw-note">Une donnée importée n’est pas automatiquement vérifiée. Sans date, elle n’est pas transformée en historique.</p></article>`;
        } else if(sourceFilter.tab==='layers') {
          const layers=array(d.layers).filter(l=>!q||normal(l.name+' '+l.description+' '+l.category).includes(q));
          html=`<div class="exw-count">${layers.length} couches de démonstration · 12 familles</div>`+layers.map(l=>`<article class="exw-layer-row"><i style="background:${escape(l.color)}"></i><div><strong>${escape(l.name)}</strong><p>${escape(l.description)}</p><small>${escape(l.unit)} · source ${escape(l.sourceId)}</small><div class="exw-actions">${button('Voir la source','source',l.sourceId)}${button('Représenter','layer',l.id)}</div></div></article>`).join('');
        } else {
          const all=sourceFilter.tab==='candidates'?array(d.sourceTargets):array(d.sources);
          const rows=all.filter(s=>!q||normal(s.name+' '+s.coverage+' '+s.type).includes(q));
          html=`<div class="exw-count">${rows.length} sources · ${sourceFilter.tab==='candidates'?'documentation uniquement, aucune connexion':'jeux des dossiers ATLAS'}</div>`+rows.map(s=>`<article class="exw-source-row ${selectedSource===s.id?'is-selected':''}"><div><strong>${escape(s.name)}</strong><p>${escape(s.coverage)}</p>${badge(tags[s.status]||s.status,s.status==='candidate'?'blue':s.status==='ready'?'':'amber')}</div>${button('Examiner','source',s.id)}</article>`).join('');
        }
        el.querySelector('#exw-source-results').innerHTML=html||empty('Aucun résultat','Essayez un autre sujet ou une autre origine.');
        el.querySelector('#exw-source-detail').innerHTML=sourceInspector(source(selectedSource));
        el.querySelectorAll('[data-source-tab]').forEach(b=>b.classList.toggle('active',b.dataset.sourceTab===sourceFilter.tab));
        bind(el.querySelector('#exw-source-results'));bind(el.querySelector('#exw-source-detail'));
      };
      const query=el.querySelector('#exw-source-search');query.oninput=()=>{sourceFilter.text=query.value;render();};
      el.querySelectorAll('[data-source-tab]').forEach(b=>b.onclick=()=>{sourceFilter.tab=b.dataset.sourceTab;selectedSource=null;render();});render();
      if(selectedSource)el.querySelector('#exw-source-detail')?.scrollIntoView({block:'nearest',behavior:'smooth'});
      return el;
    }

    function activeCollection() {const ctx=context();return array(ctx.collections).find(c=>c.id===ctx.activeCollection)||null;}
    function collectionPoints() {
      const ctx=context(),ids=[];
      const add=item=>{if(typeof item==='string')ids.push(item);else if(item){if(item.pointId)ids.push(item.pointId);else if(item.id&&!item.items&&!item.pointIds&&!item.ids)ids.push(item.id);array(item.pointIds||item.ids||item.items).forEach(add);}};
      const collection=activeCollection();
      if(collection)add(collection);
      else {array(ctx.pins).forEach(add);if(ctx.selected)add(ctx.selected);}
      return [...new Set(ids)].map(findPoint).filter(Boolean);
    }
    function reportData() {
      const ctx=context(),ps=collectionPoints(),collection=activeCollection();
      const reportSources=[...new Map(ps.flatMap(sourcesForPoint).map(s=>[s.id,s])).values()];
      return {
        title:report.title,notes:report.notes,createdAt:new Date().toISOString(),
        collection:collection?{id:collection.id,name:collection.name}:null,
        period:{year:2026,month:(Number(ctx.month)||0)+1},
        notice:'Lecture locale ATLAS. La géographie de référence est distinguée des mesures de démonstration synthétiques et des imports personnels déclaratifs. Aucune transmission externe.',
        sections:report.sections.slice(),
        selection:ps.map(p=>{const e=findLegacy(p),s=p.rawSpatial||p;return {
          id:pointId(p),name:p.name,lat:p.lat,lon:p.lon,country:p.country||null,kind:p.kind||'legacy',nature:nature(p),
          ...(p.kind==='private'?{sales:monthlySales(p)??null,stock:p.stock??null}:{}),
          ...(s.metric?{metric:s.metric,observationYear:s.year||2026}:{}),
          ...(e?{sector:e.sector,risk:e.risk,quality:e.quality,contradiction:e.contradiction}:{})
        };}),
        sources:reportSources.map(s=>({id:s.id,name:s.name,version:sourceVersion(s),coverage:s.coverage||null,nature:sourceNature(s)})),
        scene:ctx.scene||null,zones:array(ctx.zones)
      };
    }
    function markdown(data) {
      let out=`# ${data.title}\n\n${data.notice}\n\nPériode affichée : ${data.period.month}/2026.\n\n${data.collection?'Collection : '+data.collection.name+' ('+data.collection.id+').\n\n':''}${data.notes?data.notes+'\n\n':''}`;
      if(data.sections.includes('selection'))out+='## Sélection\n\n'+(data.selection.length?data.selection.map(p=>`- **${p.name}** (${p.id}) — ${p.country||'Lieu non renseigné'} ; ${natureLabel(p.nature)} ; coordonnées ${p.lat}, ${p.lon}${p.sales!=null?' ; ventes '+number(p.sales)+' €':''}${p.metric?' ; '+p.metric.label+' : '+metricText(p.metric)+' ('+p.observationYear+')':''}${p.contradiction?' ; point à vérifier : '+p.contradiction:''}`).join('\n'):'Aucun objet sélectionné.')+'\n\n';
      if(data.sections.includes('sources'))out+='## Sources rattachées\n\n'+(data.sources.length?data.sources.map(s=>`- ${s.id} — ${s.name} ; version ${s.version||'non renseignée'} ; ${s.coverage||'couverture non renseignée'}. ${natureLabel(s.nature)}.`).join('\n'):'Aucune pièce rattachée à cette sélection.')+'\n\n';
      if(data.sections.includes('scene'))out+='## Scène\n\n```json\n'+JSON.stringify(data.scene,null,2)+'\n```\n\n';
      if(data.sections.includes('zones'))out+='## Zones conservées\n\n'+(data.zones.length?'```json\n'+JSON.stringify(data.zones,null,2)+'\n```':'Aucune zone conservée.')+'\n';
      return out;
    }
    function download(format) {
      const data=reportData(),selected={...data};
      for(const field of ['selection','sources','scene','zones'])if(!data.sections.includes(field))delete selected[field];
      const contents=format==='md'?markdown(data):JSON.stringify(selected,null,2),url=URL.createObjectURL(new Blob([contents],{type:format==='md'?'text/markdown;charset=utf-8':'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='atlas-dossier-local.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);options.toast?.('Dossier exporté sur cet appareil');
    }
    function reports() {
      const el=makePanel('reports',header('CONSERVER UNE LECTURE','Mon dossier de travail',activeCollection()?'Votre collection active et la scène actuelle composent ce dossier.':'Les fiches épinglées, la sélection et la scène actuelle composent ce dossier.')+
        `<label class="exw-field">Titre du dossier<input id="exw-report-title" maxlength="180" value="${escape(report.title)}"></label><label class="exw-field">Vos notes<textarea id="exw-report-notes" rows="3" maxlength="5000" placeholder="Question, constats, hypothèses et prochaines vérifications…">${escape(report.notes)}</textarea></label><fieldset class="exw-report-sections"><legend>Inclure dans l’export</legend>${[['selection','Objets sélectionnés'],['sources','Sources rattachées'],['scene','Composition du globe'],['zones','Zones conservées']].map(([id,label])=>`<label><input type="checkbox" value="${id}" ${report.sections.includes(id)?'checked':''}>${label}</label>`).join('')}</fieldset><div id="exw-report-preview"></div><div class="exw-actions exw-export-actions"><button id="exw-export-md" type="button">Exporter Markdown</button><button id="exw-export-json" type="button">Exporter JSON</button></div><p class="exw-footnote">Export local à la demande. Le dossier peut contenir les valeurs de vos imports si vous conservez ces objets.</p>`);
      const preview=()=>{
        const data=reportData();
        el.querySelector('#exw-report-preview').innerHTML=`${data.collection?`<p class="exw-note">Collection active : <strong>${escape(data.collection.name)}</strong></p>`:''}<div class="exw-report-summary"><div><b>${data.selection.length}</b><span>objets</span></div><div><b>${data.sources.length}</b><span>sources</span></div><div><b>${data.zones.length}</b><span>zones</span></div></div>${data.selection.length?`<div class="exw-report-points">${data.selection.slice(0,12).map(p=>`<article><strong>${escape(p.name)}</strong><small>${escape(p.country||'Import local')} · ${escape(natureLabel(p.nature))}</small></article>`).join('')}</div>`:empty('Votre dossier est prêt à être rempli',data.collection?'Utilisez « Conserver » pour ajouter un dossier à cette collection.':'Épinglez une fiche ou utilisez « Conserver » sur un dossier.')}`;
      };
      el.querySelector('#exw-report-title').oninput=e=>report.title=e.target.value;
      el.querySelector('#exw-report-notes').oninput=e=>report.notes=e.target.value;
      el.querySelectorAll('.exw-report-sections input').forEach(input=>input.onchange=()=>{report.sections=[...el.querySelectorAll('.exw-report-sections input:checked')].map(i=>i.value);preview();});
      el.querySelector('#exw-export-md').onclick=()=>download('md');el.querySelector('#exw-export-json').onclick=()=>download('json');preview();return el;
    }

    function open(view,payload) {
      view=({directory:'entities',entity:'detail',source:'sources',report:'reports'})[view]||view;
      const id=typeof payload==='object'?payload?.id||payload?.entityId||payload?.sourceId||payload?.pointId:payload;
      if(view==='signals')return signals();if(view==='entities')return directory();if(view==='detail')return detail(id);if(view==='relations')return graph(id);if(view==='sources'){if(id){selectedSource=id;sourceFilter.tab=/^T/.test(id)?'candidates':'demo';}return sources();}if(view==='reports')return reports();return null;
    }
    function refresh() {
      for(const [key,el] of opened)if(!el.isConnected){opened.delete(key);deferredRefresh.delete(key);}
      const ctx=context(),camera=ctx.camera||ctx.scene||{};
      const signature=JSON.stringify({
        month:ctx.month,year:ctx.year||ctx.scene?.year,dataVersion:ctx.dataVersion,
        observationYear:array(ctx.points).find(p=>p.atlasObservation)?.year,points:array(ctx.points).length,
        collection:ctx.activeCollection,collections:array(ctx.collections).map(c=>[c.id,c.name,array(c.pointIds)]),
        pins:array(ctx.pins).map(p=>p.id||p),selected:ctx.selected?.id||ctx.selected||'',
        visible:array(ctx.visible).map(p=>p.id),zones:array(ctx.zones),
        camera:[camera.lat,camera.lon,camera.zoom,camera.flat,camera.width,camera.height],
        lens:ctx.lens||ctx.scene?.lens,active:ctx.scene?.active
      });
      const changed=signature!==lastRefresh;
      if(!changed&&!deferredRefresh.size)return;lastRefresh=signature;
      refreshMode=true;
      try {for(const [view,el] of opened){
        if(!changed&&!deferredRefresh.has(view))continue;
        if(el.hidden||el.style.display==='none'||['minimized','closing'].includes(el.dataset.exState)||el.classList.contains('ex-parking')||el.classList.contains('ex-closing')||el.querySelector('.body')?.hidden){deferredRefresh.add(view);continue;}
        if(el.contains(document.activeElement)){deferredRefresh.add(view);continue;}
        deferredRefresh.delete(view);
        if(view==='reports'||view==='signals'||view==='entities')open(view);
        else if(view==='detail'&&selectedId)detail(selectedId);
      }} finally {refreshMode=false;}
    }
    return {open,refresh,reportData,exportReport:download,findPoint,findLegacy};
  }
  global.AtlasExperienceWorkspaces={mount};
})(window);
