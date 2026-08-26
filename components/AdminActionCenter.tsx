'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';

type TaskGroup='urgent'|'review'|'new'|'setup'|'upcoming';
type TaskTone='danger'|'warning'|'info'|'normal';
type Filter='all'|TaskGroup;

type ActionTask={
  id:string;
  group:TaskGroup;
  tone:TaskTone;
  title:string;
  subject:string;
  detail:string;
  due:string;
  href:string;
  source:string;
  rank:number;
};

const FILTERS:Array<{key:Filter;label:string;description:string}>=[
  {key:'all',label:'전체 업무',description:'현재 확인할 항목'},
  {key:'urgent',label:'긴급 조치',description:'미납·기한초과·반려'},
  {key:'review',label:'검토 대기',description:'기사 최종보고 확인'},
  {key:'new',label:'신규 상담',description:'고객 연락 필요'},
  {key:'setup',label:'설정 필요',description:'청구·회수·점검 일정'},
  {key:'upcoming',label:'예정 업무',description:'종료 60일·점검 30일'},
];

function date(value:unknown){
  const text=String(value||'');
  if(!text)return '-';
  const parsed=new Date(text.length===10?`${text}T00:00:00+09:00`:text);
  return Number.isNaN(parsed.getTime())?'-':parsed.toLocaleDateString('ko-KR');
}

function dateTime(value:unknown){
  const parsed=new Date(String(value||''));
  return Number.isNaN(parsed.getTime())?'-':parsed.toLocaleString('ko-KR',{
    month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',
  });
}

function money(value:unknown){
  return `${Number(value||0).toLocaleString('ko-KR')}원`;
}

function scheduleKind(value:unknown){
  const labels:Record<string,string>={
    rental_installation:'렌탈 설치',
    rental_retrieval:'렌탈 회수',
    rental_asset_inspection:'렌탈 자산 점검',
    rental_asset_maintenance:'렌탈 자산 정비',
    repair:'일반 AS',
  };
  return labels[String(value||'')]||'현장 업무';
}

async function responseJson(response:Response){
  const text=await response.text();
  if(!text)return {};
  try{return JSON.parse(text)}catch{return {error:`서버 응답 오류 (HTTP ${response.status})`}}
}

async function request(url:string){
  const response=await fetch(url,{cache:'no-store'});
  const body=await responseJson(response);
  if(!response.ok)throw new Error(body.error||'조회 오류');
  return body;
}

