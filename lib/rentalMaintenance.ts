export const INSPECTION_INTERVAL_MIN=1;
export const INSPECTION_INTERVAL_MAX=36;

export function kstDate(date=new Date()){
  return new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(date);
}

export function normalizeInterval(value:unknown,fallback=6){
  const parsed=Math.round(Number(value));
  if(!Number.isFinite(parsed))return fallback;
  return Math.max(INSPECTION_INTERVAL_MIN,Math.min(INSPECTION_INTERVAL_MAX,parsed));
}

export function validDate(value:unknown){
  const text=String(value||'').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text)?text:null;
}

export function addMonthsDate(value:unknown,months:unknown){
  const source=validDate(String(value||'').slice(0,10))||kstDate();
  const [year,month,day]=source.split('-').map(Number);
  const targetMonth=month-1+normalizeInterval(months);
  const targetYear=year+Math.floor(targetMonth/12);
  const normalizedMonth=((targetMonth%12)+12)%12;
  const lastDay=new Date(Date.UTC(targetYear,normalizedMonth+1,0)).getUTCDate();
  const result=new Date(Date.UTC(targetYear,normalizedMonth,Math.min(day,lastDay)));
  return result.toISOString().slice(0,10);
}

export function dateDistance(from:string,to:string){
  const start=new Date(`${from}T00:00:00+09:00`).getTime();
  const end=new Date(`${to}T00:00:00+09:00`).getTime();
  return Math.round((end-start)/(24*60*60*1000));
}

export function preventiveStatus({
  status,dueDate,enabled,hasActiveCare,lastCareResult,today=kstDate(),
}:{
  status:unknown;dueDate:unknown;enabled:unknown;hasActiveCare:boolean;
  lastCareResult?:unknown;today?:string;
}){
  const assetStatus=String(status||'');
  if(!enabled||['폐기검토','폐기완료'].includes(assetStatus)){
    return {label:'관리제외',days:null as number|null,rank:7};
  }
  if(hasActiveCare||['점검중','정비중'].includes(assetStatus)){
    return {label:'점검진행',days:null as number|null,rank:0};
  }
  if(['배정완료','설치예약','회수예정'].includes(assetStatus)){
    return {label:'계약준비',days:null as number|null,rank:6};
  }
  if(
    assetStatus==='렌탈중'&&
    ['추가점검','정비필요','폐기검토'].includes(String(lastCareResult||''))
  ){
    return {label:'조치필요',days:null as number|null,rank:1};
  }
  const due=validDate(dueDate);
  if(!due)return {label:'일정미설정',days:null as number|null,rank:2};
  const days=dateDistance(today,due);
  if(days<0)return {label:'기한초과',days,rank:3};
  if(days===0)return {label:'오늘점검',days,rank:4};
  if(days<=30)return {label:'30일이내',days,rank:5};
  return {label:'정상',days,rank:6};
}
