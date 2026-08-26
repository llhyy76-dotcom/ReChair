'use client';

import {useCallback,useEffect,useMemo,useState} from 'react';
import {addMonthsDate} from '@/lib/rentalMaintenance';

type Care={
  id:string;schedule_kind:string;assignee?:string|null;scheduled_at?:string|null;
  status?:string|null;report_approval_status?:string|null;asset_care_result?:string|null;
  completed_at?:string|null;
};
type Row={
  id:string;asset_no:string;serial_number?:string|null;title:string;brand?:string|null;
  model_name?:string|null;status:string;condition_grade?:string|null;location_type?:string|null;
  location_text?:string|null;acquired_at?:string|null;created_at?:string|null;
  current_consultation_id?:string|null;
  customer?:{customer_name?:string|null;name?:string|null;phone?:string|null;address?:string|null;rental_stage?:string|null}|null;
  last_inspected_at?:string|null;last_maintained_at?:string|null;
  updated_at?:string|null;
  inspection_interval_months?:number|null;next_inspection_due_at?:string|null;
  inspection_reminder_enabled?:boolean|null;preventive_status:string;
  inspection_days_remaining?:number|null;active_care_schedule?:Care|null;
  last_approved_care?:Care|null;
};

const FILTERS=['전체','조치필요','기한초과','오늘점검','30일이내','점검진행','일정미설정','정상','계약준비','관리제외'];

function date(value:unknown){
  const text=String(value||'');if(!text)return '-';
  const parsed=new Date(`${text.slice(0,10)}T00:00:00+09:00`);
  return Number.isNaN(parsed.getTime())?'-':parsed.toLocaleDateString('ko-KR');
}
function dateTime(value:unknown){
  const parsed=new Date(String(value||''));
  return Number.isNaN(parsed.getTime())?'-':parsed.toLocaleString('ko-KR');
}
function dueText(row:Row){
  if(row.preventive_status==='계약준비')return '설치·회수 절차 진행 중';
  if(row.preventive_status==='조치필요')return '승인 보고 후속조치 필요';
  if(row.preventive_status==='관리제외')return '알림 제외';
  if(row.inspection_days_remaining===null||row.inspection_days_remaining===undefined)return '점검일 미설정';
  if(row.inspection_days_remaining<0)return `${Math.abs(row.inspection_days_remaining)}일 초과`;
  if(row.inspection_days_remaining===0)return '오늘 점검';
  return `${row.inspection_days_remaining}일 남음`;
}

