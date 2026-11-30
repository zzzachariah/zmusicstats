import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserApi } from './browser-api.ts';
import type { LocalStore } from './browser-storage.ts';
function memory():LocalStore{const data=new Map<string,unknown>();return{async get<T>(key:string){return structuredClone(data.get(key)) as T|undefined;},async set(key,value){data.set(key,structuredClone(value));},async entries<T>(prefix:string){return [...data].filter(([key])=>key.startsWith(prefix)).map(([key,value])=>[key,structuredClone(value) as T]);},async clear(){data.clear();}};}
const report=(month:string,count:number)=>({mode:'live',input:{mode:'live',period:{start:month+'-01',end:month+(month.endsWith('09')?'-30':'-31'),timeZone:'Asia/Shanghai'},expectedPlatforms:['netease'],platforms:[{id:'netease',period:{start:month+'-01',end:month+(month.endsWith('09')?'-30':'-31'),timeZone:'Asia/Shanghai'},tracks:[{id:'song',title:'Song',artist:'Artist',count,genres:[]}]}]},issues:[],fetchedAt:'2026-11-25T00:00:00Z'});
test('browser caches each actual month locally and restores it without another cloud read',async()=>{
 const store=memory();let reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>{const url=String(input);if(url==='/api/connections')return Response.json({providers:[{id:'netease',connected:true,connectionId:'one',reportScope:'account-one'}]});reads++;return Response.json(report(new URL(url,'https://x.test').searchParams.get('month')!,url.includes('09')?12:38));}) as typeof fetch;
 let api=createBrowserApi({store,nativeFetch});
 const sep=await(await api('/api/report?month=2026-09')).json(),oct=await(await api('/api/report?month=2026-10')).json();
 assert.equal(sep.input.platforms[0].tracks[0].count,12);assert.equal(oct.input.platforms[0].tracks[0].count,38);assert.equal(reads,2);
 api=createBrowserApi({store,nativeFetch});await api('/api/report?month=2026-09');assert.equal(reads,2);
 const saved=await(await api('/api/history/netease/reports')).json();assert.deepEqual(saved.months,['2026-09','2026-10']);
});
test('changing an account cannot reuse the previous account report',async()=>{
 const store=memory();let account='one',reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>String(input)==='/api/connections'?Response.json({providers:[{id:'netease',connected:true,connectionId:account,reportScope:account}]}):(reads++,Response.json(report('2026-09',account==='one'?20:80)))) as typeof fetch;
 const api=createBrowserApi({store,nativeFetch});assert.equal((await(await api('/api/report?month=2026-09')).json()).input.platforms[0].tracks[0].count,20);
 account='two';await api('/api/connections');assert.equal((await(await api('/api/report?month=2026-09')).json()).input.platforms[0].tracks[0].count,80);assert.equal(reads,2);
});
test('partial/error results are retried and wrong-month results never enter local storage',async()=>{
 const store=memory();let reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>{if(String(input)==='/api/connections')return Response.json({providers:[{id:'netease',connected:true,connectionId:'one'}]});reads++;return Response.json(report('2026-10',22));}) as typeof fetch;
 const api=createBrowserApi({store,nativeFetch});const response=await api('/api/report?month=2026-09');assert.equal(response.status,503);assert.equal((await response.json()).error.code,'REPORT_INVALID');assert.equal((await store.entries('report:')).length,0);await api('/api/report?month=2026-09');assert.equal(reads,2);
});

const endedMonths=Array.from({length:66},(_,i)=>new Date(Date.UTC(2026,9-i,1)).toISOString().slice(0,7));
function monthReport(month:string,provider='netease'){
 const start=month+'-01',end=month+'-'+new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
 const period={start,end,timeZone:'Asia/Shanghai'};
 return {mode:'live',input:{mode:'live',period,expectedPlatforms:[provider],platforms:[{id:provider,period,listenSeconds:120,tracks:[{id:month,title:'Song',artist:'Artist',count:2,genres:[]}]}]},issues:[],fetchedAt:'2026-11-25T00:00:00Z'};
}
const connected=[{id:'netease',connected:true,connectionId:'n',reportScope:'n-scope'},{id:'qq',connected:true,connectionId:'q',reportScope:'q-scope'}];

