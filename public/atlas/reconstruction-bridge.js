// Read-only adapter. A source timestamp belongs to a record, never to the
// download of an entire layer. As in GEV snapshotTimeline, live is not replay.
(() => {
  'use strict';
  const text = v => typeof v === 'string' || Number.isFinite(v) ? String(v).trim() : '';
  const numeric = v => !!text(v) && Number.isFinite(Number(v));
  const valid = p => numeric(p?.lat) && numeric(p.lon) && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180;
  function link(value) {
    try {
      const u = new URL(value);
      return u.protocol==='https:' && !u.username && !u.password ? u.href : '';
    } catch { return ''; }
  }
  function date(value) {
    if (typeof value === 'number') {
      // Avoid mistaking years or a Unix seconds counter for epoch milliseconds.
      if (!Number.isSafeInteger(value) || value<1e11 || value>253402300799999) return '';
      return new Date(value).toISOString();
    }
    const s=text(value);
    if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(s)) return '';
    const day=s.slice(0,10);
    const ms=Date.parse(s);
    if (!Number.isFinite(ms) || new Date(day).toISOString().slice(0,10)!==day) return '';
    return s===day ? day : new Date(ms).toISOString();
  }

  // public/events/bhote-koshi-2026/event.json, imagery and viewpoints.corridor.
  // The witness recordings are undated and the 4170 s progression is schematic.
  function nepal() {
    const source='GeoPera · documentation de la crue';
    const url='https://github.com/geo-pera/bhotekoshi-2026-reconstruction';
    const imagery='https://vantor-opendata.s3.amazonaws.com/events/Nepal-Flooding-Aug-2026/';
    return {
      id:'bhote-koshi-2026',name:'Bhote Koshi · crue du 26 août 2026',date:'2026-08-26',
      lat:28.207,lon:85.3548,source,url,
      description:'Repère de cadrage de la vallée. Dates au jour près, sans heure ni trajet vérifié. Les images couvrent aussi la crue de juillet 2025. Sources Vantor et GeoPera sous CC BY-NC 4.0.',
      events:[
        {time:'2021-10-16',label:'Image de référence historique, cinq ans avant la crue.',source:'Vantor WorldView-2',url:imagery+'10300100C86CED00.tif'},
        {time:'2026-08-26',label:'Crue documentée dans la vallée de la Bhote Koshi.',source,url},
        {time:'2026-08-27',label:'Image après la crue, couverture nuageuse partielle.',source:'Vantor WorldView-3',url:imagery+'B040001100881410.tif'},
      ],
    };
  }
  function append(groups,key,info,event) {
    let group=groups.get(key);
    if (!group) {
      group={info,events:new Map(),conflict:false};
      groups.set(key,group);
    }
    const stamp=Date.parse(event.time), before=group.events.get(stamp);
    if (before && JSON.stringify(before)!==JSON.stringify(event)) group.conflict=true;
    group.events.set(stamp,event);
  }
  function twin(groups) {
    const snapshots=JSON.parse(localStorage.getItem('atlas.twin.1') || '[]');
    if (!Array.isArray(snapshots)) return;
    for (const s of snapshots) {
      const z=s?.zone, time=date(s?.readAt);
      if (!time || !valid(z) || !Number.isFinite(z.radius) || z.radius<=0 || !text(s.id) ||
          s.invalid || !Number.isSafeInteger(s.count) || s.count<0 || !Array.isArray(s.sample)) continue;
      const source=text(s.provider)||'Twin · relevé local';
      const key=JSON.stringify(['twin',s.id,+z.lat,+z.lon,z.radius,source,s.unit,s.derived,s.method]);
      append(groups,key,{
        name:'Twin · '+(text(s.label)||s.id)+' · '+z.radius+' km',lat:+z.lat,lon:+z.lon,source,url:'',
        description:'Centre du périmètre fixe. Comptages aux dates de lecture de la source. Les échantillons anonymes ne permettent pas de suivre un objet.',
      },{time,label:s.count+' positions dans un rayon de '+z.radius+' km',source,url:''});
    }
  }
  const identityFields=['trackId','objectId','stationId','mmsi','icao24','id'];
  function loaded(groups,api,id) {
    const meta=api.inspect(id);
    if (!meta || meta.loading || meta.missing || meta.error) return;
    const rows=api.samples(id);
    if (!Array.isArray(rows)) return;
    const desc=api.entry?.(id)?.desc || {};
    const source=text(meta.provider)||text(desc.source)||text(desc.label)||id;
    const url=link(meta.sourceUrl||desc.sourceUrl);
    for (const p of rows) {
      if (!p || p.derived || p.aggregated || p.synthetic || p.nature==='synthetic') continue;
      const observed=p.observedAt??p.time??p.timestamp??p.date;
      if (!observed || !valid(p)) continue;
      const field=identityFields.find(k=>text(p[k]));
      if (!field) continue;
      const identity=text(p[field]);
      // A row id alone does not authorize joining locations into a trajectory.
      const moving=['trackId','objectId','mmsi','icao24'].includes(field);
      const time=date(observed);
      if (!time) continue;
      const lat=+p.lat,lon=+p.lon;
      const name=text(p.name)||text(p.label)||identity;
      const unit=text(p.unit)||text(desc.unit);
      const key=JSON.stringify(['layer',id,source,field,identity,unit,...(moving?[]:[lat,lon])]);
      const label=numeric(p.value)?name+' · '+p.value+(unit?' '+unit:''):name;
      const event={time,label,lat,lon,source,url:link(p.url)||url};
      if (numeric(p.altitudeM)) {
        event.altitude=+p.altitudeM;
        event.altitudeUnit='m';
        event.altitudeReference=text(p.altitudeReference)||'non précisée';
      }
      append(groups,key,{
        name:(text(desc.label)||id)+' · '+name,source,url,
        description:'Observations datées du même objet ('+field+' '+identity+'). Seules les positions relevées sont documentées.',
      },event);
    }
  }
  window.AtlasHistoricalLayers=()=>{
    const groups=new Map(), result=[nepal()], api=window.ATLAS_LIVE;
    try { twin(groups); } catch { /* Private browsing or corrupt local archive. */ }
    for (const id of api?.enabledIds?.()||[]) {
      try { loaded(groups,api,id); } catch { /* One unavailable source must not hide other series. */ }
    }
    for (const [key,g] of groups) {
      if (g.conflict || g.events.size<2) continue;
      const events=[...g.events.values()].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
      const first=events[0];
      result.push({id:'history-'+encodeURIComponent(key),lat:first.lat,lon:first.lon,...g.info,date:first.time.slice(0,10),events});
    }
    return result;
  };
})();