export default function AdminRentalMaintenanceCenter(){
  const [rows,setRows]=useState<Row[]>([]);
  const [summary,setSummary]=useState<any>({});
  const [selected,setSelected]=useState<Row|null>(null);
  const [filter,setFilter]=useState('전체');
  const [query,setQuery]=useState('');
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const [tone,setTone]=useState<'success'|'error'|'working'>('success');
  const [plan,setPlan]=useState({interval:6,due:'',enabled:true});

  function notify(text:string,nextTone:'success'|'error'|'working'='success'){
    setMessage(text);setTone(nextTone);
  }
  async function body(response:Response){
    const text=await response.text();if(!text)return {};
    try{return JSON.parse(text)}catch{return {error:`서버 응답 오류 (${response.status})`}}
  }
  const load=useCallback(async(keepId?:string)=>{
    try{
      setLoading(true);
      const params=new URLSearchParams();if(query.trim())params.set('q',query.trim());
      const response=await fetch(`/api/admin/rental/maintenance?${params.toString()}`,{cache:'no-store'});
      const result=await body(response);
      if(!response.ok){notify(result.error||'예방점검 현황 조회 오류','error');return;}
      const nextRows:Row[]=result.data||[];setRows(nextRows);setSummary(result.summary||{});
      const targetId=keepId||selected?.id;
      if(targetId)setSelected(nextRows.find(item=>item.id===targetId)||null);
    }catch(error){console.error(error);notify('예방점검 현황을 불러오지 못했습니다.','error');}
    finally{setLoading(false)}
  },[query,selected?.id]);
  useEffect(()=>{void load()},[]);
  useEffect(()=>{
    if(!rows.length)return;
    const params=new URLSearchParams(window.location.search);
    const directFilter=params.get('filter');
    const directId=params.get('asset_id');
    if(directFilter&&FILTERS.includes(directFilter))setFilter(directFilter);
    if(directId&&selected?.id!==directId){
      const target=rows.find(item=>item.id===directId);
      if(target)setSelected(target);
    }
  },[rows,selected?.id]);
  useEffect(()=>{
    if(!selected)return;
    setPlan({
      interval:Number(selected.inspection_interval_months||6),
      due:String(selected.next_inspection_due_at||''),
      enabled:selected.inspection_reminder_enabled!==false,
    });
  },[selected?.id,selected?.updated_at]);

  const filtered=useMemo(()=>rows.filter(row=>filter==='전체'||row.preventive_status===filter),[rows,filter]);
  function choose(row:Row){setSelected(row)}
  function autoDue(){
    if(!selected)return;
    const base=String(
      selected.last_inspected_at||selected.last_maintained_at||selected.acquired_at||selected.created_at||new Date().toISOString()
    ).slice(0,10);
    setPlan({...plan,due:addMonthsDate(base,plan.interval)});
  }
  async function save(){
    if(!selected)return;
    if(plan.enabled&&!plan.due){notify('다음 점검일을 입력하거나 자동계산을 눌러주세요.','error');return;}
    try{
      setSaving(true);notify('예방점검 계획을 저장하고 있습니다.','working');
      const response=await fetch(`/api/admin/rental/assets/${selected.id}/maintenance-plan`,{
        method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          inspection_interval_months:plan.interval,
          next_inspection_due_at:plan.enabled?plan.due:null,
          inspection_reminder_enabled:plan.enabled,
        }),
      });
      const result=await body(response);
      if(!response.ok){notify(result.error||'예방점검 계획 저장 오류','error');return;}
      notify('예방점검 주기와 다음 점검일이 저장되었습니다.','success');
      await load(selected.id);
    }catch{notify('예방점검 계획 저장 요청을 처리하지 못했습니다.','error');}
    finally{setSaving(false)}
  }

  return <main className="maintenance-page"><section className="maintenance-shell">
    <header className="maintenance-title"><div><p>ANMA WORLD PREVENTIVE CARE</p><h1>렌탈 예방점검센터</h1><span>창고 자산과 고객 사용 중 자산의 점검 주기·다음 점검일·후속조치를 함께 관리합니다.</span></div><nav><a href="/admin/rental">상담·계약</a><a href="/admin/rental/operations">납부·회수</a><a href="/admin/rental/assets">자산대장</a></nav></header>

    <section className="maintenance-summary">
      <button className={filter==='전체'?'on':''} onClick={()=>setFilter('전체')}><span>관리 대상</span><b>{summary.total||0}</b></button>
      <button data-tone="danger" className={filter==='조치필요'?'on':''} onClick={()=>setFilter('조치필요')}><span>후속 조치</span><b>{summary.action||0}</b></button>
      <button data-tone="danger" className={filter==='기한초과'?'on':''} onClick={()=>setFilter('기한초과')}><span>기한 초과</span><b>{summary.overdue||0}</b></button>
      <button data-tone="warning" className={filter==='오늘점검'||filter==='30일이내'?'on':''} onClick={()=>setFilter('30일이내')}><span>30일 이내</span><b>{Number(summary.today||0)+Number(summary.upcoming||0)}</b></button>
      <button className={filter==='점검진행'?'on':''} onClick={()=>setFilter('점검진행')}><span>점검·정비 진행</span><b>{summary.active||0}</b></button>
      <button className={filter==='일정미설정'?'on':''} onClick={()=>setFilter('일정미설정')}><span>일정 미설정</span><b>{summary.unset||0}</b></button>
    </section>

    <section className="maintenance-toolbar"><div>{FILTERS.map(item=><button className={filter===item?'on':''} key={item} onClick={()=>setFilter(item)}>{item}</button>)}</div><form onSubmit={event=>{event.preventDefault();void load()}}><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="자산번호·제조번호·상품·모델 검색"/><button disabled={loading}>{loading?'조회 중':'검색'}</button></form></section>
    {message&&<aside className="maintenance-message" data-tone={tone}><b>{tone==='error'?'!':tone==='working'?'…':'✓'}</b><span>{message}</span><button onClick={()=>setMessage('')}>×</button></aside>}

    <section className="maintenance-workspace"><div className="maintenance-list"><header><b>{filter}</b><span>{filtered.length}대</span></header><div>{filtered.length?filtered.map(row=><button key={row.id} className={selected?.id===row.id?'selected':''} onClick={()=>choose(row)}><div><strong>{row.asset_no}</strong><em data-status={row.preventive_status}>{row.preventive_status}</em></div><b>{row.title}</b><span>{row.status==='렌탈중'?(row.customer?.customer_name||row.customer?.name||'고객 미연결'):`${row.brand||'-'} · ${row.model_name||'-'} · ${row.serial_number||'제조번호 미입력'}`}</span><footer><small>{date(row.next_inspection_due_at)}</small><strong>{dueText(row)}</strong></footer></button>):<p>조건에 맞는 자산이 없습니다.</p>}</div></div>

      <div className="maintenance-detail">{!selected?<div className="maintenance-empty"><b>관리할 자산을 선택하세요.</b><span>기한 초과와 일정 미설정 자산부터 확인하는 것이 좋습니다.</span></div>:<>
        <header><div><p>PREVENTIVE PLAN</p><h2>{selected.asset_no}</h2><span>{selected.title} · {selected.brand||'-'} {selected.model_name||'-'}</span></div><em data-status={selected.preventive_status}>{selected.preventive_status}</em></header>
        <section className="maintenance-current"><article><span>자산 상태</span><b>{selected.status} · {selected.condition_grade||'-'}</b></article><article><span>현재 위치</span><b>{selected.location_type||'-'} · {selected.location_text||'-'}</b></article><article><span>현재 고객</span><b>{selected.customer?.customer_name||selected.customer?.name||'배정 없음'}{selected.customer?.phone?` · ${selected.customer.phone}`:''}</b></article><article><span>최근 점검 / 정비</span><b>{dateTime(selected.last_inspected_at)} / {dateTime(selected.last_maintained_at)}</b></article></section>
        {selected.active_care_schedule&&<section className="maintenance-active"><div><b>{selected.active_care_schedule.schedule_kind==='rental_asset_maintenance'?'자산 정비 진행 중':'자산 점검 진행 중'}</b><span>{dateTime(selected.active_care_schedule.scheduled_at)} · {selected.active_care_schedule.assignee||'담당자 미입력'}</span></div><a href={`/admin/schedule?date=${String(selected.active_care_schedule.scheduled_at||'').slice(0,10)}`}>현장 캘린더</a></section>}
        <section className="maintenance-plan"><h3>예방점검 계획</h3><p>기본 권장 주기는 6개월이며 사용환경과 제품 상태에 따라 조정할 수 있습니다.</p><div><label><span>점검 주기</span><select disabled={!plan.enabled} value={plan.interval} onChange={event=>setPlan({...plan,interval:Number(event.target.value)})}><option value="3">3개월</option><option value="6">6개월</option><option value="9">9개월</option><option value="12">12개월</option><option value="18">18개월</option><option value="24">24개월</option></select></label><label><span>다음 점검일</span><input disabled={!plan.enabled} type="date" value={plan.due} onChange={event=>setPlan({...plan,due:event.target.value})}/></label></div><label className="maintenance-toggle"><input type="checkbox" checked={plan.enabled} onChange={event=>setPlan({...plan,enabled:event.target.checked})}/><span>예방점검 알림 사용</span></label><div className="maintenance-plan-actions"><button type="button" disabled={!plan.enabled} onClick={autoDue}>최근 이력 기준 자동계산</button><button type="button" disabled={saving} onClick={()=>void save()}>{saving?'저장 중…':'점검계획 저장'}</button></div></section>
        <section className="maintenance-action"><div><h3>현장 업무 연결</h3><p>{selected.preventive_status==='계약준비'?'설치 또는 회수 절차가 진행 중이므로 완료 후 점검 일정을 생성할 수 있습니다.':selected.status==='렌탈중'?'고객 정보와 설치 주소를 연결해 현장 예방점검 일정을 만듭니다.':'자산대장에서 담당기사와 점검·정비 예정일을 선택합니다.'}</p></div>{selected.preventive_status==='계약준비'?<span>계약 업무 진행 중</span>:<a href={`/admin/rental/assets?asset_id=${selected.id}`}>{selected.status==='렌탈중'?'고객 현장점검 만들기':'점검·정비 일정 만들기'}</a>}</section>
        {selected.last_approved_care&&<section className="maintenance-last"><h3>최근 승인 보고</h3><div><span>{selected.last_approved_care.schedule_kind==='rental_asset_maintenance'?'자산 정비':'자산 점검'}</span><b>{selected.last_approved_care.asset_care_result||'판정 미입력'}</b><time>{dateTime(selected.last_approved_care.completed_at||selected.last_approved_care.scheduled_at)}</time></div></section>}
      </>}</div>
    </section>
  </section></main>;
}
