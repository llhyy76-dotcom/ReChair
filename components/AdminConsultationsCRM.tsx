'use client';
import {useEffect,useState} from 'react';
import AdminRentalCRMPanel from './AdminRentalCRMPanel';
import { TRANSPORT_BOOKING_LABEL, TRANSPORT_CATEGORIES, isTransportBookingMessage, transportDateTimeInput } from '@/lib/transportBooking';
const STATUS=['신규','상담중','견적발송','예약완료','방문완료','판매완료','계약완료','운영중','계약종료','종료'];
const SERVICE=['전체','렌탈 전체','중고구매','중고판매','이전설치',TRANSPORT_BOOKING_LABEL,...TRANSPORT_CATEGORIES.map(category=>category.label),'폐기수거','출장수리','부품구매','개인용 안마의자 렌탈','영업용(코인형) 안마의자 렌탈'];
type MessageTone='success'|'error'|'working';
export default function AdminConsultationsCRM({initialService='전체'}:{initialService?:string}){
 const [rows,setRows]=useState<any[]>([]),[selected,setSelected]=useState<any>(null),[status,setStatus]=useState('전체'),[service,setService]=useState(initialService),[q,setQ]=useState(''),[message,setMessage]=useState(''),[scheduleOpen,setScheduleOpen]=useState(false);
 const [messageTone,setMessageTone]=useState<MessageTone>('success'),[saving,setSaving]=useState(false);
 const [schedule,setSchedule]=useState({scheduled_at:'',assignee:'',duration_minutes:60,region:'',address:'',memo:''});
 function notify(text:string,tone:MessageTone='success'){setMessage(text);setMessageTone(tone)}
 async function responseJson(response:Response){const text=await response.text();if(!text)return {};try{return JSON.parse(text)}catch{return {error:`서버 응답을 확인할 수 없습니다. (HTTP ${response.status})`}}}
 async function load(){try{const p=new URLSearchParams();if(status!=='전체')p.set('status',status);if(service!=='전체')p.set('service',service);if(q.trim())p.set('q',q.trim());const r=await fetch('/api/admin/consultations?'+p.toString(),{cache:'no-store'});const j=await responseJson(r);if(!r.ok){notify(j.error||'조회 오류','error');return;}const nextRows=j.data||[];setRows(nextRows);const directId=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('consultation_id'):null;const targetId=selected?.id||directId;if(targetId){const f=nextRows.find((x:any)=>x.id===targetId);if(f)setSelected(f)}}catch(error){console.error('consultation load error',error);notify('상담 목록을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.','error')}}
 useEffect(()=>{load()},[status,service]);
 async function save():Promise<boolean>{if(!selected)return false;try{setSaving(true);notify('변경사항을 저장하고 있습니다.','working');const r=await fetch('/api/admin/consultations/'+selected.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(selected)});const j=await responseJson(r);if(!r.ok){notify(j.error||`저장 오류 (HTTP ${r.status})`,'error');return false;}setSelected((current:any)=>({...current,...j.data,schedule_count:current?.schedule_count||0}));notify(`저장 완료 · ${new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}`,'success');await load();return true}catch(error){console.error('consultation save error',error);notify('저장 요청에 실패했습니다. 인터넷 연결 후 다시 눌러 주세요.','error');return false}finally{setSaving(false)}}
 async function saveLocation(address=selected?.address||'',region=selected?.region||''){if(!selected)return;if(!String(address).trim()||!String(region).trim()){notify('주소와 지역을 입력해 주세요.','error');return;}try{notify('방문 위치를 저장하고 있습니다.','working');const r=await fetch('/api/admin/consultations/'+selected.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({address,region})});const j=await responseJson(r);if(!r.ok){notify(j.error||'방문 위치 저장 오류','error');return;}setSelected((current:any)=>({...current,...j.data}));notify('방문 위치가 저장되었습니다. AI 배정에서 바로 사용할 수 있습니다.','success');await load()}catch(error){console.error('location save error',error);notify('방문 위치를 저장하지 못했습니다.','error')}}
 function openSchedule(){
  const transportNote=isTransportBookingMessage(selected?.message)
    ? selected.message.split('\n').slice(2).join('\n')
    : '';
  setSchedule({
   scheduled_at:selectedTransport?transportDateTimeInput(selected?.next_action_at):selected?.next_action_at?.slice(0,16)||'',
   assignee:selected?.assignee||'',
   duration_minutes:60,
   region:selected?.region||'',
   address:selected?.address||'',
   memo:[selected?.memo,transportNote].filter(Boolean).join('\n\n'),
  });
  setScheduleOpen(true);
 }
 async function createSchedule(){if(!selected)return;if(!schedule.scheduled_at){notify(selectedTransport?'운송 일시를 입력해 주세요.':'방문 일시를 입력해 주세요.','error');return;}const payload=selectedTransport?{...schedule,scheduled_at:schedule.scheduled_at+'+09:00'}:schedule;try{notify(selectedTransport?'운송 일정을 생성하고 있습니다.':'AS 일정을 생성하고 있습니다.','working');const r=await fetch('/api/admin/consultations/'+selected.id+'/schedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const j=await responseJson(r);if(!r.ok){notify(j.error||'일정 생성 오류','error');return;}notify(selectedTransport?'운송 일정이 생성되었습니다.':'AS 일정이 생성되었습니다.','success');setScheduleOpen(false);await load()}catch(error){console.error('schedule create error',error);notify('AS 일정을 생성하지 못했습니다.','error')}}

 function inferRegion(address:string){
  const a=(address||'').trim();
  if(!a)return '';
  const parts=a.split(/\s+/).filter(Boolean);
  if(!parts.length)return '';
  const metro=['서울특별시','부산광역시','대구광역시','인천광역시','광주광역시','대전광역시','울산광역시','세종특별자치시'];
  if(metro.includes(parts[0])) return [parts[0].replace('특별시','').replace('광역시','').replace('특별자치시',''),parts[1]].filter(Boolean).join(' ');
  if(parts[0].endsWith('도')) return [parts[1],parts[2]&&/(구|군)$/.test(parts[2])?parts[2]:''].filter(Boolean).join(' ');
  return parts.slice(0,2).join(' ');
 }
 function setAddress(address:string){patch('address',address);const r=inferRegion(address);if(r)patch('region',r)}
 function moveToCrmTop(){
  if(typeof window==='undefined'||!window.matchMedia('(max-width: 700px)').matches)return;
  window.requestAnimationFrame(()=>{
   document.querySelector('.crm-page')?.scrollIntoView({behavior:'smooth',block:'start'});
  });
 }
 function chooseConsultation(row:any){setSelected(row);moveToCrmTop()}
 function backToList(){setSelected(null);setScheduleOpen(false);moveToCrmTop()}
 function openAddressSearch(){
  const w=window as any;
  const launch=()=>new w.daum.Postcode({oncomplete:(data:any)=>{const addr=data.roadAddress||data.jibunAddress||data.address||'';const r=inferRegion(addr);setSelected((current:any)=>({...current,address:addr,region:r||current?.region||''}));notify('주소를 선택했습니다. 저장 중입니다.','working');void saveLocation(addr,r)}}).open();
  if(w.daum?.Postcode){launch();return;}
  const existing=document.getElementById('daum-postcode-script') as HTMLScriptElement|null;
  if(existing){existing.addEventListener('load',launch,{once:true});return;}
  const script=document.createElement('script');script.id='daum-postcode-script';script.src='https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';script.onload=launch;script.onerror=()=>notify('주소 검색 서비스를 불러오지 못했습니다. 주소를 직접 입력해 주세요.','error');document.head.appendChild(script);
 }

 const rentalOnly=initialService==='렌탈 전체';
 const selectedTransport=isTransportBookingMessage(selected?.message);
 const scheduleTitle=selectedTransport?'운송 일정 생성':'AS 일정 생성';
 const patch=(k:string,v:any)=>setSelected((s:any)=>({...s,[k]:v}));const photos=selected?[['앞면',selected.photo_front_url],['측면',selected.photo_side_url],['라벨',selected.photo_label_url],['후면',selected.photo_back_url]]:[];
 return <div className={`crm ${selected?'crm-has-selection':''}`}><header><div><p>{rentalOnly?'ANMA WORLD RENTAL ADMIN':'ANMA WORLD ADMIN'}</p><h1>{rentalOnly?'렌탈 상담 관리':'상담 CRM'}</h1><span>{rentalOnly?'렌탈 상담부터 견적·계약·설치·운영까지 관리합니다.':'상담 접수부터 일정 배정과 완료까지 관리합니다.'}</span></div><div className="crm-top-links"><a href="/admin/dashboard">운영 대시보드</a>{rentalOnly&&<><a href="/admin/rental/operations">운영·납부센터</a><a href="/admin/rental/assets">개별 자산대장</a><a href="/admin/rental/maintenance">예방점검센터</a></>}<a href="/admin/schedule">현장 일정</a></div></header>
 <div className="toolbar"><div><input value={q} onChange={e=>setQ(e.target.value)} placeholder="이름, 연락처, 지역, 모델명, 접수번호 검색" onKeyDown={e=>e.key==='Enter'&&load()}/><button onClick={load}>검색</button></div><select value={service} onChange={e=>setService(e.target.value)}>{SERVICE.map(v=><option key={v}>{v}</option>)}</select></div>
 <nav><button className={status==='전체'?'on':''} onClick={()=>setStatus('전체')}>전체</button>{STATUS.map(v=><button className={status===v?'on':''} onClick={()=>setStatus(v)} key={v}>{v}</button>)}</nav>{message&&<aside className="crm-save-toast" data-tone={messageTone} role="status" aria-live="polite"><b>{messageTone==='success'?'✓':messageTone==='error'?'!':'…'}</b><span>{message}</span><button type="button" onClick={()=>setMessage('')} aria-label="알림 닫기">×</button></aside>}
 <main><section className="list">{rows.length?rows.map(r=><button className={selected?.id===r.id?'on':''} onClick={()=>chooseConsultation(r)} key={r.id}><div><b>{r.customer_name||'이름 없음'}</b><span>{r.phone}</span><em>{r.region||'지역 미입력'}</em></div><div><strong>{r.service_type}</strong><small>{r.rental_stage||r.status}</small></div></button>):<p>조건에 맞는 상담이 없습니다.</p>}</section>
 <section className="detail">{!selected?<div className="empty"><b>상담을 선택하세요.</b><p>왼쪽 목록에서 상담을 선택합니다.</p></div>:<><button className="crm-mobile-back" type="button" onClick={backToList}><span>‹</span> 상담 목록으로</button><div className="title"><div><p>{selected.service_type}</p><h2>{selected.customer_name}</h2><span>{selected.phone} · {selected.region||'지역 미입력'}</span></div><div className="title-actions"><a href={'tel:'+(selected.phone||'')}>전화하기</a><a className="ai-dispatch-link" href={'/admin/dispatch-ai?consultation_id='+encodeURIComponent(selected.id)}>AI 배정</a>{!String(selected.service_type||'').includes('렌탈')&&<button onClick={openSchedule}>{scheduleTitle}</button>}</div></div>
 <div className="schedule-summary"><div><span>등록 일정</span><b>{selected.schedule_count||0}건</b></div><div><span>다음 일정</span><b>{selected.next_action_at?new Date(selected.next_action_at).toLocaleString('ko-KR'):'-'}</b></div><a href={'/admin/schedule?consultation_id='+selected.id}>일정 보기 ›</a></div>
 <div className="location-card"><div className="location-head"><div><span>방문 위치</span><b>AI 배정에 사용할 고객 주소</b></div><div className="location-actions"><button type="button" onClick={openAddressSearch}>주소 검색</button><button type="button" onClick={()=>saveLocation()}>위치 저장</button></div></div><label><span>전체 주소</span><input value={selected.address||''} onChange={e=>setAddress(e.target.value)} placeholder="예: 경기도 고양시 덕양구 화정로 00"/></label><div className="location-grid"><label><span>지역 (자동 입력)</span><input value={selected.region||''} onChange={e=>patch('region',e.target.value)} placeholder="예: 고양시 덕양구"/></label><div className="location-status"><span>AI 배정 준비</span><b>{selected.address&&selected.region?'완료':'주소 입력 필요'}</b></div></div></div>
 {selectedTransport&&(
  <section className="transport-booking-detail" aria-labelledby="transport-booking-detail-title">
   <h3 id="transport-booking-detail-title">운송 신청 상세</h3>
   <p>{selected.message.split('\n').slice(1).join('\n')}</p>
  </section>
 )}
 {String(selected.service_type||'').includes('렌탈')&&<AdminRentalCRMPanel consultation={selected} onChange={patch} onSave={save} onRefresh={load} saving={saving}/>}
 <div className="fields"><label><span>처리상태</span><select value={selected.status} disabled={String(selected.service_type||'').includes('렌탈')} title={String(selected.service_type||'').includes('렌탈')?'렌탈 9단계와 설치 승인 결과에 따라 자동 변경됩니다.':undefined} onChange={e=>patch('status',e.target.value)}>{STATUS.map(v=><option key={v}>{v}</option>)}</select></label><label><span>담당자</span><input value={selected.assignee||''} onChange={e=>patch('assignee',e.target.value)}/></label><label><span>견적금액</span><input type="number" value={selected.estimate_amount||0} onChange={e=>patch('estimate_amount',Number(e.target.value))}/></label><label><span>다음 일정</span><input type="datetime-local" value={selectedTransport?transportDateTimeInput(selected.next_action_at):selected.next_action_at?.slice(0,16)||''} onChange={e=>patch('next_action_at',e.target.value?(selectedTransport?e.target.value+'+09:00':e.target.value):null)}/></label></div>
 {!selectedTransport&&<div className="product"><div><span>브랜드</span><b>{selected.brand||'-'}</b></div><div><span>모델명</span><b>{selected.model_name||'-'}</b></div><div><span>연결상품</span><b>{selected.product_title||'-'}</b></div></div>}<label className="memo"><span>관리자 메모</span><textarea value={selected.memo||''} onChange={e=>patch('memo',e.target.value)} placeholder="통화내용과 후속조치를 기록하세요."/></label>{!selectedTransport&&<div className="photos">{photos.map(([n,u])=><div key={n}><b>{n}</b>{u?<a href={u} target="_blank"><img src={u} alt={n}/></a>:<p>사진 없음</p>}</div>)}</div>}<footer><button type="button" disabled={saving} onClick={()=>void save()}>{saving?'저장 중…':'변경사항 저장'}</button></footer></>}</section></main>
 {scheduleOpen&&selected&&<div className="crm-schedule-backdrop" onClick={()=>setScheduleOpen(false)}><div className="crm-schedule-modal" data-transport={selectedTransport} role="dialog" aria-modal="true" aria-label={scheduleTitle} onClick={e=>e.stopPropagation()}><div className="crm-schedule-head"><div>{!selectedTransport&&<p>CREATE SCHEDULE</p>}<h2>{scheduleTitle}</h2><span>{selected.customer_name} · {selected.phone}</span></div><button type="button" aria-label="일정 창 닫기" onClick={()=>setScheduleOpen(false)}>×</button></div><div className="crm-schedule-fields"><label><span>{selectedTransport?'운송 일시 (한국 시간)':'방문 일시'}</span><input type="datetime-local" value={schedule.scheduled_at} onChange={e=>setSchedule({...schedule,scheduled_at:e.target.value})}/></label><label><span>담당자</span><input value={schedule.assignee} onChange={e=>setSchedule({...schedule,assignee:e.target.value})}/></label><label><span>예상 소요시간</span><input type="number" min="10" step="10" value={schedule.duration_minutes} onChange={e=>setSchedule({...schedule,duration_minutes:Number(e.target.value)})}/></label><label><span>지역</span><input value={schedule.region} onChange={e=>setSchedule({...schedule,region:e.target.value})}/></label><label><span>{selectedTransport?'출발지 주소':'방문 주소'}</span><input value={schedule.address} onChange={e=>setSchedule({...schedule,address:e.target.value})}/></label></div><label className="crm-schedule-memo"><span>일정 메모</span><textarea value={schedule.memo} onChange={e=>setSchedule({...schedule,memo:e.target.value})}/></label><footer><button className="cancel" onClick={()=>setScheduleOpen(false)}>취소</button><button onClick={createSchedule}>일정 생성</button></footer></div></div>}</div>}
