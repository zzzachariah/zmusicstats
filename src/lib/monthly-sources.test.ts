import test from "node:test";
import assert from "node:assert/strict";
import {monthlyTrackSources} from "./monthly-sources.ts";
import type {PlatformId,PlatformInput,ReportInput,TrackInput} from "./report.ts";

const track=(id:string,extra:Partial<TrackInput>={}):TrackInput=>({id,title:"A title",artist:"Artist",count:999,genres:[],...extra});
function snapshot(month:string,tracks:Partial<Record<PlatformId,TrackInput[]>>):ReportInput{
 const period={start:`${month}-01`,end:`${month}-${new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate()}`,timeZone:"Asia/Shanghai"};
 return {mode:"live",period,expectedPlatforms:["netease","qq","apple"],platforms:Object.entries(tracks).map(([id,tracks])=>({id:id as PlatformId,period,rankingPeriod:period,tracks:tracks!,listenSeconds:999999,durationKind:"actual-total",coverageComplete:true,countKind:"plays",countDefinition:null,rankCoverage:"top"} satisfies PlatformInput))};
}
const find=(result:ReturnType<typeof monthlyTrackSources>,month:string)=>result.months.find(item=>item.month===month)!;

test("month rings count distinct source samples, preserve cross-platform entries and ignore plays/time",()=>{
 const input=snapshot("2026-10",{netease:[track("n1"),track("n1"),track("n2",{canonicalId:"shared"}),track("n3",{canonicalId:"shared"})],qq:[track("q1",{canonicalId:"shared",count:null})],apple:[track("a1",{count:1})]});
 const original=structuredClone(input);
 const month=find(monthlyTrackSources([input],["2026-10"]),"2026-10");
 assert.equal(month.total,4);assert.deepEqual(month.sources.map(source=>source.count),[2,1,1]);
 assert.deepEqual(month.sources.map(source=>source.percentage),[50,25,25]);
 assert.deepEqual(input,original);
});

test("calendar includes 12 positions per selected year without filling gaps or unselected months",()=>{
 const result=monthlyTrackSources([snapshot("2021-05",{netease:[track("n")]})],["2021-05","2026-10","2021-05"]);
 assert.deepEqual(result.years,["2026","2021"]);assert.equal(result.months.length,24);
 assert.equal(find(result,"2021-04").status,"unselected");assert.equal(find(result,"2021-04").total,null);
 assert.equal(find(result,"2026-10").status,"unread");assert.equal(find(result,"2026-10").total,null);
});

test("zero retrieved samples, unavailable platforms and unread platforms stay distinct",()=>{
 const input=snapshot("2026-10",{netease:[]});
 const month=find(monthlyTrackSources([input],["2026-10"],[{month:"2026-10",provider:"qq",code:"PERIOD_UNAVAILABLE"}]),"2026-10");
 assert.equal(month.total,0);
 assert.equal(month.status,"partial");
 assert.deepEqual(month.sources.map(source=>[source.status,source.count,source.percentage]),[["empty",0,null],["unavailable",null,null],["unread",null,null]]);
});

test("66 selected historical months retain their own samples and verified QQ availability gaps",()=>{
 const months=Array.from({length:66},(_,index)=>new Date(Date.UTC(2021,4+index,1)).toISOString().slice(0,7));
 const inputs=months.map((month,index)=>{
  const input=snapshot(month,{netease:[track(`n-${index}`),track("repeat")]});
  input.expectedPlatforms=["netease","qq"];
  if(index>=61)input.platforms.push(snapshot(month,{qq:index===64?[]:[track(`q-${index}`)]}).platforms[0]);
  return input;
 });
 const issues=months.flatMap((month,index)=>[
  {month,provider:"netease",code:"GENRE_NOT_AVAILABLE"},
  ...(index<61?[{month,provider:"qq",code:"PERIOD_UNAVAILABLE"}]:[{month,provider:"qq",code:"DURATION_INCONSISTENT"}]),
 ]);
 const result=monthlyTrackSources(inputs,months,issues);
 assert.equal(result.years.length,6);assert.equal(result.months.length,72);
 assert.equal(result.months.filter(month=>month.selected).length,66);
 for(const [index,month] of months.entries()){
  const item=find(result,month);
  assert.equal(item.sources[0].count,2);assert.equal(item.sources[0].status,"available");
  assert.equal(item.sources[1].count,index<61?null:index===64?0:1);
  assert.equal(item.total,index<61||index===64?2:3);
  assert.equal(item.sources[1].status,index<61?"unavailable":index===64?"empty":"available");
 }
});