export default function AdminActionCenter(){
  const [tasks,setTasks]=useState<ActionTask[]>([]);
  const [filter,setFilter]=useState<Filter>('all');
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState('');
  const [refreshedAt,setRefreshedAt]=useState<Date|null>(null);

  const load=useCallback(async(silent=false)=>{
    if(!silent)setLoading(true);
    const sources=[
      {name:'신규 상담',url:'/api/admin/consultations?status=신규'},
      {name:'렌탈 운영',url:'/api/admin/rental/operations'},
      {name:'예방점검',url:'/api/admin/rental/maintenance'},
      {name:'현장 보고',url:'/api/admin/schedule?report_review=true'},
    ];
    try{
      const results=await Promise.allSettled(sources.map(item=>request(item.url)));
      const failed=results.flatMap((result,index)=>result.status==='rejected'?[sources[index].name]:[]);
      if(failed.length===sources.length)throw new Error('운영 자료를 불러오지 못했습니다.');

      const data=(index:number)=>results[index].status==='fulfilled'
        ?(results[index] as PromiseFulfilledResult<any>).value
        :{};
      const next:ActionTask[]=[];

      for(const item of data(0).data||[]){
        next.push({
          id:`consultation-${item.id}`,group:'new',tone:'info',rank:30,
          title:'신규 상담 접수',subject:item.customer_name||item.name||'이름 없음',
          detail:[item.service_type,item.product_title||item.region].filter(Boolean).join(' · ')||'상담 내용 확인 필요',
          due:dateTime(item.created_at),source:'상담 CRM',
          href:`/admin/consultations?consultation_id=${encodeURIComponent(item.id)}`,
        });
      }

      for(const row of data(1).data||[]){
        const href=`/admin/rental/operations?consultation_id=${encodeURIComponent(row.id)}`;
        const customer=row.customer_name||row.name||'렌탈 고객';
        const contract=row.rental_contract_no||row.product_title||row.service_type||'렌탈 계약';
        if(row.billing_status==='미납')next.push({
          id:`overdue-${row.id}`,group:'urgent',tone:'danger',rank:1,
          title:`렌탈료 미납 ${Number(row.overdue_count||0)}회`,subject:customer,
          detail:`${contract} · ${money(row.next_due_amount)}`,due:`납부기한 ${date(row.next_due_date)}`,
          href,source:'납부센터',
        });
        if(row.contract_expired)next.push({
          id:`expired-${row.id}`,group:'urgent',tone:'danger',rank:2,
          title:'렌탈 계약기간 경과',subject:customer,detail:contract,
          due:`종료일 ${date(row.rental_end_date)}`,href,source:'렌탈 운영',
        });
        else if(row.contract_expiring)next.push({
          id:`expiring-${row.id}`,group:'upcoming',tone:'warning',rank:51,
          title:'렌탈 계약 종료 임박',subject:customer,detail:contract,
          due:`${Number(row.contract_days_remaining||0)}일 남음 · ${date(row.rental_end_date)}`,
          href,source:'렌탈 운영',
        });
        if(row.billing_status==='청구미생성')next.push({
          id:`billing-${row.id}`,group:'setup',tone:'normal',rank:42,
          title:'월 청구일정 미생성',subject:customer,detail:contract,
          due:'청구일정 생성 필요',href,source:'납부센터',
        });
        if(row.retrieval_required)next.push({
          id:`retrieval-${row.id}`,group:'setup',tone:'warning',rank:40,
          title:'렌탈 회수 일정 필요',subject:customer,detail:contract,
          due:'담당기사·회수일 지정 필요',href,source:'회수관리',
        });
        if(row.retrieval_status==='보고반려')next.push({
          id:`retrieval-rejected-${row.id}`,group:'urgent',tone:'danger',rank:3,
          title:'회수 작업보고 반려',subject:customer,detail:contract,
          due:'기사 수정·재제출 확인',href,source:'회수관리',
        });
      }

      for(const asset of data(2).data||[]){
        const status=String(asset.preventive_status||'');
        if(!['조치필요','기한초과','오늘점검','30일이내','일정미설정'].includes(status))continue;
        const urgent=status==='조치필요'||status==='기한초과';
        const group:TaskGroup=urgent?'urgent':status==='일정미설정'?'setup':'upcoming';
        const href=`/admin/rental/maintenance?asset_id=${encodeURIComponent(asset.id)}&filter=${encodeURIComponent(status)}`;
        const customer=asset.customer?.customer_name||asset.customer?.name;
        next.push({
          id:`maintenance-${status}-${asset.id}`,group,tone:urgent?'danger':status==='일정미설정'?'normal':'warning',
          rank:urgent?(status==='조치필요'?4:5):status==='일정미설정'?44:52,
          title:status==='조치필요'?'예방점검 후속조치 필요':status==='기한초과'?'예방점검 기한 초과':status==='일정미설정'?'예방점검일 미설정':status==='오늘점검'?'오늘 예방점검':'30일 이내 예방점검',
          subject:`${asset.asset_no||'자산번호 없음'} · ${asset.title||'렌탈 자산'}`,
          detail:[customer,asset.location_text,asset.brand,asset.model_name].filter(Boolean).join(' · ')||'자산 정보 확인',
          due:status==='기한초과'?`${Math.abs(Number(asset.inspection_days_remaining||0))}일 초과`:status==='오늘점검'?'오늘':date(asset.next_inspection_due_at),
          href,source:'예방점검',
        });
      }

      for(const schedule of data(3).data||[]){
        const review=String(schedule.report_approval_status||'');
        if(!['검토대기','반려'].includes(review)||schedule.status==='취소')continue;
        const rejected=review==='반려';
        const scheduledDate=String(schedule.scheduled_at||'').slice(0,10);
        next.push({
          id:`report-${schedule.id}`,group:rejected?'urgent':'review',tone:rejected?'danger':'info',rank:rejected?6:20,
          title:rejected?'기사 작업보고 반려':'기사 작업보고 검토 대기',
          subject:schedule.customer_name||schedule.title||schedule.service_type||'현장 일정',
          detail:`${scheduleKind(schedule.schedule_kind)} · ${schedule.assignee||'기사 미지정'}`,
          due:dateTime(schedule.completed_at||schedule.field_report_updated_at||schedule.scheduled_at),
          href:`/admin/schedule${scheduledDate?`?date=${scheduledDate}`:''}`,source:'현장 캘린더',
        });
      }

      next.sort((a,b)=>a.rank-b.rank||a.title.localeCompare(b.title,'ko'));
      setTasks(next);
      setMessage(failed.length?`${failed.join('·')} 자료는 불러오지 못했습니다. 나머지 자료만 표시합니다.`:'');
      setRefreshedAt(new Date());
    }catch(error){
      setMessage(error instanceof Error?error.message:'운영 알림 조회 오류');
    }finally{
      if(!silent)setLoading(false);
    }
  },[]);

  useEffect(()=>{
    void load();
    const timer=window.setInterval(()=>void load(true),60_000);
    const focus=()=>void load(true);
    window.addEventListener('focus',focus);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',focus)};
  },[load]);

  const visible=useMemo(()=>filter==='all'?tasks:tasks.filter(task=>task.group===filter),[filter,tasks]);
  const count=(key:Filter)=>key==='all'?tasks.length:tasks.filter(task=>task.group===key).length;

  return <main className="action-center-page"><section className="action-center-shell">
    <header className="action-center-title">
      <div><p>ANMA WORLD DAILY OPERATIONS</p><h1>통합 업무 알림센터</h1><span>신규 상담, 미납, 계약종료, 예방점검과 기사 보고를 우선순위대로 확인합니다.</span></div>
      <div><small>{refreshedAt?`${refreshedAt.toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'})} 갱신`:'자료 확인 중'}</small><button type="button" disabled={loading} onClick={()=>void load()}>{loading?'불러오는 중':'지금 새로고침'}</button></div>
    </header>

    <section className="action-center-summary">
      {FILTERS.map(item=><button type="button" key={item.key} className={filter===item.key?'on':''} data-group={item.key} onClick={()=>setFilter(item.key)}><span>{item.label}</span><b>{count(item.key)}</b><small>{item.description}</small></button>)}
    </section>

    {message&&<aside className="action-center-message"><b>!</b><span>{message}</span><button type="button" onClick={()=>setMessage('')}>×</button></aside>}

    <section className="action-center-toolbar"><div><b>{FILTERS.find(item=>item.key===filter)?.label}</b><span>{visible.length}건</span></div><nav><a href="/admin/rental/operations">납부·회수</a><a href="/admin/rental/maintenance">예방점검</a><a href="/admin/schedule">현장 캘린더</a></nav></section>

    <section className="action-task-list">
      {loading&&!tasks.length?<div className="action-center-empty"><b>운영 자료를 모으고 있습니다.</b><span>잠시만 기다려 주세요.</span></div>:visible.length?visible.map(task=><a href={task.href} key={task.id} data-tone={task.tone}>
        <em>{task.source}</em><div><span>{task.title}</span><h2>{task.subject}</h2><p>{task.detail}</p></div><time>{task.due}</time><strong>처리 화면 열기 ›</strong>
      </a>):<div className="action-center-empty success"><b>현재 해당 업무가 없습니다.</b><span>새 자료는 1분마다 자동 확인됩니다.</span></div>}
    </section>
  </section></main>;
}
