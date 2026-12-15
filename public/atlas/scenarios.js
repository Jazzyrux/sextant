/* One-step forecasts from an explicit, local time series. No network, storage
 * or inferred history from map points. Each validation fold refits on its past. */
(()=>{
  'use strict';
  const version='atlas-scenario-2';
  const maxRows=10000;
  const fmt=x=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:4}).format(x);
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function numeric(raw){
    const value=String(raw).trim().replace(',','.');
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)||!Number.isFinite(+value)||Math.abs(+value)>1e12)
      throw Error('Valeur numérique manquante ou hors limites (±10¹²).');
    return +value;
  }
  function cells(line,sep){
    const fields=[];
    let current='',quoted=false;
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(c==='"'){
        if(quoted&&line[i+1]==='"'){current+='"';i++}
        else quoted=!quoted;
      }else if(c===sep&&!quoted){fields.push(current.trim());current=''}
      else current+=c;
    }
    if(quoted)throw Error('Guillemets non fermés.');
    return [...fields,current.trim()];
  }
  function parse(text){
    if(text.length>2000000)throw Error('Limite de 2 Mo par série.');
    const lines=text.trim().split(/\r?\n/);
    const sep=lines[0].includes(';')?';':lines[0].includes('\t')?'\t':',';
    const [first,target,...factors]=cells(lines.shift(),sep);
    const labels=[first,target,...factors];
    if(first.toLowerCase()!=='date'||!target||factors.length>4||
       labels.some(s=>!s||s.length>80)||new Set(labels.map(s=>s.toLowerCase())).size!==labels.length)
      throw Error('En-tête attendu « date, cible » puis jusqu’à 4 facteurs de noms distincts.');
    if(lines.length<24||lines.length>maxRows)throw Error('Utilise entre 24 et 10 000 périodes consécutives.');
    let monthly,instant,previous,step;
    const rows=lines.map((line,i)=>{
      const [date,...values]=cells(line,sep);
      if(i===0){monthly=date.length===7;instant=date.includes('T')}
      const iso=instant?date:(monthly?date+'-01':date)+'T00:00:00Z';
      const ms=Date.parse(iso);
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(iso)||!Number.isFinite(ms)||
         new Date(ms).toISOString()!==iso.replace(/(\d\d:\d\d:\d\d)Z$/,'$1.000Z'))
        throw Error('Date invalide à la ligne '+(i+2)+'. Utilise AAAA-MM, AAAA-MM-JJ ou un horodatage UTC ISO terminé par Z.');
      const index=monthly?Number(date.slice(0,4))*12+Number(date.slice(5)):ms;
      if(i===1)step=index-previous;
      if(i&&(index-previous!==step||step<1||(monthly&&step!==1)))
        throw Error('Dates irrégulières, dupliquées ou non croissantes à la ligne '+(i+2)+'.');
      previous=index;
      if(values.length!==1+factors.length)throw Error('Colonnes manquantes ou en trop à la ligne '+(i+2)+'.');
      try{return {date,y:numeric(values[0]),x:values.slice(1).map(numeric)}}
      catch(error){throw Error('Ligne '+(i+2)+' · '+error.message)}
    });
    const next=monthly?new Date(rows.at(-1).date+'-01T00:00:00Z'):new Date(previous+step);
    if(monthly)next.setUTCMonth(next.getUTCMonth()+1);
    if(next.getUTCFullYear()>9999)throw Error('Période suivante hors limites.');
    const cadence=monthly?'mensuelle':step%86400000===0?(step/86400000)+' jour(s)':(step/1000)+' s';
    return {target,factors,rows,next:instant?next.toISOString():next.toISOString().slice(0,monthly?7:10),cadence};
  }

  // Standardize inside the training fold. Ridge penalty 1 only on slopes.
  function fit(rows,n){
    const k=rows[0].x.length;
    const means=Array(k).fill(0),scale=Array(k).fill(0);
    let center=0;
    for(let i=0;i<n;i++){
      center+=(rows[i].y-center)/(i+1);
      for(let j=0;j<k;j++)means[j]+=(rows[i].x[j]-means[j])/(i+1);
    }
    for(let i=0;i<n;i++)for(let j=0;j<k;j++)scale[j]+=(rows[i].x[j]-means[j])**2;
    for(let j=0;j<k;j++)scale[j]=Math.sqrt(scale[j]/n);
    const matrix=Array.from({length:k},()=>Array(k+1).fill(0));
    const z=Array(k);
    for(let i=0;i<n;i++){
      for(let j=0;j<k;j++)z[j]=scale[j]?(rows[i].x[j]-means[j])/scale[j]:0;
      for(let a=0;a<k;a++){
        for(let b=0;b<k;b++)matrix[a][b]+=z[a]*z[b];
        matrix[a][k]+=z[a]*(rows[i].y-center);
      }
    }
    for(let a=0;a<k;a++)matrix[a][a]++;
    for(let a=0;a<k;a++){
      const pivot=matrix[a][a];
      for(let b=a;b<=k;b++)matrix[a][b]/=pivot;
      for(let u=0;u<k;u++)if(u!==a){
        const c=matrix[u][a];
        for(let b=a;b<=k;b++)matrix[u][b]-=c*matrix[a][b];
      }
    }
    return {center,means,slopes:matrix.map((row,j)=>scale[j]?row[k]/scale[j]:0)};
  }
  function estimate(model,x){
    const result=x.reduce((sum,v,j)=>sum+(v-model.means[j])*model.slopes[j],model.center);
    if(!Number.isFinite(result))throw Error('Calcul instable. Vérifie les échelles numériques.');
    return result;
  }
  // OLS on the observed period index, without external predictors.
  function trend(rows,n){
    const midpoint=(n-1)/2;
    let mean=0,numerator=0,denominator=0;
    for(let i=0;i<n;i++)mean+=(rows[i].y-mean)/(i+1);
    for(let i=0;i<n;i++){
      numerator+=(i-midpoint)*(rows[i].y-mean);
      denominator+=(i-midpoint)**2;
    }
    const slope=numerator/denominator;
    return {mean,slope,midpoint,forecast:mean+slope*(n-midpoint)};
  }
  function evaluate(series){
    const {rows,factors}=series,n=rows.length;
    const holdout=Math.max(8,Math.min(24,Math.ceil(n/4)));
    const folds=[];
    for(let i=n-holdout;i<n;i++){
      // At t-1 neither the next response nor the next factors are known.
      const forecast=factors.length?estimate(fit(rows,i),rows[i-1].x):trend(rows,i).forecast;
      const actual=rows[i].y,baseline=rows[i-1].y;
      folds.push({date:rows[i].date,trainedThrough:rows[i-1].date,actual,baseline,forecast,
        error:Math.abs(actual-forecast),baselineError:Math.abs(actual-baseline)});
    }
    const mean=field=>folds.reduce((sum,f)=>sum+f[field],0)/holdout;
    const mae=mean('error'),baselineMAE=mean('baselineError');
    const p90=folds.map(f=>f.error).sort((a,b)=>a-b)[Math.ceil(holdout*0.9)-1];
    const ranges=factors.map((_,j)=>rows.reduce(([low,high],r)=>[Math.min(low,r.x[j]),Math.max(high,r.x[j])],[Infinity,-Infinity]));
    const method=factors.length?'ridge':'trend';
    return {method,model:factors.length?fit(rows,n):trend(rows,n),ranges,folds,mae,baselineMAE,p90,
      preferred:mae<baselineMAE?method:'persistence'};
  }
  function project(series,validation,values=[]){
    if(values.length!==series.factors.length)throw Error('Hypothèse manquante.');
    const last=series.rows.at(-1),x=values.map(numeric),outside=[];
    if(validation.method==='trend'){
      const forecast=validation.model.forecast;
      return {date:series.next,forecast,baseline:last.y,assumptions:[],effects:[],outside:[],
        historicalErrorBand:[forecast-validation.p90,forecast+validation.p90]};
    }
    const effects=x.map((v,j)=>{
      const [low,high]=validation.ranges[j];
      if(low===high&&v!==low)throw Error(series.factors[j]+' est constant. Effet inconnu hors de cette valeur.');
      if(v<low||v>high)outside.push(series.factors[j]);
      return (v-last.x[j])*validation.model.slopes[j];
    });
    const forecast=estimate(validation.model,x);
    const unchanged=estimate(validation.model,last.x);
    return {date:series.next,assumptions:x,forecast,unchanged,baseline:last.y,effects,outside,
      historicalErrorBand:outside.length?null:[forecast-validation.p90,forecast+validation.p90]};
  }
  function render(series,validation,scenario){
    const single=validation.method==='trend';
    const comparison=validation.preferred!=='persistence'?'Le modèle a mieux anticipé ces périodes.':
      validation.mae>validation.baselineMAE?'Modèle moins précis que la dernière valeur. Privilégie cette référence.':
      'Précisions identiques. Privilégie la dernière valeur.';
    const range=scenario.historicalErrorBand;
    const effects=series.factors.map((name,j)=>`<p>${esc(name)} · ${fmt(scenario.assumptions[j])} <b>${scenario.effects[j]>0?'+':''}${fmt(scenario.effects[j])}</b> sur la cible</p>`).join('');
    return `<section class="tile"><small>${esc(series.target)} · ${esc(scenario.date)} · ${single?'tendance linéaire':'scénario conditionnel'}</small>
      <div class="big">${fmt(scenario.forecast)}</div>
      <p>${single?'Pente par période · '+fmt(validation.model.slope):'Facteurs inchangés · '+fmt(scenario.unchanged)}<br>Dernière valeur observée · ${fmt(scenario.baseline)}</p>
      ${range?`<p>Repère d’erreur historique · ${fmt(range[0])} à ${fmt(range[1])}</p><small>± 90ᵉ percentile des erreurs absolues${single?'':' à facteurs inchangés'}. Cette plage ne garantit aucune probabilité de couverture du scénario.</small>`:
      `<p>Extrapolation hors historique pour ${esc(scenario.outside.join(', '))}. Plage d’erreur non publiée.</p>`}
      ${single?'<small>Projection de la tendance passée, sans correction saisonnière ni prise en compte des ruptures.</small>':`<details><summary>Contributions face aux facteurs inchangés</summary>${effects}<small>Associations statistiques. Les effets ne démontrent aucune causalité.</small></details>`}</section>
      <h3>Validation chronologique · ${validation.folds.length} périodes</h3>
      <p>Erreur absolue moyenne · modèle ${fmt(validation.mae)} / dernière valeur ${fmt(validation.baselineMAE)}</p>
      <p>${comparison}</p>
      <details><summary>Vérifier les prévisions passées</summary>
      <p>${single?'Droite ajustée par moindres carrés sur les périodes précédentes, puis extrapolée d’un pas.':'Régression linéaire régularisée, pénalité 1. À chaque date, standardisation et ajustement sur le passé seul. Les facteurs sont maintenus à leur dernière valeur connue. Les hypothèses personnalisées ne sont pas validées par ce test.'}</p>
      <div style="overflow:auto"><table><thead><tr><th>Date</th><th>Observé</th><th>Modèle</th><th>Réf.</th></tr></thead><tbody>
      ${validation.folds.map(f=>`<tr><td>${esc(f.date)}</td><td>${fmt(f.actual)}</td><td>${fmt(f.forecast)}</td><td>${fmt(f.baseline)}</td></tr>`).join('')}
      </tbody></table></div></details>`;
  }
  window.atlasScenarios=()=>open();
  window.atlasScenariosFromHistory=csv=>open(csv);
  function open(history){
    const p=selected||{name:'Centre de la carte',lat,lon};
    const context={name:String(p.name||'Sélection'),lat:p.lat,lon:p.lon,layerId:p.layerId??null};
    const host=panel('scenarios','Scénarios locaux',`<section style="overflow-wrap:anywhere">
      <h2>Prévoir la période suivante</h2>
      <small>${esc(context.name)} · repère cartographique uniquement. Vérifie que ta série couvre ce lieu. Aucun envoi au serveur.</small>
      <label style="display:block;margin-top:12px">Importer un CSV<input type="file" accept=".csv,.tsv,text/csv" data-series-file></label>
      <label>Ou coller une série<textarea data-series-text rows="5" maxlength="2000000" placeholder="date,ventes,prix,visiteurs" style="display:block;width:100%;box-sizing:border-box;resize:vertical;color:inherit;background:var(--panel);padding:8px;border:1px solid var(--line)"></textarea></label>
      <small>24 à 10 000 périodes régulières et croissantes. Première colonne date (AAAA-MM, AAAA-MM-JJ ou UTC ISO Z), deuxième colonne cible, puis jusqu’à 4 facteurs numériques. Sans facteur, tendance linéaire. Séparer par virgule, point-virgule ou tabulation.</small>
      <div class="row"><button data-fit style="min-height:44px">Valider la série</button><button data-clear style="min-height:44px">Effacer</button></div>
      <p role="status" data-info></p><div data-controls></div><div data-result></div>
      <button data-export hidden style="min-height:44px">Exporter le dossier JSON avec les observations</button>
      </section>`);
    const body=host.querySelector('.body');
    body.hidden=false;
    const get=name=>body.querySelector('[data-'+name+']');
    const file=get('series-file'),input=get('series-text'),info=get('info'),controls=get('controls'),result=get('result'),save=get('export');
    let series,validation,scenario,source='Saisie locale',revision=0;
    function reset(){
      revision++;
      series=validation=scenario=null;
      controls.innerHTML=result.innerHTML=info.textContent='';
      save.hidden=true;
    }
    input.oninput=()=>{reset();file.value='';source='Saisie locale'};
    get('clear').onclick=()=>{input.value='';input.oninput()};
    file.onchange=async()=>{
      const chosen=file.files[0];
      if(!chosen)return;
      reset();input.value='';
      const request=revision;
      try{
        if(chosen.size>2000000)throw Error('Limite de 2 Mo par fichier.');
        const text=await chosen.text();
        if(request!==revision)return;
        input.value=text;source=chosen.name;info.textContent='Fichier lu. Valide la série pour calculer.';
      }catch(e){if(request===revision)info.textContent=e.message}
    };
    function update(){
      save.hidden=true;result.innerHTML='';scenario=null;
      try{
        scenario=project(series,validation,series.factors.length?Array.from(controls.querySelectorAll('input'),el=>el.value):[]);
        info.textContent=source+' · '+series.rows.length+' périodes · '+series.cadence+' · '+series.rows[0].date+' à '+series.rows.at(-1).date;
        result.innerHTML=render(series,validation,scenario);
        save.hidden=false;
      }catch(e){info.textContent=e.message}
    }
    get('fit').onclick=()=>{
      reset();
      try{
        series=parse(input.value);
        validation=evaluate(series);
        if(!series.factors.length){
          controls.oninput=null;
          update();
          return;
        }
        controls.innerHTML='<h3>Hypothèses pour '+esc(series.next)+'</h3>'+series.factors.map((name,j)=>{
          const [min,max]=validation.ranges[j];
          return `<label style="display:block">${esc(name)} <small>Observé · ${fmt(min)} à ${fmt(max)}</small><input type="text" inputmode="decimal" value="${series.rows.at(-1).x[j]}" style="min-height:44px"></label>`;
        }).join('')+'<button style="min-height:44px">Revenir aux dernières valeurs</button>';
        controls.oninput=update;
        controls.querySelector('button').onclick=()=>{
          controls.querySelectorAll('input').forEach((el,j)=>{el.value=series.rows.at(-1).x[j]});
          update();
        };
        update();
      }catch(e){info.textContent=e.message}
    };
    save.onclick=()=>{
      if(!series||!validation||!scenario)return;
      const data={version,source,context,series,validation,scenario,createdAt:new Date().toISOString(),
        method:validation.method==='trend'?'OLS trend on period index. Expanding one-step folds. Historical absolute errors, not a confidence interval.':'Ridge, penalty 1. Expanding one-step folds with lagged factors. Historical absolute errors, not a confidence interval.'};
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
      link.download='atlas-scenario-'+series.next.replaceAll(':','-')+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),2000);
    };
    if(history!==undefined){
      reset();
      if(typeof history!=='string'||history.length>2000000){
        info.textContent='Historique invalide ou supérieur à 2 Mo.';
        return false;
      }
      source='Historique territorial';
      input.value=history;
      get('fit').onclick();
      return !!scenario;
    }
  }
})();