test("all platforms can return a verified empty ranking without inventing a percentage",()=>{
 const item=find(monthlyTrackSources([snapshot("2024-02",{netease:[],qq:[],apple:[]})],["2024-02"]),"2024-02");
 assert.equal(item.total,0);assert.equal(item.status,"empty");
 assert.ok(item.sources.every(source=>source.count===0&&source.status==="empty"&&source.percentage===null));
});

test("Apple recent tracks and wrong-month reports never become monthly shares",()=>{
 const input=snapshot("2026-10",{netease:[track("n")],qq:[track("q")],apple:[track("a")]});
 input.platforms[1].rankingPeriod={...input.period,start:"2026-09-01",end:"2026-09-30"};
 input.platforms[2].rankingPeriod=null;
 const month=find(monthlyTrackSources([input],["2026-10"]),"2026-10");
 assert.equal(month.total,1);assert.equal(month.status,"partial");
 assert.deepEqual(month.sources.map(source=>source.count),[1,null,null]);
 assert.deepEqual(month.sources.map(source=>source.percentage),[100,null,null]);
 assert.equal(month.sources[2].status,"unconfirmed");
});

test("replacement snapshots do not accumulate; duplicate provider blocks fail closed",()=>{
 const first=snapshot("2026-10",{netease:[track("a"),track("b")]});
 const replacement=snapshot("2026-10",{netease:[track("a")]});
 assert.equal(find(monthlyTrackSources([first,replacement],["2026-10"]),"2026-10").total,1);
 replacement.platforms.push({...replacement.platforms[0]});
 const rejected=find(monthlyTrackSources([replacement],["2026-10"]),"2026-10");
 assert.equal(rejected.total,null);assert.equal(rejected.sources[0].status,"failed");
});

test("partial real samples remain counted, but an error without samples never becomes zero",()=>{
 const input=snapshot("2026-10",{netease:[track("n")],qq:[]});
 const month=find(monthlyTrackSources([input],["2026-10"],[{month:"2026-10",provider:"netease",code:"TOP_RANK_PARTIAL"},{month:"2026-10",provider:"qq",code:"UPSTREAM_TIMEOUT"}]),"2026-10");
 assert.equal(month.total,1);assert.equal(month.sources[0].status,"partial");assert.equal(month.sources[1].count,null);assert.equal(month.sources[1].status,"failed");
});

test("invalid selections and reports spanning multiple months cannot manufacture calendar records",()=>{
 const input=snapshot("2026-10",{netease:[track("n")]});input.period={...input.period,start:"2026-09-01"};
 const result=monthlyTrackSources([input],["2026-09","2026-13","not-a-month"]);
 assert.deepEqual(result.years,["2026"]);assert.equal(find(result,"2026-09").total,null);
 assert.equal(result.months.filter(month=>month.selected).length,1);
});

test("monthly time prefers the verified total and keeps an estimated deduplicated sample separate",()=>{
 const input=snapshot("2026-10",{netease:[track("n",{durationSeconds:180})],qq:[track("q",{count:10,durationSeconds:180}),track("q",{count:10,durationSeconds:180})]});
 input.platforms[0].listenSeconds=7200;
 input.platforms[1].listenSeconds=null;input.platforms[1].durationKind="unknown";
 const item=find(monthlyTrackSources([input],["2026-10"]),"2026-10");
 assert.equal(item.sources[0].time?.seconds,7200);assert.equal(item.sources[0].time?.scope,"platform");
 assert.equal(item.sources[1].time?.seconds,1800);assert.equal(item.sources[1].time?.kind,"estimated");assert.equal(item.sources[1].time?.scope,"platform-sample");
});

test("monthly time never multiplies scores or borrows undated or other-month data",()=>{
 const input=snapshot("2026-10",{netease:[track("n",{count:10,durationSeconds:180})],qq:[track("q",{durationSeconds:180})],apple:[track("a",{durationSeconds:180})]});
 for(const source of input.platforms){source.listenSeconds=null;source.durationKind="unknown";}
 input.platforms[0].countKind="score";
 input.platforms[1].rankingPeriod=null;
 input.platforms[2].period={...input.period,start:"2026-09-01",end:"2026-09-30"};
 const sources=find(monthlyTrackSources([input],["2026-10"]),"2026-10").sources;
 assert.equal(sources[0].time?.seconds,null);assert.equal(sources[1].time?.seconds,null);assert.equal(sources[2].time,null);
});

test("a verified zero duration stays zero and absent duration stays unknown",()=>{
 const input=snapshot("2026-10",{netease:[],qq:[track("q")]});
 input.platforms[0].listenSeconds=0;
 input.platforms[1].durationKind="daily-average";
 const sources=find(monthlyTrackSources([input],["2026-10"]),"2026-10").sources;
 assert.equal(sources[0].time?.seconds,0);assert.equal(sources[0].time?.kind,"actual");
 assert.equal(sources[1].time?.seconds,null);
});