test('66 cached NetEase months plus one readable QQ month need only one report and one directory request',async()=>{
 const store=memory();let directories=0;const reads:string[]=[];
 for(const month of endedMonths)await store.set(`report:n-scope:netease:${month}`,{platform:monthReport(month).input.platforms[0],issues:[],storedAt:0});
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url==='/api/connections')return Response.json({providers:connected});
  if(url==='/api/history/qq/months'){directories++;return Response.json({provider:'qq',rangeVerified:true,scope:'currently-readable',months:['2026-10']});}
  reads.push(url);return Response.json(monthReport(new URL(url,'https://x.test').searchParams.get('month')!,'qq'));
 }) as typeof fetch;
 const api=createBrowserApi({store,nativeFetch,now:()=>Date.parse('2026-11-25')});
 await api('/api/connections');
 const results=await Promise.all(endedMonths.map(async month=>(await api(`/api/report?month=${month}`)).json()));
 assert.equal(directories,1);assert.deepEqual(reads,['/api/report?month=2026-10&providers=qq']);
 assert.equal(results.length,66);
 assert.ok(results.every(result=>result.input.platforms.find((p:{id:string})=>p.id==='netease')));
 assert.equal(results.filter(result=>result.issues.some((i:{code:string})=>i.code==='PERIOD_UNAVAILABLE')).length,65);
 assert.equal(results[1].input.platforms.some((p:{id:string})=>p.id==='qq'),false,'unavailable QQ data must not become synthetic zero time');
});

test('unverified QQ directories never skip reads, and failed discovery is not repeated for every month',async()=>{
 for(const directory of [{months:['2026-10']},{provider:'qq',rangeVerified:true,scope:'currently-readable',months:['invalid']},null]){
  let directories=0,reads=0;
  const nativeFetch=(async(input:RequestInfo|URL)=>{
   const url=String(input);
   if(url==='/api/connections')return Response.json({providers:[connected[1]]});
   if(url==='/api/history/qq/months'){directories++;return Response.json(directory??{},directory?undefined:{status:503});}
   reads++;return Response.json(monthReport(new URL(url,'https://x.test').searchParams.get('month')!,'qq'));
  }) as typeof fetch;
  const api=createBrowserApi({store:memory(),nativeFetch});
  await api('/api/report?month=2026-09');await api('/api/report?month=2026-10');
  assert.equal(directories,1);assert.equal(reads,2);
 }
});

test('QQ directory is account-scoped, expires, and keeps valid empty availability distinct from discovery failure',async()=>{
 let account='first',clock=Date.parse('2026-11-25'),directories=0,reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  if(String(input)==='/api/connections')return Response.json({providers:[{...connected[1],connectionId:account,reportScope:account}]});
  if(String(input)==='/api/history/qq/months'){directories++;return Response.json({provider:'qq',rangeVerified:true,scope:'currently-readable',months:account==='first'?[]:['2026-09']});}
  reads++;return Response.json(monthReport('2026-09','qq'));
 }) as typeof fetch;
 const api=createBrowserApi({store:memory(),nativeFetch,now:()=>clock});
 const absent=await(await api('/api/report?month=2026-09')).json();assert.equal(absent.issues[0].code,'PERIOD_UNAVAILABLE');assert.equal(reads,0);
 clock+=600001;await api('/api/report?month=2026-09');assert.equal(directories,2);
 account='second';await api('/api/connections');await api('/api/report?month=2026-09');assert.equal(directories,3);assert.equal(reads,1);
});

async function until(check:()=>boolean|Promise<boolean>){for(let i=0;i<300;i++){if(await check())return;await new Promise(resolve=>setImmediate(resolve));}assert.fail('condition did not settle');}

test('history import runs two bounded reads, preserves results, and retries only failed months',async()=>{
 const store=memory();const months=['2026-07','2026-08','2026-09','2026-10'];
 let inFlight=0,maximum=0,fail=true;const reads:string[]=[];
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url==='/api/connections')return Response.json({providers:[connected[0]]});
  if(url==='/api/history/netease/months')return Response.json({months});
  const month=new URL(url,'https://x.test').searchParams.get('month')!;reads.push(month);maximum=Math.max(maximum,++inFlight);
  await new Promise(resolve=>setImmediate(resolve));inFlight--;
  if(month==='2026-09'&&fail)return Response.json({error:{code:'UPSTREAM_TIMEOUT'}},{status:503});
  return Response.json(monthReport(month));
 }) as typeof fetch;
 const api=createBrowserApi({store,nativeFetch,now:()=>Date.parse('2026-11-25')});
 await api('/api/history/netease',{method:'POST'});
 await until(async()=>((await(await api('/api/history/netease')).json()).job.state==='complete'));
 let job=(await(await api('/api/history/netease')).json()).job;
 assert.equal(maximum,2);assert.equal(job.succeeded,3);assert.equal(job.failed,1);assert.equal(job.completed,4);
 fail=false;reads.length=0;
 await api('/api/history/netease',{method:'POST'});
 await until(async()=>((await(await api('/api/history/netease')).json()).job.state==='complete'));
 job=(await(await api('/api/history/netease')).json()).job;
 assert.equal(job.succeeded,4);assert.deepEqual(reads,['2026-09']);
 const archive=await(await api('/api/history/netease/reports')).json();assert.deepEqual(archive.months,months);
});

