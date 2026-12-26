/* ATLAS: continuous navigation around the retained globe. No extra render loop. */
(function (global) {
  'use strict';
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const icons = {
    back:'<path d="M15 5 8 12l7 7M9 12h12"/>',
    focus:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="4"/>',
    command:'<path d="M8 8V5a3 3 0 1 0-3 3h14a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H5a3 3 0 1 0 3 3V8Z"/>',
    globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/>',
    grid:'<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>',
    link:'<path d="M10 7 8 5a4 4 0 0 0-6 6l5 5a4 4 0 0 0 6 0m1 1 2 2a4 4 0 0 0 6-6l-5-5a4 4 0 0 0-6 0M8 8l8 8"/>',
    pin:'<path d="m8 3 9 3-3 4 2 6-6-2-4 3-1-7zm2 11-7 7"/>',
    bell:'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zm5 3h4"/>',
    ruler:'<path d="m3 16 13-13 5 5L8 21zm6-6 2 2m2-6 2 2m-10 6 2 2"/>',
    file:'<path d="M6 3h8l4 4v14H6zm8 0v5h4M9 12h6m-6 4h6"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',
    chevron:'<path d="m9 5 7 7-7 7"/>',
    signal:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    source:'<path d="M6 3h12v18H6zm3 5h6m-6 4h6m-6 4h3"/>',
    collect:'<path d="M5 3h14v18l-7-4-7 4z"/>',
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.grid}</svg>`;
  const reduced = () => global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const defaults = [
    {id:'signals',label:'Signaux & événements',group:'Voir la carte',icon:'signal',hint:'Retrouver les événements sur le globe'},
    {id:'directory',label:'Répertoire des lieux & dossiers',group:'Voir la carte',icon:'grid',hint:'Parcourir les objets et leurs fiches'},
    {id:'relations',label:'Relations & dépendances',group:'Voir la carte',icon:'link',hint:'Afficher le voisinage de la sélection'},
    {id:'sources',label:'Sources & provenance',group:'Choisir ce qui s’affiche',icon:'source',hint:'Comprendre ce qui est réel ou démonstratif'},
    {id:'representations',label:'Représentations cartographiques',group:'Choisir ce qui s’affiche',icon:'globe',hint:'Composer surfaces, volumes et mouvements'},
    {id:'themes',label:'Thèmes & couches du monde',group:'Choisir ce qui s’affiche',icon:'grid',hint:'Retrouver les thèmes des versions précédentes'},
    {id:'layers',label:'Familles de données',group:'Choisir ce qui s’affiche',icon:'grid',hint:'Afficher ou masquer les données'},
    {id:'measure',label:'Mesurer une distance',group:'Mesurer',icon:'ruler',hint:'Lire les distances dans la scène'},
    {id:'zone',label:'Explorer une zone',group:'Mesurer',icon:'focus',hint:'Définir un périmètre et examiner son contenu'},
    {id:'rectangle',label:'Délimiter une zone rectangulaire',group:'Mesurer',icon:'focus',hint:'Sélectionner une emprise directement sur la carte'},
    {id:'compare-zones',label:'Comparer des territoires',group:'Mesurer',icon:'grid',hint:'Mettre les périmètres en regard'},
    {id:'compare',label:'Comparer des objets',group:'Mesurer',icon:'grid',hint:'Comparer la sélection et les fiches'},
    {id:'collections',label:'Mes collections',group:'Choisir ce qui s’affiche',icon:'collect',hint:'Reprendre les objets mis de côté'},
    {id:'watch',label:'Mes veilles locales',group:'Choisir ce qui s’affiche',icon:'bell',hint:'Suivre des règles dans ce prototype'},
    {id:'reports',label:'Préparer un dossier',group:'Choisir ce qui s’affiche',icon:'file',hint:'Assembler et exporter les éléments choisis'},
    {id:'private',label:'Distribution & ventes',group:'Choisir ce qui s’affiche',icon:'grid',hint:'Lire son activité dans la carte'},
    {id:'import',label:'Importer mes données',group:'Choisir ce qui s’affiche',icon:'source',hint:'CSV, JSON ou GeoJSON conservés localement'},
    {id:'save-scene',label:'Enregistrer cette scène',group:'Choisir ce qui s’affiche',icon:'pin',hint:'Conserver le cadrage et les représentations'},
    {id:'ai',label:'Questionner ATLAS',group:'Parler à l’assistant',icon:'signal',hint:'Assistant local dans le contexte du globe'},
    {id:'home',label:'Revenir au globe',group:'Voir la carte',icon:'globe',hint:'Retrouver le cadrage mondial'},
    {id:'shell-back',label:'Revenir au cadrage précédent',group:'Voir la carte',icon:'back',hint:'Parcourir son historique de navigation'},
    {id:'shell-immersion',label:'Basculer la vue immersive',group:'Voir la carte',icon:'focus',hint:'Effacer les informations périphériques'},
    {id:'shell-arrange',label:'Réorganiser les fenêtres',group:'Voir la carte',icon:'grid',hint:'Ranger les panneaux autour du globe'},
  ];

  function create(options = {}) {
    if (document.getElementById('experience-dock')?._atlasShell) return document.getElementById('experience-dock')._atlasShell;
    const records = new Map();
    const pinPositions = new Map();
    const attachedCards = new WeakSet();
    let tickAt = 0, contextSignature = '', sequence = 0, lastCameraKey = '', cameraChangedAt = 0;
    let stableCamera = null, navigatingBackUntil = 0, immersive = false, destroyed = false;
    const history = [];
    const supplied = Array.isArray(options.commands) ? options.commands : [];
    const commands = supplied.length ? defaults.map(d => ({...d,...supplied.find(s=>s.id===d.id)})).concat(supplied.filter(s=>!defaults.some(d=>d.id===s.id))) : defaults;
    const getContext = () => options.getContext?.() || {};
    const byId = Object.fromEntries(commands.map(c=>[c.id,c]));

    const dock = document.createElement('nav');
    dock.id='experience-dock'; dock.className='ex-shell-dock'; dock.setAttribute('aria-label','Fenêtres de la scène'); dock.hidden=true;
    dock.innerHTML='<span class="ex-dock-label">Dans la scène</span><div class="ex-dock-items"></div><button type="button" class="ex-dock-arrange" aria-label="Réorganiser les fenêtres" title="Réorganiser les fenêtres">'+icon('grid')+'</button>';
    document.body.append(dock);

    const contextbar = document.createElement('aside');
    contextbar.id='experience-context'; contextbar.className='ex-contextbar'; contextbar.hidden=true; contextbar.setAttribute('aria-label','Actions sur la sélection');
    document.body.append(contextbar);

    const commandButton = document.createElement('button');
    commandButton.type='button'; commandButton.id='experience-command'; commandButton.title='Toutes les commandes · Ctrl / ⌘ J';
    commandButton.setAttribute('aria-label','Ouvrir les commandes · Ctrl ou Commande J'); commandButton.innerHTML=icon('command');
    const backButton = document.createElement('button');
    backButton.type='button'; backButton.id='experience-back'; backButton.title='Cadrage précédent'; backButton.setAttribute('aria-label','Revenir au cadrage précédent'); backButton.innerHTML=icon('back'); backButton.disabled=true;
    const immersionButton = document.createElement('button');
    immersionButton.type='button'; immersionButton.id='experience-immersion'; immersionButton.title='Vue immersive'; immersionButton.setAttribute('aria-label','Basculer la vue immersive'); immersionButton.setAttribute('aria-pressed','false'); immersionButton.innerHTML=icon('focus');
    const mini=document.querySelector('.mini');
    mini?.prepend(commandButton); mini?.append(backButton,immersionButton);

    const palette = document.createElement('div');
    palette.id='experience-palette'; palette.className='ex-palette-overlay'; palette.hidden=true;
    palette.innerHTML=`<section class="ex-palette" role="dialog" aria-modal="true" aria-label="Commandes ATLAS"><header><span>${icon('command')}<strong>Aller plus loin dans la scène</strong></span><button type="button" class="ex-palette-close" aria-label="Fermer les commandes">${icon('close')}</button></header><div class="ex-palette-search"><input type="search" id="experience-command-search" autocomplete="off" placeholder="Une action, une donnée, un outil…" aria-label="Chercher une commande"><kbd>Ctrl / ⌘ J</kbd></div><div class="ex-command-list" aria-label="Commandes disponibles"></div><footer><span>↑ ↓ pour parcourir · Entrée pour ouvrir</span><span>Échap pour revenir au globe</span></footer></section>`;
    document.body.append(palette);
    const paletteInput=palette.querySelector('input'), commandList=palette.querySelector('.ex-command-list');
    let paletteFocus=null, resultIndex=0, filteredCommands=[];

    function dismissEdges() {
      document.querySelectorAll('.edge').forEach(edge=>{
        if(!edge.classList.contains('open')&&!edge.matches(':hover')&&!edge.contains(document.activeElement))return;
        edge.classList.remove('open'); edge.classList.add('ex-edge-dismissed');
        edge.querySelector('.trigger')?.setAttribute('aria-expanded','false');
        const reset=()=>edge.classList.remove('ex-edge-dismissed');
        edge.addEventListener('pointerleave',reset,{once:true});
        edge.querySelector('.trigger')?.addEventListener('pointerdown',reset,{once:true});
        setTimeout(()=>{if(!edge.matches(':hover'))reset()},850);
      });
      if(document.activeElement?.closest('.edge'))document.getElementById('overlay')?.focus({preventScroll:true});
    }
    function action(id, payload) {
      dismissEdges();
      if(id==='shell-back')return goBack();
      if(id==='shell-immersion')return toggleImmersion();
      if(id==='shell-arrange')return arrange();
      options.onAction?.(id,payload || {});
    }

    function addMenu(traySelector, title, ids, className) {
      const tray=document.querySelector(traySelector); if(!tray)return;
      const block=document.createElement('section'); block.className='ex-menu-block '+className;
      block.innerHTML=`<div class="ex-menu-heading"><h3>${escapeHTML(title)}</h3></div><div class="ex-menu-grid">${ids.map(id=>{const c=byId[id];return c?`<button type="button" data-ex-action="${escapeHTML(id)}">${icon(c.icon)}<span>${escapeHTML(c.label.replace('Répertoire des lieux & dossiers','Dossiers').replace('Sources & provenance','Sources').replace('Relations & dépendances','Relations').replace('Signaux & événements','Signaux').replace('Préparer un dossier','Dossiers de travail').replace('Mes veilles locales','Veilles').replace('Mes collections','Collections').replace('Comparer des territoires','Comparer des zones').replace('Mesurer une distance','Mesurer').replace('Explorer une zone','Une zone'))}</span></button>`:''}).join('')}</div>`;
      block.querySelectorAll('[data-ex-action]').forEach(button=>button.addEventListener('click',()=>action(button.dataset.exAction)));
      if(traySelector.includes('edgeLayers'))tray.insertBefore(block,tray.querySelector('#layers'));
      else tray.append(block);
    }
    addMenu('#edgeLayers .tray','Voir la carte',['signals','directory','relations'],'ex-explore-menu');
    addMenu('#edgeUser .tray','Choisir ce qui s’affiche',['collections','watch','reports'],'ex-personal-menu');
    addMenu('#edgeAction .tray','Mesurer',['measure','zone','compare-zones'],'ex-analysis-menu');

    // Quatre familles d'usage, dans cet ordre, au lieu d'une liste plate.
    const GROUP_ORDER=['Voir la carte','Choisir ce qui s’affiche','Parler à l’assistant','Mesurer'];
    const groupRank=c=>{const i=GROUP_ORDER.indexOf(c.group);return i<0?GROUP_ORDER.length:i;};

    function renderPalette() {
      const needle=normal(paletteInput.value);
      filteredCommands=commands.filter(c=>!needle||normal(c.label+' '+c.group+' '+(c.hint||'')).includes(needle));
      filteredCommands.sort((a,b)=>groupRank(a)-groupRank(b)||commands.indexOf(a)-commands.indexOf(b));
      resultIndex=Math.max(0,Math.min(resultIndex,filteredCommands.length-1));
      let currentGroup=null;
      commandList.innerHTML=filteredCommands.length?filteredCommands.map((c,i)=>{const heading=c.group!==currentGroup?`<div class="ex-command-group-heading" role="presentation">${escapeHTML(c.group||'ATLAS')}</div>`:'';currentGroup=c.group;return heading+`<button type="button" class="ex-command-row${i===resultIndex?' is-current':''}" data-command="${escapeHTML(c.id)}"><span class="ex-command-symbol">${icon(c.icon)}</span><span><strong>${escapeHTML(c.label)}</strong><small>${escapeHTML(c.hint||c.group||'')}</small></span><span class="ex-command-group">${escapeHTML(c.group||'ATLAS')}</span></button>`}).join(''):'<div class="ex-command-empty">Aucune commande ne correspond. Essayez « signaux », « zone » ou « ventes ».</div>';
      commandList.querySelectorAll('[data-command]').forEach(button=>button.addEventListener('click',()=>{
        closePalette();action(button.dataset.command);
      }));
    }
    function openPalette() {
      if(!palette.hidden)return closePalette();
      paletteFocus=document.activeElement;palette.hidden=false;document.body.classList.add('ex-palette-open');
      paletteInput.value='';resultIndex=0;renderPalette();paletteInput.focus({preventScroll:true});
    }
    function closePalette() {
      palette.hidden=true;document.body.classList.remove('ex-palette-open');
      if(paletteFocus instanceof HTMLElement&&paletteFocus.isConnected)paletteFocus.focus({preventScroll:true});
    }
    paletteInput.addEventListener('input',()=>{resultIndex=0;renderPalette()});
    paletteInput.addEventListener('keydown',event=>{
      if(event.key==='ArrowDown'||event.key==='ArrowUp') {
        event.preventDefault();resultIndex=(resultIndex+(event.key==='ArrowDown'?1:-1)+filteredCommands.length)%Math.max(1,filteredCommands.length);renderPalette();
        commandList.querySelector('.is-current')?.scrollIntoView({block:'nearest'});
      }else if(event.key==='Enter'&&filteredCommands[resultIndex]) {
        event.preventDefault();const id=filteredCommands[resultIndex].id;closePalette();action(id);
      }
    });
    palette.querySelector('.ex-palette-close').addEventListener('click',closePalette);
    palette.addEventListener('pointerdown',event=>{if(event.target===palette)closePalette()});
    function keydown(event) {
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='j') {event.preventDefault();event.stopImmediatePropagation();openPalette();return;}
      if(!palette.hidden&&event.key==='Escape') {event.preventDefault();event.stopImmediatePropagation();closePalette();return;}
      if(!palette.hidden&&event.key==='Tab') {
        const focusable=[...palette.querySelectorAll('button,input')].filter(e=>!e.disabled);
        const first=focusable[0],last=focusable.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
      }
    }
    document.addEventListener('keydown',keydown,true);
    commandButton.addEventListener('click',openPalette);

    function updateDock() {
      const rows=[...records.values()].filter(r=>!r.closing&&r.el.isConnected);
      dock.hidden=!rows.length;
      dock.querySelector('.ex-dock-items').innerHTML=rows.map(r=>`<div class="ex-dock-item ${r.minimized?'is-parked':'is-visible'}"><button type="button" data-ex-window="${escapeHTML(r.key)}" aria-pressed="${!r.minimized}" title="${escapeHTML((r.minimized?'Rouvrir ':'Mettre au premier plan ')+r.title)}"><span class="ex-dock-indicator"></span><span>${escapeHTML(r.title)}</span></button><button type="button" class="ex-dock-close" data-ex-close="${escapeHTML(r.key)}" aria-label="Fermer ${escapeHTML(r.title)}">×</button></div>`).join('');
      dock.querySelectorAll('[data-ex-window]').forEach(button=>button.onclick=()=>restorePanel(records.get(button.dataset.exWindow)));
      dock.querySelectorAll('[data-ex-close]').forEach(button=>button.onclick=()=>closePanel(records.get(button.dataset.exClose)));
      document.body.classList.toggle('ex-has-windows',!!rows.length);
    }
    function capacity() {return innerWidth>=1180?2:1;}
    function visibleRecords() {return [...records.values()].filter(r=>!r.minimized&&!r.closing&&r.el.isConnected).sort((a,b)=>b.order-a.order);}
    function raise(record) {
      if(!record)return;record.order=++sequence;
      // App listeners run first; this bubble listener reapplies a bounded stack.
      [...records.values()].filter(r=>!r.minimized&&r.el.isConnected).sort((a,b)=>a.order-b.order)
        .forEach((r,i)=>{r.el.style.zIndex=String(70+Math.min(i,39));});
    }
    function place(record, slot=0) {
      if(record.manual||innerWidth<=750)return;
      const width=Math.min(innerWidth<1180?390:410,innerWidth-40);
      record.el.style.width=width+'px';record.el.style.top='92px';record.el.style.bottom='auto';
      record.el.style.left=slot===0?'auto':'20px';record.el.style.right=slot===0?'68px':'auto';
    }
    function trimPanels(keep) {
      const rows=visibleRecords().filter(r=>r!==keep), keepCount=capacity()-1;
      rows.slice(Math.max(0,keepCount)).forEach(minimizePanel);
      if(!keep.manual)place(keep,0);
      rows.slice(0,Math.max(0,keepCount)).forEach((r,i)=>{if(!r.manual)place(r,i+1)});
    }
    function registerPanel(el,key,title,handlers={}) {
      if(!el)return el;
      let record=records.get(key);
      if(record&&record.el!==el){clearTimeout(record.timer);records.delete(key);record=null;}
      if(!record) {
        const legacyClose=el.querySelector('header .x')?.onclick;
        record={el,key,title:title||key,onClose:handlers.onClose||(typeof legacyClose==='function'?()=>legacyClose():null),minimized:false,closing:false,manual:false,order:++sequence,timer:null};records.set(key,record);
        el.classList.add('ex-managed');el.dataset.exWindow=key;el.dataset.exState='visible';el.setAttribute('tabindex','-1');
        const header=el.querySelector('header');
        header?.addEventListener('pointerdown',event=>{if(!event.target.closest('button')&&innerWidth>750){record.manual=true;el.classList.add('ex-dragging')}});
        const endDrag=()=>el.classList.remove('ex-dragging');header?.addEventListener('pointerup',endDrag);header?.addEventListener('pointercancel',endDrag);
        el.addEventListener('pointerdown',()=>raise(record));
        const focusButton=document.createElement('button');focusButton.type='button';focusButton.className='ex-window-focus';focusButton.title='Agrandir ce panneau';focusButton.setAttribute('aria-label','Agrandir ce panneau');focusButton.innerHTML=icon('focus');
        focusButton.onclick=()=>{
          const expanded=el.classList.toggle('ex-window-expanded');focusButton.setAttribute('aria-pressed',String(expanded));focusButton.title=expanded?'Réduire ce panneau':'Agrandir ce panneau';
          focusButton.setAttribute('aria-label',focusButton.title);record.manual=false;
          if(expanded&&innerWidth>750){visibleRecords().filter(r=>r!==record).forEach(minimizePanel);el.style.width=Math.min(660,innerWidth-88)+'px';el.style.left='auto';el.style.right='68px'}else place(record,0);
          raise(record);updateDock();
        };
        const headerButtons=header?.querySelector('div');if(headerButtons)headerButtons.prepend(focusButton);
      }
      record.title=title||record.title;if(handlers.onClose)record.onClose=handlers.onClose;
      const close=el.querySelector('header .x'), min=el.querySelector('header .min');
      if(close){close.onclick=()=>closePanel(record);close.setAttribute('aria-label','Fermer '+record.title)}
      if(min){min.onclick=()=>minimizePanel(record);min.title='Ranger dans la barre des fenêtres';min.setAttribute('aria-label','Réduire '+record.title)}
      if(record.minimized||record.el.hidden||record.closing)restorePanel(record);
      else {raise(record);trimPanels(record);updateDock();}
      return el;
    }
    function restorePanel(record) {
      if(!record)return;clearTimeout(record.timer);record.closing=false;record.minimized=false;
      record.el.hidden=false;record.el.dataset.exState='visible';record.el.classList.remove('ex-parking','ex-closing');record.el.classList.add('ex-restoring');
      const body=record.el.querySelector('.body');if(body)body.hidden=false;
      record.timer=setTimeout(()=>record.el.classList.remove('ex-restoring'),220);
      raise(record);trimPanels(record);updateDock();
    }
    function minimizePanel(record) {
      if(!record||record.minimized||record.closing)return;
      clearTimeout(record.timer);record.minimized=true;record.el.dataset.exState='minimized';record.el.classList.remove('ex-restoring');record.el.classList.add('ex-parking');
      record.timer=setTimeout(()=>{if(record.minimized){record.el.hidden=true;record.el.classList.remove('ex-parking')}},reduced()?0:170);
      updateDock();
    }
    function closePanel(record) {
      if(!record||record.closing)return;clearTimeout(record.timer);record.closing=true;record.el.dataset.exState='closing';record.el.classList.add('ex-closing');
      const finish=()=>{records.delete(record.key);record.onClose?.();record.el.remove();updateDock()};
      if(record.minimized||reduced())finish();else record.timer=setTimeout(finish,160);
      updateDock();
    }
    function arrange() {
      visibleRecords().forEach((r,i)=>{r.manual=false;r.el.classList.remove('ex-window-expanded');if(i<capacity())place(r,i);else minimizePanel(r)});updateDock();
    }
    dock.querySelector('.ex-dock-arrange').addEventListener('click',arrange);

    function attachCards() {
      document.querySelectorAll('#cards .floatcard').forEach(el=>{
        if(attachedCards.has(el))return;attachedCards.add(el);el.classList.add('ex-draggable-card');
        const id=el.id.replace(/^card-/,''),header=el.querySelector('header');if(!header)return;
        let moving=null;
        header.title='Déplacer la fiche';
        header.addEventListener('pointerdown',event=>{
          if(event.target.closest('button'))return;
          const r=el.getBoundingClientRect();moving={dx:event.clientX-r.left,dy:event.clientY-r.top};
          header.setPointerCapture(event.pointerId);el.classList.add('ex-card-moving');event.preventDefault();
        });
        header.addEventListener('pointermove',event=>{
          if(!moving)return;
          const rect=el.getBoundingClientRect(),position=clampCard(event.clientX-moving.dx,event.clientY-moving.dy,rect.width,rect.height);
          pinPositions.set(id,{x:position.x/innerWidth,y:position.y/innerHeight});el.style.left=position.x+'px';el.style.top=position.y+'px';
          options.onAction?.('shell-card-moved',{id});
        });
        const end=()=>{moving=null;el.classList.remove('ex-card-moving')};header.addEventListener('pointerup',end);header.addEventListener('pointercancel',end);
        header.addEventListener('dblclick',event=>{if(!event.target.closest('button')){pinPositions.delete(id);options.onAction?.('shell-card-moved',{id})}});
      });
    }
    function clampCard(x,y,width,height) {return{x:Math.max(8,Math.min(innerWidth-width-8,x)),y:Math.max(innerWidth<751?110:74,Math.min(innerHeight-height-125,y))};}
    function positionCard(id,position) {
      const p=pinPositions.get(id),width=position.width||230,height=position.height||160;
      if(p)return clampCard(p.x*innerWidth,p.y*innerHeight,width,height);
      const original=clampCard(position.x,position.y,width,height);
      if(innerWidth<751)return original;
      const obstacles=visibleRecords().map(record=>record.el.getBoundingClientRect());
      const overlap=(at,rect)=>Math.max(0,Math.min(at.x+width,rect.right+8)-Math.max(at.x,rect.left-8))*Math.max(0,Math.min(at.y+height,rect.bottom+8)-Math.max(at.y,rect.top-8));
      if(!obstacles.some(rect=>overlap(original,rect)))return original;
      const candidates=[original,...obstacles.flatMap(rect=>[clampCard(rect.left-width-12,original.y,width,height),clampCard(rect.right+12,original.y,width,height)])];
      const score=at=>obstacles.reduce((total,rect)=>total+overlap(at,rect),0)*100+Math.hypot(at.x-original.x,at.y-original.y);
      return candidates.sort((a,b)=>score(a)-score(b))[0];
    }
    const cardRoot=document.getElementById('cards'), cardObserver=new MutationObserver(attachCards);
    if(cardRoot)cardObserver.observe(cardRoot,{childList:true});attachCards();

    function snapshot(ctx=getContext()) {
      const camera=ctx.camera||{};
      if(![camera.lat,camera.lon,camera.zoom].every(Number.isFinite))return null;
      return{camera:{lat:camera.lat,lon:camera.lon,zoom:camera.zoom},place:ctx.place||'',lens:ctx.lens||'Globe',month:ctx.month,selectedId:ctx.selected?.id||null};
    }
    const cameraKey = s => {if(!s)return '';const precision=s.camera.zoom>100?6:s.camera.zoom>10?5:3;return[s.camera.lat.toFixed(precision),s.camera.lon.toFixed(precision),s.camera.zoom.toFixed(3),s.lens].join('|')};
    function pushHistory(s) {
      if(!s||cameraKey(history.at(-1))===cameraKey(s))return;
      history.push(s);if(history.length>24)history.shift();backButton.disabled=false;backButton.title='Revenir à '+(s.place||'la vue précédente');
    }
    function beforeCameraChange() {if(performance.now()<navigatingBackUntil)return;const s=snapshot();pushHistory(s);stableCamera=s;}
    function goBack() {
      const current=snapshot();let target=history.pop();while(target&&cameraKey(target)===cameraKey(current))target=history.pop();
      backButton.disabled=!history.length;if(!target)return;
      navigatingBackUntil=performance.now()+2000;stableCamera=target;lastCameraKey=cameraKey(target);cameraChangedAt=performance.now();
      options.restoreCamera?.(target);backButton.title=history.length?'Revenir à '+(history.at(-1).place||'la vue précédente'):'Aucun cadrage précédent';
    }
    backButton.addEventListener('click',goBack);
    function toggleImmersion(force) {
      immersive=typeof force==='boolean'?force:!immersive;document.body.classList.toggle('ex-immersive',immersive);
      immersionButton.classList.toggle('active',immersive);immersionButton.setAttribute('aria-pressed',String(immersive));
      immersionButton.title=immersive?'Retrouver les informations de la scène':'Vue immersive';
      if(immersive)visibleRecords().forEach(minimizePanel);
      return immersive;
    }
    immersionButton.addEventListener('click',()=>toggleImmersion());

    function updateContext(ctx) {
      const point=ctx.selected;const pins=Array.isArray(ctx.pins)?ctx.pins:[];
      const signature=[point?.id||'',point?.name||'',pins.length,ctx.place||''].join('|');if(signature===contextSignature)return;contextSignature=signature;
      contextbar.hidden=!point;
      if(!point)return;
      const actions=[['detail','Dossier','file'],['relations','Relations','link'],['collect','Garder','collect'],['watch','Suivre','bell'],['measure','Mesurer','ruler']];
      contextbar.innerHTML=`<span class="ex-context-name" title="${escapeHTML(point.name||'Sélection')}"><small>SÉLECTION</small><strong>${escapeHTML(point.name||'Objet cartographique')}</strong></span><div class="ex-context-actions">${actions.map(([id,label,glyph])=>`<button type="button" data-context-action="${id}" title="${label}" aria-label="${label} : ${escapeHTML(point.name||'sélection')}">${icon(glyph)}<span>${label}</span></button>`).join('')}</div><button type="button" class="ex-clear-selection" aria-label="Effacer la sélection" title="Effacer la sélection">×</button>`;
      contextbar.querySelectorAll('[data-context-action]').forEach(button=>button.onclick=()=>action(button.dataset.contextAction,{id:point.id,point}));
      contextbar.querySelector('.ex-clear-selection').onclick=()=>action('clear-selection');
    }
    function tick(time) {
      if(destroyed||time-tickAt<160)return;tickAt=time;
      const ctx=getContext();updateContext(ctx);
      for(const [key,record] of records){if(!record.el.isConnected){clearTimeout(record.timer);records.delete(key);updateDock()}}
      const shot=snapshot(ctx),key=cameraKey(shot);
      if(!stableCamera)stableCamera=shot;
      if(key!==lastCameraKey){lastCameraKey=key;cameraChangedAt=time}
      if(shot&&!ctx.animating&&!ctx.dragging&&time-cameraChangedAt>450&&cameraKey(stableCamera)!==key){
        if(time>=navigatingBackUntil)pushHistory(stableCamera);stableCamera=shot;
      }
    }
    function resize(){arrange();attachCards()}
    global.addEventListener('resize',resize);
    const api={registerPanel,tick,positionCard,beforeCameraChange,openPalette,toggleImmersion,arrange,goBack,closePalette,
      isPanelVisible(key){const record=records.get(key);return !!record&&!record.minimized&&!record.closing&&record.el.isConnected},
      minimize(key){minimizePanel(records.get(key))},
      minimizeAll(){visibleRecords().forEach(minimizePanel)},
      destroy(){destroyed=true;cardObserver.disconnect();document.removeEventListener('keydown',keydown,true);global.removeEventListener('resize',resize);records.forEach(r=>clearTimeout(r.timer));[dock,contextbar,palette,commandButton,backButton,immersionButton].forEach(el=>el.remove());document.querySelectorAll('.ex-menu-block').forEach(el=>el.remove());document.body.classList.remove('ex-immersive','ex-palette-open','ex-has-windows');}
    };
    dock._atlasShell=api;return api;
  }
  global.AtlasExperienceShell={create};
})(window);
