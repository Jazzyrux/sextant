/* Visite locale des repères choisis sur la carte. Aucun chargement réseau. */
(() => {
  'use strict';
  let dispose;
  const valid = p => p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 &&
    Number.isFinite(p.lon) && Math.abs(p.lon)<=180;
  function stops() {
    const seen = new Set();
    return [selected, ...pins].filter(p=>{
      if (!valid(p)) return false;
      const key=JSON.stringify([p.layerId,p.id,p.name,p.lat,p.lon]);
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
  }
  function provenance(p) {
    const raw=p.source||p.provenance;
    const source=typeof raw==='string'?raw:raw?.name||raw?.label||raw?.title;
    const kind=p.imported?'Import local':p.demo||p.nature==='synthetic'?'Démonstration':
      p.nature==='real'?'Relevé':p.kind==='city'?'Repère géographique':'Repère';
    const stamp=p.readAt==null?null:new Date(p.readAt);
    return [kind,source||'Source non renseignée',stamp&&Number.isFinite(+stamp)?stamp.toLocaleDateString('fr-FR'):null].filter(Boolean).join(' · ');
  }
  const style=`<style>
    #panel-explore .tour {display:grid;gap:10px;overflow-wrap:anywhere}
    #panel-explore .tour header {display:block;cursor:auto;padding:0;border:0}
    #panel-explore .tour strong {display:block;font-size:1.1rem}
    #panel-explore .tour small {display:block;line-height:1.5}
    #panel-explore .tour nav {display:flex;gap:5px}
    #panel-explore .tour button {min-height:44px;min-width:44px;padding:6px;line-height:1.2}
    #panel-explore .tour nav button {flex:1}
    #panel-explore .tour button:disabled {opacity:.5;cursor:default}
    #panel-explore .tour [data-tour=play] {background:#c9f98c;color:#132312;font-weight:bold}
    #panel-explore .tour [aria-current=step] {border-color:#9ee9d2;color:#9ee9d2}
    #panel-explore .tour .stops {display:flex;gap:6px;flex-wrap:wrap}
    #panel-explore .tour .stops button {flex:1}
    @media(max-width:750px){#panel-explore .body{padding:10px}#panel-explore .tour{gap:6px}#panel-explore .tour button{font-size:13px}}
  </style>`;
  window.atlasExplore=()=>{
    dispose?.();
    const start={lat,lon,zoom,place,selected};
    const route=stops();
    const win=panel('explore','Visite guidée','');
    const body=win.querySelector('.body');
    body.hidden=false;
    let index=0,timer=null,motion=null,done=false,closed=false;
    const paused=()=>timer===null;
    function draw(){
      if (closed) return;
      const p=route[index];
      const previous=body.querySelector(':focus')?.dataset.tour;
      const disabled=condition=>condition?'disabled':'';
      body.innerHTML=style+'<section class="tour">'+(p?`
        <header aria-live="polite">
          <small>Étape ${index+1} sur ${route.length} · ${done?'Visite terminée':paused()?'Pause':'Lecture'}</small>
          <strong>${esc(p.name||p.id||'Lieu sélectionné')}</strong>
          <small>${esc(p.country||'')} ${p.lat.toFixed(5)}°, ${p.lon.toFixed(5)}°</small>
          <small>${esc(provenance(p))}</small>
        </header>
        <nav aria-label="Lecture de la visite">
          <button data-tour="prev" ${disabled(index===0)}>Précédent</button>
          <button data-tour="play">${route.length===1?'Centrer':done?'Rejouer':paused()?'Lecture':'Pause'}</button>
          <button data-tour="next" ${disabled(index===route.length-1)}>Suivant</button>
        </nav>
        <div class="stops">${route.map((r,i)=>`<button data-tour="${i}" title="${esc(r.name)}" aria-label="${esc((i+1)+' · '+(r.name||r.id||'Lieu'))}" ${index===i?'aria-current="step"':''}>${i+1}</button>`).join('')}</div>
        <nav><button data-tour="home">Retour au départ</button><button data-tour="refresh">Actualiser les étapes</button></nav>
      `:'<p>Sélectionne un lieu sur la carte et épingle les étapes à visiter, puis actualise le parcours.</p><button data-tour="refresh">Actualiser les étapes</button>')+'</section>';
      if(previous)body.querySelector('[data-tour="'+previous+'"]')?.focus({preventScroll:true});
    }
    function stop(cancel=false){
      clearTimeout(timer);timer=null;
      if(cancel&&motion&&anim===motion)anim=null;
      motion=null;
    }
    function go(i){
      index=i;done=false;
      if(spinning){spinning=false;$('spin').classList.remove('active')}
      focus(route[i],Math.min(4000,Math.max(3.5,start.zoom)));
      motion=anim;
    }
    function advance(){
      if(closed||!win.isConnected||win.dataset.exState==='closing')return dispose();
      if(win.hidden||body.hidden||document.hidden||win.dataset.exState==='minimized'||
        selected!==route[index]||(anim&&anim!==motion)){stop(true);draw();return}
      if(index===route.length-1){stop();done=true}
      else{go(index+1);timer=setTimeout(advance,6000)}
      draw();
    }
    function interrupt(){
      if(!paused()||motion){stop(true);draw()}
    }
    const watcher=new MutationObserver(()=>{
      if(!win.isConnected||win.dataset.exState==='closing')dispose();
      else if(win.hidden||body.hidden||win.dataset.exState==='minimized')interrupt();
    });
    watcher.observe(win,{attributes:true,attributeFilter:['hidden','data-ex-state']});
    watcher.observe(body,{attributes:true,attributeFilter:['hidden']});
    if(win.parentElement)watcher.observe(win.parentElement,{childList:true});
    document.addEventListener('visibilitychange',interrupt);
    const canvas=$('overlay');
    const gestures=['pointerdown','touchstart','wheel','keydown'];
    gestures.forEach(type=>canvas.addEventListener(type,interrupt,{passive:true}));
    dispose=()=>{
      if(closed)return;
      closed=true;stop(true);watcher.disconnect();body.onclick=null;
      document.removeEventListener('visibilitychange',interrupt);
      gestures.forEach(type=>canvas.removeEventListener(type,interrupt));
    };
    body.onclick=e=>{
      const action=e.target.closest('[data-tour]')?.dataset.tour;
      if(action===undefined||closed)return;
      if(action==='refresh')return window.atlasExplore();
      if(!route.length)return;
      if(action==='play'&&!paused()){stop();draw();return}
      stop(true);
      if(action==='home'){
        focus({lat:start.lat,lon:start.lon,name:start.place},start.zoom);
        selected=start.selected;place=start.place;updateMetrics();
        index=0;done=false;
      }else if(action==='play'){
        go(done?0:index);
        if(route.length>1)timer=setTimeout(advance,6000);
      }else{
        const target=action==='next'?index+1:action==='prev'?index-1:Number(action);
        if(!route[target])return;
        go(target);
      }
      draw();
    };
    draw();
  };
})();