test('cancelling history stops new requests and rejects late responses before they enter the cache',async()=>{
 const store=memory();const release:Array<()=>void>=[];let reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url==='/api/connections')return Response.json({providers:[connected[0]]});
  if(url==='/api/history/netease/months')return Response.json({months:endedMonths});
  reads++;await new Promise<void>(resolve=>release.push(resolve));
  return Response.json(monthReport(new URL(url,'https://x.test').searchParams.get('month')!));
 }) as typeof fetch;
 const api=createBrowserApi({store,nativeFetch});await api('/api/history/netease',{method:'POST'});
 await until(()=>reads===2);await api('/api/history/netease',{method:'DELETE'});release.forEach(resolve=>resolve());
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(reads,2);assert.equal((await store.entries('report:')).length,0);
 assert.equal((await(await api('/api/history/netease')).json()).job.state,'cancelled');
});

test('assembling a just-imported history reuses partial data without hiding errors; explicit retry still reads it again',async()=>{
 const store=memory();let reads=0;
 const issue={provider:'netease',code:'UPSTREAM_REJECTED',message:'Partial fixture'};
 await store.set('report:n-scope:netease:2026-10',{platform:monthReport('2026-10').input.platforms[0],issues:[issue],storedAt:0});
 const nativeFetch=(async(input:RequestInfo|URL)=>String(input)==='/api/connections'?Response.json({providers:[connected[0]]}):(reads++,Response.json(monthReport('2026-10'))))as typeof fetch;
 const api=createBrowserApi({store,nativeFetch,now:()=>Date.parse('2026-11-25')});
 const assembled=await(await api('/api/report?month=2026-10&reuseHistory=true')).json();
 assert.equal(reads,0);assert.deepEqual(assembled.issues,[issue]);assert.equal(assembled.input.platforms[0].listenSeconds,120);
 await api('/api/report?month=2026-10');assert.equal(reads,1);
});

test('restoration distinguishes interrupted imports from explicit user stops and reuses completed months',async()=>{
 for(const previous of ['running','discovering','cancelled']){
  const store=memory();await store.set('job:n-scope',{state:previous,total:2,completed:1,succeeded:1,failed:0,cached:0,inFlight:['2026-09'],availableMonths:['2026-10'],months:[{month:'2026-10',state:'complete',full:true,issues:[]},{month:'2026-09',state:'reading',full:false,issues:[]}]});
  const nativeFetch=(async()=>Response.json({providers:[connected[0]]}))as typeof fetch;
  const api=createBrowserApi({store,nativeFetch});const job=(await(await api('/api/history/netease')).json()).job;
  assert.equal(job.state,previous==='cancelled'?'cancelled':'paused');assert.deepEqual(job.availableMonths,['2026-10']);
 }
});

test('rate-limited history keeps its month queued and resumes after the bounded delay',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let reads=0;
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  const url=String(input);
  if(url==='/api/connections')return Response.json({providers:[connected[0]]});
  if(url==='/api/history/netease/months')return Response.json({months:['2026-10']});
  reads++;return reads===1?Response.json({error:{code:'RATE_LIMITED'}},{status:429}):Response.json(monthReport('2026-10'));
 }) as typeof fetch;
 const api=createBrowserApi({store:memory(),nativeFetch});await api('/api/history/netease',{method:'POST'});
 await until(()=>reads===1);await new Promise(resolve=>setImmediate(resolve));
 assert.equal((await(await api('/api/history/netease')).json()).job.completed,0);
 t.mock.timers.tick(5000);
 await until(async()=>((await(await api('/api/history/netease')).json()).job.state==='complete'));
 const job=(await(await api('/api/history/netease')).json()).job;
 assert.equal(reads,2);assert.equal(job.failed,0);assert.equal(job.succeeded,1);
});

test('a fresh page resumes interrupted history using cached successful months without repeating them',async()=>{
 const store=memory();const months=['2026-09','2026-10'];
 await store.set('report:n-scope:netease:2026-10',{platform:monthReport('2026-10').input.platforms[0],issues:[],storedAt:0});
 await store.set('job:n-scope',{state:'running',total:2,completed:1,succeeded:1,failed:0,cached:0,inFlight:['2026-09'],availableMonths:['2026-10'],months:[{month:'2026-10',state:'complete',full:true,issues:[]},{month:'2026-09',state:'reading',full:false,issues:[]}]});
 const reads:string[]=[];
 const nativeFetch=(async(input:RequestInfo|URL)=>{
  const url=String(input);if(url==='/api/connections')return Response.json({providers:[connected[0]]});
  if(url==='/api/history/netease/months')return Response.json({months});
  const month=new URL(url,'https://x.test').searchParams.get('month')!;reads.push(month);return Response.json(monthReport(month));
 })as typeof fetch;
 const restored=createBrowserApi({store,nativeFetch,now:()=>Date.parse('2026-11-25')});
 assert.equal((await(await restored('/api/history/netease')).json()).job.state,'paused');
 await restored('/api/history/netease',{method:'POST'});
 await until(async()=>((await(await restored('/api/history/netease')).json()).job.state==='complete'));
 assert.deepEqual(reads,['2026-09']);assert.deepEqual((await(await restored('/api/history/netease/reports')).json()).months,months);
});
