'use client';

import {useEffect,useMemo,useState} from 'react';
import AdminFieldReport from '@/components/AdminFieldReport';

type Asset={
  id:string;asset_no:string;title:string;status:string;location_text?:string|null;
  current_consultation_id?:string|null;
  customer?:{customer_name?:string|null;name?:string|null;phone?:string|null;address?:string|null}|null;
};
type Technician={id:string;name:string;team_name?:string|null;is_active?:boolean};
type Care={
  id:string;schedule_kind:string;assignee?:string|null;scheduled_at?:string|null;status?:string|null;
  asset_care_condition?:string|null;asset_care_result?:string|null;report_approval_status?:string|null;
  report_rejection_reason?:string|null;photo_count?:number;
};

function localInputValue(date=new Date(Date.now()+24*60*60*1000)){
  const shifted=new Date(date.getTime()-date.getTimezoneOffset()*60_000);
  return shifted.toISOString().slice(0,16);
}
function dateTime(value?:string|null){
  if(!value)return '-';
  const parsed=new Date(value);return Number.isNaN(parsed.getTime())?'-':parsed.toLocaleString('ko-KR');
}

export default function AdminRentalAssetCarePanel({
  asset,onAssetUpdated,
}:{asset:Asset;onAssetUpdated:()=>void}){
  const [history,setHistory]=useState<Care[]>([]);
  const [active,setActive]=useState<Care|null>(null);
  const [technicians,setTechnicians]=useState<Technician[]>([]);
  const [careType,setCareType]=useState<'inspection'|'maintenance'>('inspection');
  const [assignee,setAssignee]=useState('');
  const [scheduledAt,setScheduledAt]=useState(localInputValue());
  const [duration,setDuration]=useState(90);
  const [location,setLocation]=useState(asset.location_text||'');
  const [memo,setMemo]=useState('');
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  const [reportId,setReportId]=useState<string|null>(null);

  async function parse(response:Response){
    const text=await response.text();if(!text)return {};
    try{return JSON.parse(text)}catch{return {error:`서버 응답 오류 (${response.status})`}}
  }
  async function load(){
    try{
      const [careResponse,technicianResponse]=await Promise.all([
        fetch(`/api/admin/rental/assets/${asset.id}/care`,{cache:'no-store'}),
        fetch('/api/admin/technicians',{cache:'no-store'}),
      ]);
      const careBody=await parse(careResponse);const technicianBody=await parse(technicianResponse);
      if(!careResponse.ok){setMessage(careBody.error||'점검·정비 이력 조회 오류');return;}
      setHistory(careBody.data?.history||[]);setActive(careBody.data?.active||null);
      if(technicianResponse.ok){
        const activeTechnicians=(technicianBody.data||[]).filter((item:Technician)=>item.is_active!==false);
        setTechnicians(activeTechnicians);setAssignee(current=>current||activeTechnicians[0]?.name||'');
      }
    }catch(error){console.error(error);setMessage('점검·정비 정보를 불러오지 못했습니다.');}
  }
  useEffect(()=>{
    setLocation(asset.customer?.address||asset.location_text||'');
    if(asset.status==='렌탈중')setCareType('inspection');
    void load();
  },[asset.id]);

  const customerSiteCare=asset.status==='렌탈중'&&Boolean(asset.current_consultation_id);
  const canInspection=['렌탈가능','점검중','렌탈중'].includes(asset.status);
  const canMaintenance=['점검중','정비중','폐기검토','렌탈중'].includes(asset.status);
  const canCreate=useMemo(()=>!active&&(careType==='inspection'?canInspection:canMaintenance),[active,careType,canInspection,canMaintenance]);

  async function createSchedule(){
    if(!assignee){setMessage('담당기사를 선택해 주세요.');return;}
    if(!scheduledAt){setMessage('예정일을 입력해 주세요.');return;}
    if(!window.confirm(`${careType==='inspection'?'점검':'정비'} 일정을 생성할까요?`))return;
    try{
      setSaving(true);setMessage('점검·정비 일정을 만들고 있습니다.');
      const response=await fetch(`/api/admin/rental/assets/${asset.id}/care`,{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({care_type:careType,assignee,scheduled_at:new Date(scheduledAt).toISOString(),duration_minutes:duration,location_text:location,memo}),
      });
      const body=await parse(response);
      if(!response.ok){setMessage(body.error||'일정 생성 오류');return;}
      setMessage('기사 앱에 점검·정비 일정이 배정되었습니다.');setMemo('');
      await load();onAssetUpdated();
    }catch{setMessage('일정 생성 요청을 처리하지 못했습니다.');}
    finally{setSaving(false)}
  }

  return <section className="rental-asset-care">
    <header><div><p>ASSET CARE HISTORY</p><h3>점검·정비 관리</h3><span>기사 전용 보고서와 관리자 승인 결과를 자산 상태에 연결합니다.</span></div>{active&&<em>{active.schedule_kind==='rental_asset_maintenance'?'정비':'점검'} 진행 중</em>}</header>
    {message&&<aside>{message}<button type="button" onClick={()=>setMessage('')}>×</button></aside>}
    <div className="rental-care-create">
      {customerSiteCare&&<p className="wide">현재 고객이 사용 중인 자산입니다. 고객 연락처와 설치 주소가 기사 일정에 자동 연결됩니다.</p>}
      <label><span>업무 유형</span><select value={careType} onChange={event=>setCareType(event.target.value as 'inspection'|'maintenance')}><option value="inspection">{customerSiteCare?'고객 현장 예방점검':'출고 전·반납 후 점검'}</option><option value="maintenance">{customerSiteCare?'고객 현장 후속정비':'자산 정비'}</option></select></label>
      <label><span>담당기사</span><select value={assignee} onChange={event=>setAssignee(event.target.value)}><option value="">기사를 선택하세요</option>{technicians.map(item=><option key={item.id}>{item.name}</option>)}</select></label>
      <label><span>예정일</span><input type="datetime-local" value={scheduledAt} onChange={event=>setScheduledAt(event.target.value)}/></label>
      <label><span>예상 시간</span><input type="number" min="30" max="480" step="30" value={duration} onChange={event=>setDuration(Number(event.target.value))}/></label>
      <label className="wide"><span>점검·정비 위치</span><input value={location} onChange={event=>setLocation(event.target.value)} placeholder={customerSiteCare?'고객 설치 주소':'예: 고양 물류창고 정비구역'}/></label>
      <label className="wide"><span>기사 전달사항</span><textarea value={memo} onChange={event=>setMemo(event.target.value)} placeholder="중점 확인 항목이나 정비 요청사항을 입력하세요."/></label>
      <button type="button" disabled={saving||!canCreate} onClick={()=>void createSchedule()}>{saving?'생성 중…':active?'진행 중인 일정 있음':canCreate?'기사 일정 생성':`현재 ${asset.status} 상태에서는 생성 불가`}</button>
    </div>
    <div className="rental-care-history"><h4>점검·정비 이력 <b>{history.length}</b></h4>{history.length?<div>{history.map(item=><article key={item.id}><div><strong>{item.schedule_kind==='rental_asset_maintenance'?'자산 정비':'자산 점검'}</strong><span>{dateTime(item.scheduled_at)} · {item.assignee||'미배정'}</span></div><div><em data-review={item.report_approval_status||'미제출'}>{item.report_approval_status||item.status||'미제출'}</em><span>{item.asset_care_condition||'-'} · {item.asset_care_result||'-'} · 사진 {item.photo_count||0}장</span></div><button type="button" onClick={()=>setReportId(item.id)}>보고서 보기</button></article>)}</div>:<p>아직 등록된 점검·정비 이력이 없습니다.</p>}</div>
    {reportId&&<AdminFieldReport scheduleId={reportId} onClose={()=>setReportId(null)} onUpdated={()=>{void load();onAssetUpdated()}}/>}
  </section>;
}
