/* ATLAS cartography: geographic overlays, one existing render loop, no network.
 * Coordinate contract: GeoJSON is [longitude, latitude]; all other arrays [latitude, longitude].
 * The geographic reference may be real. Every synthetic metric retains its provenance.
 */
(function () {
  'use strict';
  const TAU=Math.PI*2, RAD=Math.PI/180, DEG=180/Math.PI;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)), finite=(n,d=0)=>Number.isFinite(Number(n))?Number(n):d;
  const wrap=n=>((n+180)%360+360)%360-180;
  const DEFAULT_PALETTE=['#3f78bc','#58d4c0','#e5e885','#f6a35f','#f16c72'];
  const animatedIds=new Set(['flows','routes','trajectories','wind','ocean']);
  const seed=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)/4294967295;};
  const vec=p=>{const a=p[0]*RAD,b=p[1]*RAD,c=Math.cos(a);return[c*Math.cos(b),Math.sin(a),c*Math.sin(b)];};
  function between(a,b,t){const u=vec(a),v=vec(b),d=clamp(u[0]*v[0]+u[1]*v[1]+u[2]*v[2],-1,1),theta=Math.acos(d);if(theta<.00001)return[a[0]+(b[0]-a[0])*t,wrap(a[1]+wrap(b[1]-a[1])*t)];const den=Math.sin(theta),m=Math.sin((1-t)*theta)/den,n=Math.sin(t*theta)/den,x=m*u[0]+n*v[0],y=m*u[1]+n*v[1],z=m*u[2]+n*v[2];return[Math.atan2(y,Math.hypot(x,z))*DEG,Math.atan2(z,x)*DEG];}
  function distance(a,b){const u=vec(a),v=vec(b);return Math.acos(clamp(u[0]*v[0]+u[1]*v[1]+u[2]*v[2],-1,1));}
  function destination(a,bearing,km){const d=km/6371,la=a[0]*RAD,lo=a[1]*RAD,b=bearing*RAD,y=Math.asin(Math.sin(la)*Math.cos(d)+Math.cos(la)*Math.sin(d)*Math.cos(b)),x=lo+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(la),Math.cos(d)-Math.sin(la)*Math.sin(y));return[y*DEG,wrap(x*DEG)];}
  function rgba(hex,alpha){let h=String(hex||'#80d8ca').replace('#','');if(h.length===3)h=h.split('').map(x=>x+x).join('');if(!/^[a-f\d]{6}$/i.test(h))h='80d8ca';return`rgba(${parseInt(h.slice(0,2),16)},${parseInt(h.slice(2,4),16)},${parseInt(h.slice(4,6),16)},${clamp(alpha,0,1)})`;}
  function blend(a,b,t){const parse=x=>{let s=x.replace('#','');if(s.length===3)s=s.split('').map(c=>c+c).join('');return[parseInt(s.slice(0,2),16),parseInt(s.slice(2,4),16),parseInt(s.slice(4,6),16)];};const x=parse(a),y=parse(b);return'#'+x.map((v,i)=>Math.round(v+(y[i]-v)*t).toString(16).padStart(2,'0')).join('');}
  function ramp(t,palette){const a=palette?.length>1?palette:DEFAULT_PALETTE,k=clamp(t,0,.999999)*(a.length-1),i=Math.floor(k);return blend(a[i],a[i+1],k-i);}
  const coord=f=>{if(Array.isArray(f.centroid))return f.centroid;if(Array.isArray(f.center))return f.center;if(Number.isFinite(Number(f.lat))&&Number.isFinite(Number(f.lon)))return[Number(f.lat),Number(f.lon)];const ring=f.coordinates;if(Array.isArray(ring)&&ring.length&&typeof ring[0]?.[0]==='number'){let la=0,x=0,y=0;for(const p of ring){la+=p[0];x+=Math.cos(p[1]*RAD);y+=Math.sin(p[1]*RAD);}return[la/ring.length,Math.atan2(y,x)*DEG];}return[0,0];};
  function ringsOf(f){if(f.geometry){const g=f.geometry,flip=r=>r.map(p=>[p[1],p[0]]);if(g.type==='Polygon')return[g.coordinates.map(flip)];if(g.type==='MultiPolygon')return g.coordinates.map(p=>p.map(flip));}if(f.polygons)return f.polygons;if(f.coordinates?.length){if(typeof f.coordinates[0]?.[0]==='number')return[[f.coordinates]];if(typeof f.coordinates[0]?.[0]?.[0]==='number')return[f.coordinates];}return[];}
  function inside(point,ring){let yes=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if(((a.y>point.y)!==(b.y>point.y))&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)yes=!yes;}return yes;}
  function segmentDistance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}

  function create({dataset={}}={}){
    let last={},hits=[],counts={},env=null,context=null,def=null,indicator='activity',month=11,opacity=.68,cacheKey='',fieldCache=null;
    let _countries=dataset.countries||[],_stations=dataset.stations||dataset.samples||[],_routes=dataset.routes||[];
    let staticCanvas=null,staticCtx=null,staticKey='',staticHits=[],staticCounts={},staticInactive=[],pointCache=null,pointSignature='';
    const countryRings=new Map(_countries.map(f=>[f.id,ringsOf(f)]));
    function metric(f){
      if(indicator==='sales'&&f.imported){if(f.sales==null)return null;const n=Number(f.sales);return Number.isFinite(n)?n:null;}
      if(typeof env?.valueForPoint==='function'){const n=env.valueForPoint(f,indicator,month);if(n==null)return null;if(Number.isFinite(Number(n)))return Number(n);}
      const getter=dataset.metric||dataset.metricValue||dataset.valueFor;
      if(typeof getter==='function'){const n=getter(f,indicator,month);return n==null?null:Number.isFinite(Number(n))?Number(n):null;}
      let v=f.metrics?.[indicator];if(v&&typeof v==='object')v=v.value;
      if(v==null&&indicator==='sales'&&f.kind==='private')v=f.sales;
      if(v==null&&indicator==='wind'&&f.speed!=null)v=f.speed;
      if(v==null&&indicator==='activity')v=f.value??f.volume??f.weight;
      return v==null||!Number.isFinite(Number(v))?null:Number(v);
    }
    function normalized(v){return clamp((finite(v,def.min)-def.min)/(def.max-def.min||1),0,1);}
    const color=v=>ramp(normalized(v),def.palette||def.colors);
    function project(p,alt=1){const v=env.project(p[0],p[1],alt);return Array.isArray(v)?{x:v[0],y:v[1],z:v[2]}:v;}
    function inView(p,margin=30){return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.z>0&&p.x>-margin&&p.y>-margin&&p.x<env.width+margin&&p.y<env.height+margin;}
    function surfaceClip(){context.beginPath();if(env.flat)context.rect(env.cx-env.radius*1.85,env.cy-env.radius*(.96-(env.lat||0)*1.92/180),env.radius*3.7,env.radius*1.92);else context.arc(env.cx,env.cy,env.radius,0,TAU);context.clip();}
    function info(f,type,value=metric(f),center=coord(f),screen){return{id:f.id||`${type}-${seed(f.name)}`,name:f.name||f.label||type,type,value,unit:type==='borders'?'':def.unit||'',indicator,nature:type==='borders'?'public-geography':f.imported?'personal':f.nature==='geography'?'synthetic':f.nature||'synthetic',source:type==='borders'?(f.source||'Natural Earth'):(f.metricSource||f.source||'Jeu de démonstration ATLAS'),description:f.description||'',lat:center[0],lon:center[1],metrics:f.metrics||{},screen:screen?{x:screen.x,y:screen.y}:undefined,imported:!!f.imported,feature:f};}
    function addHit(entry){if(hits.length<2000)hits.push(entry);}
    function count(type,n=1){counts[type]=(counts[type]||0)+n;}
    function screenBounds(points,pad=0){let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;for(const p of points){x=Math.min(x,p.x);y=Math.min(y,p.y);r=Math.max(r,p.x);b=Math.max(b,p.y);}return{x:x-pad,y:y-pad,r:r+pad,b:b+pad};}
    function intersects(b){return b.r>=0&&b.b>=0&&b.x<=env.width&&b.y<=env.height;}
    function horizon(a,b){let left=a,right=b;const front=project(a).z>0;for(let i=0;i<12;i++){const mid=between(left,right,.5);if((project(mid).z>0)===front)left=mid;else right=mid;}return project(between(left,right,.5));}
    function polygon(ring){if(ring.length<3)return[];const out=[];let prev=ring[ring.length-1],pp=project(prev);for(const now of ring){const p=project(now);if(env.flat&&Math.abs(p.x-pp.x)>env.radius*1.85)return[];if((p.z>0)!==(pp.z>0))out.push(horizon(prev,now));if(p.z>0)out.push(p);prev=now;pp=p;}return out;}
    function strokeCoordinates(coords,{color:stroke='#72dfd0',width=1,dash=[],alpha=1,altitude=0,arc=false}={}){
      const paths=[],segments=[];let current=[],previous=null,previousCoord=null;context.beginPath();
      for(let i=0;i<coords.length;i++){const pos=coords[i],alt=1+(arc?Math.sin(Math.PI*i/Math.max(1,coords.length-1))*altitude:altitude),p=project(pos,alt),jump=env.flat&&previous&&Math.abs(p.x-previous.x)>env.radius*1.85;
        if(jump){if(current.length>1)paths.push(current);current=[];}
        if(p.z>0){if(!current.length){context.moveTo(p.x,p.y);current.push(p);}else{context.lineTo(p.x,p.y);segments.push([current[current.length-1],p]);current.push(p);}}
        else if(current.length){if(previousCoord&&!env.flat&&previous.z>0&&altitude===0){const end=horizon(previousCoord,pos);context.lineTo(end.x,end.y);current.push(end);}if(current.length>1)paths.push(current);current=[];}
        previous=p;previousCoord=pos;
      }
      if(current.length>1)paths.push(current);context.strokeStyle=stroke;context.lineWidth=width;context.globalAlpha=alpha;context.setLineDash(dash);context.stroke();context.setLineDash([]);context.globalAlpha=1;return{paths,segments};
    }
    function fillFeature(f,type,fill,stroke,alpha=.2,hit=true){const polygons=countryRings.get(f.id)||ringsOf(f),all=[];context.beginPath();for(const rings of polygons){for(const ring of rings){const ps=polygon(ring);if(ps.length<3||!intersects(screenBounds(ps)))continue;context.moveTo(ps[0].x,ps[0].y);for(let i=1;i<ps.length;i++)context.lineTo(ps[i].x,ps[i].y);context.closePath();all.push(ps);}}
      if(!all.length)return false;context.fillStyle=fill;context.globalAlpha=alpha*opacity;context.fill('evenodd');context.globalAlpha=1;
      if(stroke)for(const rings of polygons)for(const ring of rings)strokeCoordinates(ring,{color:stroke,width:type==='parcels'?.8:.85,alpha:opacity*.9});
      count(type);if(hit){const center=coord(f),p=project(center),flat=all.flat();addHit({type:'polygon',rings:all,bounds:screenBounds(flat),info:info(f,type,metric(f),center,p)});}return true;
    }

    function countryLayer(){const fill=env.enabled.has('choropleth'),borders=env.enabled.has('borders');if(!fill&&!borders)return;
      for(const f of _countries){const v=metric(f);if(fill&&v!=null)fillFeature(f,'choropleth',color(v),null,.38,true);if(borders){let drawn=false;for(const rings of countryRings.get(f.id)||[])for(const ring of rings){const r=strokeCoordinates(ring,{color:'#b9e3d9',width:.72,alpha:opacity*.58});drawn=drawn||r.paths.some(p=>intersects(screenBounds(p)));}if(drawn){count('borders');if(!fill){const all=(countryRings.get(f.id)||[]).flatMap(rings=>rings.map(polygon)).filter(p=>p.length>=3);if(all.length)addHit({type:'polygon',rings:all,bounds:screenBounds(all.flat()),info:info(f,'borders',null,coord(f),project(coord(f)))});}}}}
    }
    function sourcePoints(){if(pointCache)return pointCache;const base=Array.isArray(env.points)?env.points:_stations;pointCache=indicator==='sales'?base.filter(p=>p.kind==='private'&&(p.sales!=null||p.metrics?.sales!=null)):base.filter(p=>p.kind!=='city');return pointCache;}
    function selectedSamples(limit=Infinity){const list=sourcePoints(),result=[];const stride=1;for(let i=0;i<list.length;i+=stride){const f=list[i],v=metric(f);if(v==null)continue;const center=coord(f),p=project(center);if(inView(p,90))result.push({f,p,v,center});}return result;}
    function heatmap(samples){const reels=samples.filter(s=>s.v!=null&&Number.isFinite(s.v));if(!reels.length||!def||def.connu===false){last.inactive.push({id:'heatmap',reason:def&&def.connu===false?'Indicateur absent de la liste · aucune valeur réelle à dessiner.':'Aucune valeur réelle pour cet indicateur · pas de surface de chaleur.'});return;}context.save();surfaceClip();context.globalCompositeOperation='source-over';let n=0;for(const s of reels){const t=normalized(s.v),radius=clamp(env.radius*.065*(.6+t),11,100),g=context.createRadialGradient(s.p.x,s.p.y,0,s.p.x,s.p.y,radius);g.addColorStop(0,rgba(color(s.v),(.2+t*.42)*opacity));g.addColorStop(.4,rgba(color(s.v),(.08+t*.18)*opacity));g.addColorStop(1,rgba(color(s.v),0));context.fillStyle=g;context.fillRect(s.p.x-radius,s.p.y-radius,radius*2,radius*2);if(n%3===0)addHit({type:'circle',x:s.p.x,y:s.p.y,r:Math.min(radius*.5,18),info:info(s.f,'heatmap',s.v,s.center,s.p)});n++;}count('heatmap',n);context.restore();}
    function hexbin(samples){const step=clamp(5/Math.sqrt(Math.max(1,env.zoom)),.0015,6),bins=new Map();for(const f of sourcePoints()){const v=metric(f);if(v==null)continue;const c=coord(f),row=Math.round(c[0]/(step*1.5)),la=row*step*1.5,cs=Math.max(.15,Math.cos(la*RAD)),lonStep=step*Math.sqrt(3)/cs,col=Math.round(c[1]/lonStep-(row%2)*.5),key=row+':'+col;let b=bins.get(key);if(!b){b={id:'hex-'+key,name:'Maille · '+la.toFixed(2)+'°',lat:la,lon:(col+(row%2)*.5)*lonStep,sum:0,n:0,nature:f.imported?'personal':'synthetic'};bins.set(key,b);}b.sum+=v;b.n++;}let n=0;for(const b of bins.values()){const center=[b.lat,b.lon],p=project(center);if(!inView(p,50))continue;const v=indicator==='sales'?b.sum:b.sum/b.n,ring=Array.from({length:7},(_,i)=>destination(center,i*60,step*111)),ps=polygon(ring);if(ps.length<3)continue;context.beginPath();context.moveTo(ps[0].x,ps[0].y);for(let i=1;i<ps.length;i++)context.lineTo(ps[i].x,ps[i].y);context.closePath();context.fillStyle=rgba(color(v),opacity*(.14+normalized(v)*.48));context.strokeStyle=rgba(color(v),opacity*.8);context.lineWidth=.7;context.fill();context.stroke();addHit({type:'polygon',rings:[ps],bounds:screenBounds(ps),info:{...info(b,'hexbin',v,center,p),description:`${b.n} observations agrégées · ${indicator==='sales'?'somme':'moyenne'} de la maille`}});n++;}count('hexbin',n);}
    function glyphs(samples){const bubbles=env.enabled.has('bubbles'),columns=env.enabled.has('columns');let n=0;for(const s of samples){const t=normalized(s.v),c=color(s.v),r=3+Math.sqrt(t)*15;if(bubbles){context.fillStyle=rgba(c,opacity*.16);context.strokeStyle=rgba(c,opacity);context.lineWidth=1.1;context.beginPath();context.arc(s.p.x,s.p.y,r,0,TAU);context.fill();context.stroke();context.beginPath();context.arc(s.p.x,s.p.y,1.8,0,TAU);context.fillStyle=c;context.fill();count('bubbles');addHit({type:'circle',x:s.p.x,y:s.p.y,r,info:info(s.f,'bubbles',s.v,s.center,s.p)});}
        if(columns){const h=6+t*62,w=3+2*t,lean=clamp((s.p.x-env.cx)/Math.max(1,env.radius),-1,1)*h*.4,x=s.p.x,y=s.p.y,tx=x+lean,ty=y-h;context.beginPath();context.moveTo(x-w,y);context.lineTo(x+w,y);context.lineTo(tx+w,ty);context.lineTo(tx-w,ty);context.closePath();const g=context.createLinearGradient(x,y,tx,ty);g.addColorStop(0,rgba(c,opacity*.15));g.addColorStop(1,rgba(c,opacity*.8));context.fillStyle=g;context.fill();context.strokeStyle=rgba(c,opacity);context.lineWidth=.6;context.stroke();context.fillStyle='#eaffdf';context.fillRect(tx-w,ty-1,w*2,2);count('columns');addHit({type:'polygon',rings:[[{x:x-w,y},{x:x+w,y},{x:tx+w,y:ty},{x:tx-w,y:ty}]],bounds:{x:Math.min(x,tx)-w-4,y:ty-4,r:Math.max(x,tx)+w+4,b:y+4},info:info(s.f,'columns',s.v,s.center,s.p)});}n++;}}
    function contourGrid(){const key=indicator+':'+month+':'+pointSignature;if(key===cacheKey&&fieldCache)return fieldCache;const list=sourcePoints().filter(p=>metric(p)!=null),stride=1,samples=list.filter((_,i)=>i%stride===0).map(p=>({c:coord(p),v:normalized(metric(p))})),step=7.5,rows=19,cols=49,grid=[];for(let y=0;y<rows;y++){const row=[];for(let x=0;x<cols;x++){const la=-67.5+y*step,lo=-180+x*step;let sum=0,weight=0;for(const s of samples){const a=(la-s.c[0]),b=wrap(lo-s.c[1])*Math.max(.2,Math.cos(la*RAD)),w=1/(25+a*a+b*b);sum+=s.v*w;weight+=w;}row.push(weight?sum/weight:0);}grid.push(row);}const result=[];for(const level of [.22,.36,.5,.64,.78]){const lines=[];for(let y=0;y<rows-1;y++)for(let x=0;x<cols-1;x++){const corners=[[y,x],[y,x+1],[y+1,x+1],[y+1,x]],cross=[];for(let e=0;e<4;e++){const a=corners[e],b=corners[(e+1)%4],va=grid[a[0]][a[1]],vb=grid[b[0]][b[1]];if((va>=level)===(vb>=level))continue;const t=(level-va)/(vb-va);cross.push([-67.5+(a[0]+(b[0]-a[0])*t)*step,-180+(a[1]+(b[1]-a[1])*t)*step]);}if(cross.length===2)lines.push(cross);else if(cross.length===4){lines.push(cross.slice(0,2),cross.slice(2));}}result.push({level,lines});}cacheKey=key;fieldCache=result;return result;}
    function contours(){const groups=contourGrid();for(const group of groups){const v=def.min+(def.max-def.min)*group.level,c=color(v);let label=null,countLines=0;context.beginPath();for(const pair of group.lines){const a=project(pair[0]),b=project(pair[1]);if(a.z<=.02||b.z<=.02||env.flat&&Math.abs(a.x-b.x)>env.radius*1.85)continue;if(!inView(a,20)&&!inView(b,20))continue;context.moveTo(a.x,a.y);context.lineTo(b.x,b.y);countLines++;if(!label&&a.x>env.width*.3&&a.x<env.width*.7&&a.y>env.height*.22&&a.y<env.height*.72)label=a;}context.strokeStyle=rgba(c,opacity*.92);context.lineWidth=1.25;context.stroke();count('contours',countLines);if(label){const labelText=Math.round(v)+' '+def.unit;context.font='11px system-ui';context.fillStyle='rgba(3,18,24,.9)';const width=context.measureText(labelText).width+10;context.fillRect(label.x-5,label.y-11,width,16);context.fillStyle=c;context.fillText(labelText,label.x,label.y+1);}}}
    function densify(coords,arc=false){const out=[];for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],steps=Math.max(2,Math.min(70,Math.ceil(distance(a,b)*30)));for(let j=0;j<steps;j++)out.push(between(a,b,j/steps));}if(coords.length)out.push(coords[coords.length-1]);return out;}
    function lineHit(f,type,result,value,center){const paths=result.paths.filter(p=>intersects(screenBounds(p,5)));if(!paths.length)return;const all=paths.flat();addHit({type:'line',paths,bounds:screenBounds(all,7),info:info(f,type,value,center,all[Math.floor(all.length/2)])});}
    function transports(){let indexes={flows:0,routes:0,trajectories:0};for(const f of _routes){const type=f.kind==='flow'?'flows':f.kind==='trajectory'?'trajectories':'routes';if(!env.enabled.has(type))continue;const coords=f.coordinates||[],ds=densify(coords);if(ds.length<2)continue;const mid=ds[Math.floor(ds.length/2)],metricValue=metric(f),value=metricValue??finite(f.volume,50),strength=metricValue==null?clamp(finite(f.volume,50)/100,0,1):normalized(metricValue),c=type==='flows'?'#9adfbb':type==='routes'?'#eac884':'#b0a0f5',arc=type==='flows',altitude=arc?Math.min(.2,distance(ds[0],ds[ds.length-1])*.1):0,width=type==='flows'?1+strength*2.8:type==='routes'?1.6:1.3,result=strokeCoordinates(ds,{color:c,width,alpha:opacity*(type==='flows'?.6:.88),dash:type==='trajectories'?[3,5]:type==='routes'?[9,3]:[],altitude,arc});if(!result.paths.some(p=>intersects(screenBounds(p))))continue;indexes[type]++;count(type);lineHit(f,type,result,value,mid);
        const phase=env.time*.000025+seed(f.id),progress=((phase%1)+1)%1,steps=type==='flows'?3:1;
        for(let j=0;j<steps;j++){const t=(progress+j/steps)%1,index=Math.min(ds.length-1,Math.floor(t*(ds.length-1))),p=project(ds[index],1+(arc?Math.sin(Math.PI*t)*altitude:0));if(!inView(p))continue;context.fillStyle=type==='trajectories'?'#e5ddff':'#e2ffdb';context.shadowColor=c;context.shadowBlur=env.width<700?0:8;context.beginPath();context.arc(p.x,p.y,type==='trajectories'?3.6:2.2,0,TAU);context.fill();context.shadowBlur=0;if(type==='trajectories'){context.strokeStyle=rgba(c,.5);context.lineWidth=.8;context.beginPath();context.arc(p.x,p.y,8,0,TAU);context.stroke();addHit({type:'circle',x:p.x,y:p.y,r:12,info:{...info(f,type,value,ds[index],p),description:'Position animée sur une trajectoire synthétique · '+Math.round(t*100)+' % du parcours'}});}}
      }}
    function fluids(type){const nodes=dataset.fields?.[type]||dataset[type]||[],budget=Infinity,stride=1,ocean=type==='ocean',base=ocean?'#63aaf1':'#9be9df';let n=0;for(let i=0;i<nodes.length;i+=stride){const f=nodes[i],center=coord(f),p=project(center);if(p.z<-.1)continue;const u=finite(f.u,4),v=finite(f.v,2),mag=Math.hypot(u,v)||1,length=ocean?5:9,phase=env.time*(ocean?.000055:.0001)*(.35+clamp(mag/(ocean?4:100),0,2))+seed(f.id||i),start=(phase%1+1)%1,coords=[];for(let k=0;k<=12;k++){const t=(k/12-.5)*length,curve=Math.sin(t*.6+seed(f.id||i)*TAU)*.45;coords.push([clamp(center[0]+t*v/mag+curve,-82,82),wrap(center[1]+t*u/mag/Math.max(.25,Math.cos(center[0]*RAD)))]);}const all=densify(coords),result=strokeCoordinates(all,{color:base,width:.65,alpha:opacity*.18});if(!result.paths.some(path=>intersects(screenBounds(path))))continue;const a=Math.floor(start*Math.max(1,all.length-9)),tail=all.slice(a,a+9),res=strokeCoordinates(tail,{color:ocean?'#75b9f7':'#c8f4e3',width:ocean?1.25:1,alpha:opacity*.88});const tip=tail.length?project(tail[tail.length-1]):null;if(tip&&inView(tip)){context.fillStyle=rgba(base,opacity);context.beginPath();context.arc(tip.x,tip.y,1.25,0,TAU);context.fill();}if(n%4===0){lineHit({...f,name:f.name||(ocean?'Courant marin illustratif':'Champ de vent illustratif'),source:f.source||'Champ vectoriel synthétique',nature:'synthetic'},type,res,finite(f.speed,mag),center);if(hits.length&&hits[hits.length-1].info.type===type){hits[hits.length-1].info.unit='km/h';hits[hits.length-1].info.description='Direction issue du champ vectoriel synthétique · animation pédagogique';}}n++;}count(type,n);}
    function zones(){const activeZones=dataset.zones||[];if(env.enabled.has('zones'))for(const f of activeZones.filter(x=>x.kind!=='coverage')){const v=metric(f)??finite(f.value,50),c=f.color||'#f0b56d';fillFeature(f,'zones',c,c,.16,true);const center=coord(f),p=project(center);if(inView(p)&&env.zoom>1.4){context.font='11px system-ui';context.fillStyle=rgba('#ffddac',.9);context.fillText(f.name||'Zone',p.x+6,p.y-7);}}
      if(env.enabled.has('coverage')){let features=dataset.coverage||activeZones.filter(x=>x.kind==='coverage');if(!features.length)features=_stations.map(f=>({...f,name:'Couverture illustrative · '+f.name,radiusKm:160}));for(const f of features){const center=coord(f),radius=finite(f.radiusKm,120),p=project(center);if(p.z<-.05)continue;for(const k of [1,.67,.33]){const ring=Array.from({length:49},(_,i)=>destination(center,i*360/48,radius*k)),poly=polygon(ring);if(poly.length<3||!intersects(screenBounds(poly)))continue;context.beginPath();context.moveTo(poly[0].x,poly[0].y);poly.slice(1).forEach(p=>context.lineTo(p.x,p.y));context.closePath();context.fillStyle=rgba('#a6e9b4',opacity*.045);context.fill();context.strokeStyle=rgba('#c8ef91',opacity*(k===1?.88:.35));context.lineWidth=k===1?1.15:.7;context.setLineDash(k===1?[4,4]:[]);context.stroke();context.setLineDash([]);if(k===1){count('coverage');addHit({type:'polygon',rings:[poly],bounds:screenBounds(poly),info:{...info(f,'coverage',radius,center,p),unit:'km',description:'Rayon géodésique illustratif, sans calcul routier ni promesse de desserte'}});}}}}
    }
    function parcelContext(){
      if(env.zoom<400)return;
      const list=(dataset.parcels||[]).map(f=>({f,ring:ringsOf(f)[0]?.[0]})).filter(x=>x.ring?.length);
      if(!list.length)return;
      let minLat=90,maxLat=-90,minLon=180,maxLon=-180;const rows=new Map(),cols=new Map();
      for(const {ring} of list){const a=Math.min(...ring.map(p=>p[0])),b=Math.max(...ring.map(p=>p[0])),c=Math.min(...ring.map(p=>p[1])),d=Math.max(...ring.map(p=>p[1]));minLat=Math.min(minLat,a);maxLat=Math.max(maxLat,b);minLon=Math.min(minLon,c);maxLon=Math.max(maxLon,d);rows.set(a.toFixed(6),{min:a,max:b});cols.set(c.toFixed(6),{min:c,max:d});}
      const padLat=.00085,padLon=.0013,ring=[[minLat-padLat,minLon-padLon],[minLat-padLat,maxLon+padLon],[maxLat+padLat,maxLon+padLon],[maxLat+padLat,minLon-padLon]],ps=polygon(ring);
      if(ps.length<3||!intersects(screenBounds(ps)))return;
      context.beginPath();context.moveTo(ps[0].x,ps[0].y);ps.slice(1).forEach(p=>context.lineTo(p.x,p.y));context.closePath();context.fillStyle='#0c202b';context.globalAlpha=.94;context.fill();context.globalAlpha=1;context.strokeStyle='#416976';context.lineWidth=1;context.stroke();
      const sortedRows=[...rows.values()].sort((a,b)=>a.min-b.min),sortedCols=[...cols.values()].sort((a,b)=>a.min-b.min);
      for(let i=1;i<sortedRows.length;i++){const y=(sortedRows[i-1].max+sortedRows[i].min)/2;strokeCoordinates([[y,minLon-padLon*.8],[y,maxLon+padLon*.8]],{color:'#46707b',width:1.3,alpha:.55,dash:[4,7]});}
      for(let i=1;i<sortedCols.length;i++){const x=(sortedCols[i-1].max+sortedCols[i].min)/2;strokeCoordinates([[minLat-padLat*.7,x],[maxLat+padLat*.7,x]],{color:'#46707b',width:1.2,alpha:.55,dash:[4,7]});}
      const title=project([maxLat+padLat*.6,minLon]);if(inView(title)){context.font='11px system-ui';context.fillStyle='#a7c9cc';context.fillText('QUARTIER SCHÉMATIQUE · PARCELLES FICTIVES',title.x,title.y);}
      if(env.zoom>3500){const street=project([minLat-padLat*.45,(minLon+maxLon)/2]);if(inView(street)){context.font='11px system-ui';context.textAlign='center';context.fillStyle='#718f9c';context.fillText('Voie de démonstration · aucune référence cadastrale',street.x,street.y);context.textAlign='left';}}
    }
    function parcels(){parcelContext();let tiny=0,drawn=0;for(const f of dataset.parcels||[]){const polygons=ringsOf(f),first=polygons[0]?.[0];if(!first)continue;const ps=polygon(first);if(ps.length<3)continue;const b=screenBounds(ps);if(!intersects(b))continue;if((b.r-b.x)<2||(b.b-b.y)<2){tiny++;continue;}const usageColors={commerce:'#e9d88b',résidentiel:'#75c8bd',residentiel:'#75c8bd',logistique:'#a79be7',activité:'#71a6d6',activite:'#71a6d6',parc:'#91ce88',mixte:'#ca9ec8'};const v=metric(f),c=v==null?(f.color||usageColors[String(f.usage).toLowerCase()]||'#75c8bd'):color(v);if(fillFeature(f,'parcels',c,'#e6f5d3',.34,true)){drawn++;if(b.r-b.x>28&&b.b-b.y>18){const p=project(coord(f));context.font='10px system-ui';context.fillStyle='#e9f5e0';context.textAlign='center';context.fillText(String(f.label||f.id).replace(/^parcel-/,'P.').slice(0,12),p.x,p.y+(b.b-b.y>33?-3:3));if(b.r-b.x>42&&b.b-b.y>33&&v!=null){context.font='10px system-ui';context.fillStyle=rgba('#e9f5e0',.7);context.fillText(Math.round(v)+(def.unit==='%'?' %':''),p.x,p.y+10);}context.textAlign='left';}}}if(!drawn)last.inactive.push({id:'parcels',reason:tiny?'Parcelles plus petites que deux pixels : rapprochez la vue.':'Les parcelles de démonstration se trouvent à Paris. Utilisez le préréglage Parcelles.'});}

    function staticLayers(){
      context.save();context.globalAlpha=1;context.lineCap='round';context.lineJoin='round';surfaceClip();countryLayer();
      const samples=['heatmap','bubbles','columns'].some(id=>env.enabled.has(id)) ? selectedSamples() : [];
      if(env.enabled.has('heatmap'))heatmap(samples);if(env.enabled.has('hexbin'))hexbin(samples);if(env.enabled.has('contours'))contours();
      zones();if(env.enabled.has('parcels'))parcels();context.restore();
      context.save();glyphs(samples);context.restore();
    }
    function render(ctx,options={}){
      context=ctx;
      env={width:ctx.canvas?.clientWidth||ctx.canvas?.width||1000,height:ctx.canvas?.clientHeight||ctx.canvas?.height||700,cx:500,cy:350,radius:300,zoom:1,flat:false,year:2026,month:11,time:0,motion:false,opacity:.68,enabled:new Set(['borders','heatmap','flows']),...options};
      env.enabled=env.enabled instanceof Set?env.enabled:new Set(env.enabled||[]);if(typeof env.project!=='function')return;
      indicator=env.indicator||'activity';month=clamp(Math.floor(finite(env.month,11)),0,11);
      const defs=dataset.indicators;
      const connu=Array.isArray(defs)?defs.find(d=>d.id===indicator):defs?.[indicator];
      def={min:0,max:100,...(connu||{id:indicator,label:indicator,unit:'indice',palette:DEFAULT_PALETTE})};
      // Un indicateur retiré de la liste n'a pas de valeurs : aucune surface de
      // chaleur ne doit être peinte pour lui.
      def.connu=!!connu;
      if(def.range){def.min=def.range[0];def.max=def.range[1];}
      // Données réelles : l'échelle vient du relevé lui-même, pas de l'indicateur
      // de démonstration. Sinon toutes les mailles saturent une même couleur.
      if(env.range&&Number.isFinite(env.range.min)&&Number.isFinite(env.range.max)&&env.range.max>env.range.min){
        def.min=env.range.min;def.max=env.range.max;if(env.range.unit)def.unit=env.range.unit;
      }
      opacity=clamp(finite(env.opacity,.68),0,1);hits=[];counts={};pointCache=null;
      // Live layers supply a revision for their immutable surface snapshot.
      // Mutable imports and standalone callers also need positional invalidation.
      if (env.surfaceRevision != null) {
        pointSignature='live:'+env.surfaceRevision;
      } else {
        let signature=2166136261;
        for(const p of sourcePoints()){
          const [lat,lon]=coord(p);
          const text=[p.id,lat,lon,metric(p),p.name,p.source,p.unit,p.readAt].join(':')+'|';
          for(let i=0;i<text.length;i++)signature=Math.imul(signature^text.charCodeAt(i),16777619);
        }
        pointSignature='points:'+(signature>>>0);
      }
      pointSignature+=':'+def.min+':'+def.max+':'+def.unit;
      last={drawn:0,counts,active:[...env.enabled],indicator,range:[def.min,def.max],unit:def.unit||'',note:'Valeurs de démonstration · frontières géographiques de référence',thematic:[...env.enabled].some(id=>['heatmap','hexbin','contours','choropleth','bubbles','columns','parcels'].includes(id)),inactive:[],animated:env.motion&&[...env.enabled].some(id=>animatedIds.has(id))};
      const fixedIds=[...env.enabled].filter(id=>!animatedIds.has(id)&&id!=='routes').sort().join(','),basis=[[0,0],[45,90],[-45,-90]].map(c=>{const p=project(c);return[p.x,p.y,p.z].join(':');}).join('|');
      const pixelRatio=Math.min(2,Math.max(1,finite(ctx.getTransform?.()?.a,1))),cw=Math.ceil(env.width*pixelRatio),ch=Math.ceil(env.height*pixelRatio);
      const key=[env.width,env.height,env.cx,env.cy,env.radius,env.flat,env.lat,env.lon,env.zoom,env.density,basis,fixedIds,indicator,month,opacity,pointSignature,pixelRatio].join('|');
      if(!staticCanvas){try{staticCanvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(cw,ch):typeof document!=='undefined'?document.createElement('canvas'):null;staticCtx=staticCanvas?.getContext('2d');}catch{staticCanvas=null;}}
      if(staticCanvas&&staticCtx){
        if(key!==staticKey){
          if(staticCanvas.width!==cw)staticCanvas.width=cw;if(staticCanvas.height!==ch)staticCanvas.height=ch;
          staticCtx.setTransform(pixelRatio,0,0,pixelRatio,0,0);staticCtx.clearRect(0,0,env.width,env.height);context=staticCtx;staticLayers();
          staticKey=key;staticHits=hits.slice();staticCounts={...counts};staticInactive=last.inactive.slice();
        }else{hits=staticHits.slice();counts={...staticCounts};last.inactive=staticInactive.slice();}
        context=ctx;ctx.drawImage(staticCanvas,0,0,cw,ch,0,0,env.width,env.height);
      }else staticLayers();
      context=ctx;ctx.save();ctx.lineCap='round';ctx.lineJoin='round';surfaceClip();if(env.enabled.has('wind'))fluids('wind');if(env.enabled.has('ocean'))fluids('ocean');ctx.restore();
      ctx.save();transports();ctx.restore();
      last.counts=counts;last.drawn=Object.values(counts).reduce((a,b)=>a+b,0);
      if(!last.thematic)last.note='Couleurs par représentation · mouvements et quantités de démonstration';
      if(indicator==='sales'&&!sourcePoints().length&&[...env.enabled].some(id=>['heatmap','hexbin','bubbles','columns'].includes(id)))last.inactive.push({id:'sales',reason:'Activez vos données privées ou importez un fichier de ventes pour afficher ces symboles.'});
      if(indicator==='sales'&&sourcePoints().some(p=>p.imported))last.note='Ventes importées : montants locaux conservés ; autres objets de démonstration.';
      last.surfaceKey=pointSignature;
      return last;
    }
    function pick(x,y){const p={x,y},candidates=[];const consider=(h,geometry,distance,area)=>candidates.push({hit:h.info,type:geometry==='polygon'?h.info?.type:geometry,geometry,distance,area:geometry==='polygon'&&Number.isFinite(area)?area:0});
      for(let i=hits.length-1;i>=0;i--){const h=hits[i];if(h.type==='circle'){const d=Math.hypot(x-h.x,y-h.y);if(d<=h.r+3)consider(h,'point',Math.max(0,d-h.r),0);continue;}const b=h.bounds;if(b&&(x<b.x||x>b.r||y<b.y||y>b.b))continue;if(h.type==='polygon'){let yes=false;for(const ring of h.rings)if(inside(p,ring))yes=!yes;if(yes)consider(h,'polygon',0,b?Math.max(1,(b.r-b.x)*(b.b-b.y)):Infinity);}else if(h.type==='line'){let best=Infinity;for(const path of h.paths)for(let j=1;j<path.length;j++){const d=segmentDistance(p,path[j-1],path[j]);if(d<best)best=d;}if(best<6)consider(h,'line',best,0);}}
      const order=window.ATLAS_SELECTION_ORDER,chosen=order?.choose?order.choose(candidates):candidates.sort((a,b)=>a.distance-b.distance)[0];return chosen?chosen.hit:null;}
    return{render,pick,summary:()=>({...last,counts:{...counts}}),setData(next){dataset=next||{};_countries=dataset.countries||[];_stations=dataset.stations||dataset.samples||[];_routes=dataset.routes||[];countryRings.clear();_countries.forEach(f=>countryRings.set(f.id,ringsOf(f)));cacheKey='';fieldCache=null;staticKey='';pointCache=null;}};
  }
  window.AtlasCartography={create,palette:DEFAULT_PALETTE};
})();
