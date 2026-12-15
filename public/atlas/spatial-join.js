/* Point-in-zone join in lon/lat. Count observations once, irrespective of
 * overlapping features. The published Géorisques and GISCO readers flatten
 * polygon rings in parts. Even/odd parity preserves holes and nested islands
 * in valid non-overlapping multipolygons. Edges, including hole rims, count.
 * Invalid here means malformed coordinates, empty or degenerate rings.
 * This is not a topological repair or a geodesic containment test. */
(() => {
  'use strict';
  const EPS = 1e-10;
  const number = x => typeof x === 'number' || (typeof x === 'string' && x.trim()) ? Number(x) : NaN;
  const lon = p => number(Array.isArray(p) ? p[0] : p?.lon ?? p?.lng);
  const lat = p => number(Array.isArray(p) ? p[1] : p?.lat);
  const valid = (x,y) => Math.abs(x)<=180 && Math.abs(y)<=90;
  const width = 3600;
  const col = x => Math.min(width-1,Math.max(0,Math.floor((x+180)*10)));
  const row = y => Math.min(1799,Math.max(0,Math.floor((y+90)*10)));

  function groups(feature) {
    if (Array.isArray(feature?.parts)) return [feature.parts];
    const geom = feature?.geometry && typeof feature.geometry==='object' ? feature.geometry : feature;
    const c = geom?.coordinates;
    if (!Array.isArray(c)) return null;
    if (geom.type==='MultiPolygon') return c;
    if (geom.type && geom.type!=='Polygon') return null;
    return [c];
  }

  // Index the points, then stream features one at a time. Avoid duplicating
  // millions of polygon vertices. Only one ring has a temporary coordinate buffer.
  function* compute(points, polygons) {
    if (!Array.isArray(points) || !Array.isArray(polygons)) throw new TypeError('Deux tableaux sont nécessaires');
    const grid = new Map(), n=points.length;
    const next = new Int32Array(n), inside = new Uint8Array(n);
    const flags = new Uint8Array(n), touched = [];
    let invalid=0, invalidPolygons=0, total=0, ops=0;
    for (let i=0;i<n;i++) {
      if (++ops%2048===0) yield;
      const p=points[i], x=lon(p), y=lat(p);
      if (!valid(x,y)) { invalid++; continue; }
      const key = row(y)*width+col(x);
      next[i]=grid.get(key)??-1;
      grid.set(key,i);
    }
    function* cells(lo,hi,bottom,top){
      const left=col(lo),right=col(hi);
      if((right-left+1)*(top-bottom+1)>grid.size){
        for(const [key,head] of grid){
          if(++ops%2048===0)yield -1;
          const r=Math.floor(key/width), c=key%width;
          if(r>=bottom&&r<=top&&c>=left&&c<=right)yield head;
        }
      }else{
        for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){
          if(++ops%2048===0)yield -1;
          const head=grid.get(y*width+x);
          if(head!=null) yield head;
        }
      }
    }
    for (const feature of polygons) {
      if(++ops%2048===0) yield;
      const sets=groups(feature);
      if(!sets?.length){invalidPolygons++;continue}
      let bad=false;
      // bit 1: parity in current polygon, 2: boundary, 4: in an earlier
      // polygon of this feature, 8: in the list to commit after validation.
      featureLoop: for(const rings of sets){
        if(!Array.isArray(rings)||!rings.length){bad=true;break}
        for(const ring of rings){
          if(!Array.isArray(ring)||ring.length<3){bad=true;break featureLoop}
          const size=ring.length, coords=new Float64Array(size*2);
          let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,area=0;
          for(let k=0;k<size;k++){
            if(++ops%2048===0) yield;
            let x=lon(ring[k]), y=lat(ring[k]);
            if(!valid(x,y)){bad=true;break featureLoop}
            if(k){
              const prev=coords[2*k-2];
              x+=360*Math.round((prev-x)/360);
              area+=(prev-coords[0])*(y-coords[1])-(coords[2*k-1]-coords[1])*(x-coords[0]);
            }
            coords[2*k]=x;coords[2*k+1]=y;
            minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
          }
          if(!area || maxX-minX>=360){bad=true;break featureLoop}
          // Two windows when an unwrapped ring crosses the antimeridian.
          for(let shift=-360;shift<=360;shift+=360){
            const lo=minX-shift-EPS,hi=maxX-shift+EPS;
            if(lo>180||hi< -180)continue;
            for(const head of cells(lo,hi,row(minY-EPS),row(maxY+EPS))){
              if(head===-1){yield;continue}
              for(let i=head;i!==-1;i=next[i]){
                if(++ops%2048===0)yield;
                if(inside[i] || (flags[i]&6))continue;
                const x=lon(points[i])+shift,y=lat(points[i]);
                if(x<minX-EPS||x>maxX+EPS||y<minY-EPS||y>maxY+EPS)continue;
                let hit=0;
                for(let k=0,j=size-1;k<size;j=k++){
                  if(++ops%4096===0)yield;
                  const a=coords[2*j],b=coords[2*j+1],c=coords[2*k],d=coords[2*k+1];
                  if(y<Math.min(b,d)-EPS||y>Math.max(b,d)+EPS)continue;
                  const cross=(x-a)*(d-b)-(y-b)*(c-a);
                  if(Math.abs(cross)<=EPS*(Math.abs(d-b)+Math.abs(c-a)) &&
                    x>=Math.min(a,c)-EPS&&x<=Math.max(a,c)+EPS){hit=2;break}
                  if((b>y)!==(d>y) && (d>b ? cross<0 : cross>0))hit^=1;
                }
                if(!hit)continue;
                if(!flags[i])touched.push(i);
                flags[i]=(flags[i]^hit)|8;
              }
            }
          }
        }
        if(sets.length>1)for(const i of touched){
          if(++ops%4096===0)yield;
          if(flags[i]&7)flags[i]=12;
        }
      }
      if(bad)invalidPolygons++;
      for(const i of touched){
        if(++ops%4096===0)yield;
        if(!bad && (flags[i]&7)){inside[i]=1;total++}
        flags[i]=0;
      }
      touched.length=0;
    }
    return {inside:total,outside:n-invalid-total,invalid,invalidPolygons};
  }
  function join(points,polygons){
    const iterator=compute(points,polygons);
    let state;
    do {state=iterator.next()} while(!state.done);
    return state.value;
  }
  join.async=async (points,polygons,{signal}={})=>{
    const iterator=compute(points,polygons);
    for(;;){
      if(signal?.aborted)throw signal.reason??new DOMException('Interrompu','AbortError');
      const start=performance.now();
      do {
        const state=iterator.next();
        if(state.done)return state.value;
      }while(performance.now()-start<7);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  };
  window.atlasSpatialJoin=join;
})();
