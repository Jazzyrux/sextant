// node scripts/it-catalogues.mjs > it-inventory.json
// --pages=1 adds a first national page. --region=04 --pages=2 scopes the cursor to mapped publishers.
// --start=200 resumes. --test runs offline checks. Node 22+.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export const endpoint='https://www.dati.gov.it/opendata/api/3/action/package_search';
const regions='piemonte valle-d-aosta lombardia trentino-alto-adige veneto friuli-venezia-giulia liguria emilia-romagna toscana umbria marche lazio abruzzo molise campania puglia basilicata calabria sicilia sardegna'.split(' ');
const crosswalk={
 '02':['consorzio-dei-comuni-della-valle-d-aosta-bacino-imbrifero-montano-della-dora-baltea'],
 '04':['provincia-autonoma-di-bolzano','provincia-autonoma-di-trento'],
 '13':['comune-di-pescara','provincia-di-pescara','universita-degli-studi-dell-aquila'],
 '14':['azienda-sanitaria-regione-molise','comune-di-campobasso'],
 '19':['regione-siciliana'],
 '20':['agenzia-laore-sardegna','agenzia-regionale-per-la-protezione-dell-ambiente-della-sardegna','aspal-agenzia-sarda-per-le-politiche-attive-del-lavoro']
};
export function inventory(data){
 const counts=data.result?.facets?.organization;
 if(!data.success||!counts||!Object.keys(counts).length)throw Error('Missing CKAN facets');
 const mapped=new Set();
 const areas=regions.map((name,i)=>{
 const code=String(i+1).padStart(2,'0');
 const keys=[...new Set(['regione-'+name,...crosswalk[code]||[]])];
 const publishers=keys.filter(k=>counts[k]>0).map(k=>{
 assert(!mapped.has(k));mapped.add(k);
 return {name:k,count:counts[k],scope:k.startsWith('regione-')?'regional':code==='04'?'autonomous-province':'partial'};
 });
 return {code,name,publishers,count:publishers.reduce((a,x)=>a+x.count,0)};
 });
 return {national:data.result.count,areas,otherPublishers:Object.fromEntries(Object.entries(counts).filter(([k])=>!mapped.has(k)))};
}
export async function collect({region,start=0,pages=0,request=fetch}={}){
 if(![start,pages].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('Invalid cursor');
 const evidence=[];
 async function query(params){
 const url=endpoint+'?'+new URLSearchParams(params);
 const response=await request(url,{signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const bytes=Buffer.from(await response.arrayBuffer());
 const data=JSON.parse(bytes);
 if(!data.success)throw Error('CKAN unsuccessful');
 evidence.push({url,at:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex')});
 return data;
 }
 const report=inventory(await query({rows:0,'facet.field':'["organization"]','facet.limit':1000}));
 const area=region&&report.areas.find(x=>x.code===region);
 if(region&&!area?.publishers.length)throw Error('No mapped publisher');
 const filter=area?{fq:'organization:('+area.publishers.map(x=>'"'+x.name+'"').join(' OR ')+')'}:{};
 const datasets=new Map();
 let next=start;
 for(let i=0;i<pages;i++){
 const {result}=await query({...filter,rows:100,start:next,sort:'id asc'});
 if(!result.results.length&&next<result.count)throw Error('Empty page before end');
 for(const d of result.results){
 if(!d.id||d.private)continue;
 datasets.set(d.id,{id:d.id,name:d.name,title:d.title,organization:d.organization?.name,license:d.license_id,modified:d.metadata_modified,resources:(d.resources||[]).filter(r=>/^https?:\/\//i.test(r.url)).map(r=>({url:r.url,format:r.format,id:r.id}))});
 }
 next+=result.results.length;
 if(next>=result.count){next=null;break}
 }
 return {...report,region:region||null,next,evidence,datasets:[...datasets.values()]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const opt=Object.fromEntries(process.argv.slice(2).map(s=>s.replace(/^--/,'').split('=')));
 if('test' in opt){
 const facets={success:true,result:{count:2,facets:{organization:{'regione-siciliana':1,'comune-di-pescara':1}}}};
 const a=inventory(facets);assert.equal(a.areas.length,20);assert.equal(a.areas[18].count,1);assert.equal(a.areas[12].publishers[0].scope,'partial');
 const r=await collect({region:'19',pages:2,request:async url=>Response.json(url.includes('facet.field')?facets:{success:true,result:{count:2,results:[{id:'x',resources:[]}]}})});
 assert.equal(r.datasets.length,1);assert.equal(r.next,null);assert.equal(r.evidence.length,3);
 assert.throws(()=>inventory({}));console.log('OK');
 }else console.log(JSON.stringify(await collect({region:opt.region,start:Number(opt.start||0),pages:Number(opt.pages||0)})));
}

/* First live run. Publisher geography does not imply dataset extent. */
export const baseline = {
  "evidence": [
    {
      "url": "https://www.dati.gov.it/opendata/api/3/action/package_search?rows=0&facet.field=%5B%22organization%22%5D&facet.limit=1000",
      "at": "2026-12-16T14:24:02.640Z",
      "sha256": "897f05237b38d4f6988f531a2f18da1fd3b5c393e5b5513d03fd6228a36532b6"
    },
    {
      "url": "https://www.dati.gov.it/opendata/api/3/action/package_search?fq=organization%3A%28%22regione-lombardia%22%29&rows=100&start=0&sort=id+asc",
      "at": "2026-12-16T14:24:10.315Z",
      "sha256": "54b2b0670352e480c18d116d6b365a44f8b633543658883af2c0fe0b6f66d852"
    }
  ],
  "national": 76195,
  "areas": [
    {
      "code": "01",
      "name": "piemonte",
      "publishers": [
        {
          "name": "regione-piemonte",
          "count": 1000,
          "scope": "regional"
        }
      ],
      "count": 1000
    },
    {
      "code": "02",
      "name": "valle-d-aosta",
      "publishers": [
        {
          "name": "consorzio-dei-comuni-della-valle-d-aosta-bacino-imbrifero-montano-della-dora-baltea",
          "count": 5,
          "scope": "partial"
        }
      ],
      "count": 5
    },
    {
      "code": "03",
      "name": "lombardia",
      "publishers": [
        {
          "name": "regione-lombardia",
          "count": 3164,
          "scope": "regional"
        }
      ],
      "count": 3164
    },
    {
      "code": "04",
      "name": "trentino-alto-adige",
      "publishers": [
        {
          "name": "provincia-autonoma-di-bolzano",
          "count": 910,
          "scope": "autonomous-province"
        },
        {
          "name": "provincia-autonoma-di-trento",
          "count": 3329,
          "scope": "autonomous-province"
        }
      ],
      "count": 4239
    },
    {
      "code": "05",
      "name": "veneto",
      "publishers": [
        {
          "name": "regione-veneto",
          "count": 6822,
          "scope": "regional"
        }
      ],
      "count": 6822
    },
    {
      "code": "06",
      "name": "friuli-venezia-giulia",
      "publishers": [
        {
          "name": "regione-friuli-venezia-giulia",
          "count": 825,
          "scope": "regional"
        }
      ],
      "count": 825
    },
    {
      "code": "07",
      "name": "liguria",
      "publishers": [
        {
          "name": "regione-liguria",
          "count": 19,
          "scope": "regional"
        }
      ],
      "count": 19
    },
    {
      "code": "08",
      "name": "emilia-romagna",
      "publishers": [
        {
          "name": "regione-emilia-romagna",
          "count": 882,
          "scope": "regional"
        }
      ],
      "count": 882
    },
    {
      "code": "09",
      "name": "toscana",
      "publishers": [
        {
          "name": "regione-toscana",
          "count": 12211,
          "scope": "regional"
        }
      ],
      "count": 12211
    },
    {
      "code": "10",
      "name": "umbria",
      "publishers": [
        {
          "name": "regione-umbria",
          "count": 458,
          "scope": "regional"
        }
      ],
      "count": 458
    },
    {
      "code": "11",
      "name": "marche",
      "publishers": [
        {
          "name": "regione-marche",
          "count": 5450,
          "scope": "regional"
        }
      ],
      "count": 5450
    },
    {
      "code": "12",
      "name": "lazio",
      "publishers": [
        {
          "name": "regione-lazio",
          "count": 406,
          "scope": "regional"
        }
      ],
      "count": 406
    },
    {
      "code": "13",
      "name": "abruzzo",
      "publishers": [
        {
          "name": "comune-di-pescara",
          "count": 78,
          "scope": "partial"
        },
        {
          "name": "provincia-di-pescara",
          "count": 21,
          "scope": "partial"
        },
        {
          "name": "universita-degli-studi-dell-aquila",
          "count": 16,
          "scope": "partial"
        }
      ],
      "count": 115
    },
    {
      "code": "14",
      "name": "molise",
      "publishers": [
        {
          "name": "azienda-sanitaria-regione-molise",
          "count": 3,
          "scope": "partial"
        }
      ],
      "count": 3
    },
    {
      "code": "15",
      "name": "campania",
      "publishers": [
        {
          "name": "regione-campania",
          "count": 370,
          "scope": "regional"
        }
      ],
      "count": 370
    },
    {
      "code": "16",
      "name": "puglia",
      "publishers": [
        {
          "name": "regione-puglia",
          "count": 2117,
          "scope": "regional"
        }
      ],
      "count": 2117
    },
    {
      "code": "17",
      "name": "basilicata",
      "publishers": [
        {
          "name": "regione-basilicata",
          "count": 226,
          "scope": "regional"
        }
      ],
      "count": 226
    },
    {
      "code": "18",
      "name": "calabria",
      "publishers": [
        {
          "name": "regione-calabria",
          "count": 327,
          "scope": "regional"
        }
      ],
      "count": 327
    },
    {
      "code": "19",
      "name": "sicilia",
      "publishers": [
        {
          "name": "regione-siciliana",
          "count": 192,
          "scope": "regional"
        }
      ],
      "count": 192
    },
    {
      "code": "20",
      "name": "sardegna",
      "publishers": [
        {
          "name": "agenzia-laore-sardegna",
          "count": 12,
          "scope": "partial"
        },
        {
          "name": "agenzia-regionale-per-la-protezione-dell-ambiente-della-sardegna",
          "count": 14,
          "scope": "partial"
        },
        {
          "name": "aspal-agenzia-sarda-per-le-politiche-attive-del-lavoro",
          "count": 15,
          "scope": "partial"
        }
      ],
      "count": 41
    }
  ],
  "sample": {
    "code": "03",
    "count": 100,
    "resources": 491,
    "next": 100
  }
};
