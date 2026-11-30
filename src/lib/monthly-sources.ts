import { PLATFORM_META, normalizeTracks, samePeriod, validPeriod, type PlatformId, type PlatformInput, type ReportInput, type ReportPeriod } from "./report.ts";
import { resolvePlatformListeningTime, type ListeningTime } from "./listening-time.ts";

export type MonthlySourceStatus = "available" | "partial" | "empty" | "unavailable" | "unread" | "unconfirmed" | "failed" | "unselected";
export interface MonthlySourceIssue { month: string; provider?: PlatformId | string; code: string }
export interface MonthlySource {
  id: PlatformId;
  color: string;
  count: number | null;
  percentage: number | null;
  status: MonthlySourceStatus;
  time: ListeningTime | null;
}
export interface SourceMonth {
  month: string;
  selected: boolean;
  total: number | null;
  status: MonthlySourceStatus;
  sources: MonthlySource[];
}
const ids: PlatformId[] = ["netease", "qq", "apple"];
const validMonth = (month: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
const failedCodes = new Set(["READ_FAILED", "UPSTREAM_TIMEOUT", "UPSTREAM_UNAVAILABLE", "UPSTREAM_REJECTED", "UPSTREAM_INVALID_RESPONSE", "RATE_LIMITED", "CONNECTION_EXPIRED", "NOT_CONNECTED", "TOP_RANK_PARTIAL", "REPORT_INVALID", "REPORT_SCHEMA_CHANGED"]);
function periodFor(month: string, timeZone: string): ReportPeriod {
  return { start: `${month}-01`, end: `${month}-${new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate()}`, timeZone };
}
function sampleCount(source: PlatformInput): number {
  const tracks=new Set<string>(),recordings=new Set<string>();
  let count=0;
  for(const track of source.tracks){
    const canonical=track.canonicalId?.trim();
    if(!track.id||!track.title||!track.artist||tracks.has(track.id)||(canonical&&recordings.has(canonical)))continue;
    tracks.add(track.id);if(canonical)recordings.add(canonical);count++;
  }
  return count;
}

/** Counts retrieved monthly track samples, never plays or listening time. */
export function monthlyTrackSources(inputs: readonly ReportInput[], selectedMonths: readonly string[], issues: readonly MonthlySourceIssue[] = []) {
  const selected=new Set(selectedMonths.filter(validMonth));
  const years=[...new Set([...selected].map(month=>month.slice(0,4)))].sort().reverse();
  const snapshots=new Map<string,ReportInput>();
  for(const input of inputs){
    if(!validPeriod(input.period))continue;
    const month=input.period.start.slice(0,7);
    if(selected.has(month)&&samePeriod(input.period,periodFor(month,input.period.timeZone)))snapshots.set(month,input);
  }
  const platforms=ids.filter(id=>[...snapshots.values()].some(input=>input.expectedPlatforms?.includes(id)||input.platforms.some(platform=>platform.id===id))||issues.some(issue=>selected.has(issue.month)&&issue.provider===id));
  const months:SourceMonth[]=years.flatMap(year=>Array.from({length:12},(_,index)=>{
    const month=`${year}-${String(index+1).padStart(2,"0")}`,isSelected=selected.has(month),input=snapshots.get(month);
    const sources:MonthlySource[]=platforms.map(id=>{
      const base: Omit<MonthlySource, "status">={id,color:PLATFORM_META[id].color,count:null,percentage:null,time:null};
      if(!isSelected)return {...base,status:"unselected"};
      const sourceIssues=issues.filter(issue=>issue.month===month&&(!issue.provider||issue.provider===id));
      const unavailable=sourceIssues.some(issue=>["PERIOD_UNAVAILABLE","MONTH_NOT_READY","FUTURE_MONTH"].includes(issue.code));
      const failed=sourceIssues.some(issue=>failedCodes.has(issue.code));
      const candidates=input?.platforms.filter(platform=>platform.id===id)??[];
      if(candidates.length>1)return {...base,status:"failed"};
      const source=candidates[0];
      if (source && input && samePeriod(source.period, input.period)) {
        base.time = resolvePlatformListeningTime({
          durationAvailable: source.durationKind === "actual-total" && source.coverageComplete,
          listenSeconds: source.listenSeconds,
          tracks: normalizeTracks(source),
          rankingMatchesPeriod: samePeriod(source.rankingPeriod, input.period),
        });
      }
      const confirmed=source&&input&&samePeriod(source.period,input.period)&&samePeriod(source.rankingPeriod,input.period);
      if(confirmed){
        const count=sampleCount(source);
        if(count>0)return {...base,count,status:failed||unavailable?"partial":"available"};
        if(!failed&&!unavailable)return {...base,count:0,status:"empty"};
      }
      if(unavailable)return {...base,status:"unavailable"};
      if(failed)return {...base,status:"failed"};
      if(source||sourceIssues.some(issue=>["APPLE_RECENT_NOT_PERIOD","PERIOD_UNCONFIRMED","PERIOD_MISMATCH"].includes(issue.code)))return {...base,status:"unconfirmed"};
      return {...base,status:"unread"};
    });
    const counts=sources.flatMap(source=>source.count===null?[]:[source.count]);
    const total=isSelected&&counts.length?counts.reduce((sum,count)=>sum+count,0):null;
    for(const source of sources)if(total!==null&&total>0&&source.count!==null)source.percentage=source.count/total*100;
    const incomplete = sources.some(source => source.count === null || source.status === "partial");
    const status: MonthlySourceStatus = !isSelected ? "unselected"
      : total !== null && total > 0 ? incomplete ? "partial" : "available"
      : sources.some(source => source.status === "failed") ? "failed"
      : total === 0 ? incomplete ? "partial" : "empty"
      : sources.length && sources.every(source => source.status === "unavailable") ? "unavailable"
      : sources.some(source => source.status === "unconfirmed") ? "unconfirmed" : "unread";
    return {month,selected:isSelected,total,status,sources};
  }));
  return {years,platforms,months};
}
