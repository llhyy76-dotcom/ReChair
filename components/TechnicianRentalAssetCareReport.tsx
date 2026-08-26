'use client';

import {useEffect,useMemo,useState} from 'react';

type Photo={id:string;photo_type:string;photo_url:string};
type Report={
  id:string;schedule_kind?:string|null;customer_name?:string|null;service_type?:string|null;
  symptom_text?:string|null;action_text?:string|null;replaced_parts?:string|null;
  asset_care_checklist?:Record<string,string>|null;asset_care_condition?:string|null;
  asset_care_result?:string|null;asset_care_recommendation?:string|null;
  report_approval_status?:string|null;report_rejection_reason?:string|null;
  service_schedule_photos?:Photo[];
};

const CHECKS=[
  ['power','전원·전기'],['remote','리모컨'],['massage','마사지 구동'],['airbag','에어백'],
  ['noise','소음·진동'],['upholstery','가죽·외관'],['safety','안전장치'],['cleaning','세척·위생'],
] as const;
const CHECK_VALUES=['정상','이상','해당없음'];
const CONDITIONS=['정상','경미오염','사용흔적','수리필요','심각손상'];
const RESULTS=['렌탈가능','추가점검','정비필요','폐기검토'];
const PHOTO_TYPES=[
  {type:'front',label:'제품 정면',required:true},
  {type:'side',label:'제품 측면',required:true},
  {type:'label',label:'모델·제조 라벨',required:true},
  {type:'after',label:'점검·정비 완료',required:false},
] as const;

async function parseResponse(response:Response){
  const contentType=response.headers.get('content-type')||'';
  if(contentType.includes('application/json'))return response.json();
  return {error:(await response.text())||`요청 처리 오류 (${response.status})`};
}

function readImage(file:File):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{
    const image=new Image();
    const url=URL.createObjectURL(file);
    image.onload=()=>{URL.revokeObjectURL(url);resolve(image)};
    image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('사진을 읽지 못했습니다.'))};
    image.src=url;
  });
}

async function compressPhoto(file:File){
  if(file.size<=2.5*1024*1024)return file;
  const image=await readImage(file);
  const ratio=Math.min(1,1920/image.naturalWidth,1920/image.naturalHeight);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const context=canvas.getContext('2d');
  if(!context)throw new Error('사진 압축 기능을 사용할 수 없습니다.');
  context.drawImage(image,0,0,canvas.width,canvas.height);
  let output:Blob|null=null;
  for(const quality of [.82,.7,.58,.46]){
    output=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
    if(output&&output.size<=2.5*1024*1024)break;
  }
  if(!output)throw new Error('사진 압축에 실패했습니다.');
  return new File([output],`${Date.now()}.jpg`,{type:'image/jpeg'});
}

export default function TechnicianRentalAssetCareReport({
  scheduleId,onClose,
}:{scheduleId:string;onClose:()=>void}){
  const [report,setReport]=useState<Report|null>(null);
  const [checklist,setChecklist]=useState<Record<string,string>>({});
  const [condition,setCondition]=useState('');
  const [issue,setIssue]=useState('');
  const [action,setAction]=useState('');
  const [parts,setParts]=useState('');
  const [result,setResult]=useState('');
  const [recommendation,setRecommendation]=useState('');
  const [step,setStep]=useState(0);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [uploading,setUploading]=useState<string|null>(null);
  const [message,setMessage]=useState('');

  const isMaintenance=report?.schedule_kind==='rental_asset_maintenance';
  const locked=report?.report_approval_status==='승인';
  const photos=report?.service_schedule_photos||[];
  const photoMap=useMemo(()=>Object.fromEntries(photos.map(photo=>[photo.photo_type,photo])),[photos]);

  async function load(){
    try{
      setLoading(true);
      const response=await fetch(`/api/technician/assignments/${scheduleId}/report`,{cache:'no-store'});
      const body=await parseResponse(response);
      if(!response.ok){setMessage(body.error||'자산 보고서 조회 오류');return;}
      const data:Report=body.data;
      setReport(data);setChecklist(data.asset_care_checklist||{});
      setCondition(data.asset_care_condition||'');setIssue(data.symptom_text||'');
      setAction(data.action_text||'');setParts(data.replaced_parts||'');
      setResult(data.asset_care_result||'');setRecommendation(data.asset_care_recommendation||'');
    }catch(error){console.error(error);setMessage('자산 보고서를 불러오지 못했습니다.');}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[scheduleId]);

  function validate(index:number){
    if(index===0&&(!CHECKS.every(([key])=>checklist[key])||!condition)){
      setMessage('모든 점검 항목과 종합 상태를 선택해 주세요.');return false;
    }
    if(index===1&&(!issue.trim()||!action.trim())){
      setMessage('확인 내용과 점검·정비 조치를 입력해 주세요.');return false;
    }
    if(index===2&&PHOTO_TYPES.filter(item=>item.required).some(item=>!photoMap[item.type])){
      setMessage('정면·측면·제품 라벨 사진을 모두 등록해 주세요.');return false;
    }
    if(index===3&&(!result||!recommendation.trim())){
      setMessage('최종 판정과 관리자 전달사항을 입력해 주세요.');return false;
    }
    setMessage('');return true;
  }

  async function uploadPhoto(type:string,file?:File){
    if(!file||locked)return;
    try{
      setUploading(type);setMessage('사진을 최적화하고 있습니다.');
      const optimized=await compressPhoto(file);
      const form=new FormData();form.append('photo_type',type);form.append('file',optimized);
      const response=await fetch(`/api/technician/assignments/${scheduleId}/report`,{method:'POST',body:form});
      const body=await parseResponse(response);
      if(!response.ok){setMessage(body.error||'사진 업로드 오류');return;}
      setMessage('사진이 등록되었습니다.');await load();
    }catch(error){setMessage(error instanceof Error?error.message:'사진 업로드 오류');}
    finally{setUploading(null)}
  }

  async function removePhoto(photoId:string){
    if(locked||!window.confirm('이 사진을 삭제하시겠습니까?'))return;
    const response=await fetch(`/api/technician/assignments/${scheduleId}/report?photo_id=${encodeURIComponent(photoId)}`,{method:'DELETE'});
    const body=await parseResponse(response);
    if(!response.ok){setMessage(body.error||'사진 삭제 오류');return;}
    setMessage('사진을 삭제했습니다.');await load();
  }

  async function submit(){
    for(let index=0;index<4;index+=1){if(!validate(index)){setStep(index);return;}}
    if(!window.confirm(`${isMaintenance?'정비':'점검'} 보고서를 관리자 검토대기로 제출할까요?`))return;
    try{
      setSaving(true);setMessage('보고서를 제출하고 있습니다.');
      const response=await fetch(`/api/technician/assignments/${scheduleId}/report`,{
        method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          symptom_text:issue,action_text:action,replaced_parts:parts,
          asset_care_checklist:checklist,asset_care_condition:condition,
          asset_care_result:result,asset_care_recommendation:recommendation,
        }),
      });
      const body=await parseResponse(response);
      if(!response.ok){setMessage(body.error||'보고서 제출 오류');return;}
      setMessage('관리자 검토대기로 제출되었습니다.');await load();
    }catch{setMessage('보고서 제출 요청을 처리하지 못했습니다.');}
    finally{setSaving(false)}
  }

  const steps=['점검표','조치','사진','판정','제출'];
  return <div className="field-report-backdrop asset-care-backdrop" onClick={onClose}>
    <div className="field-report-panel asset-care-panel" onClick={event=>event.stopPropagation()}>
      <header><div><p>ANMA WORLD RENTAL ASSET CARE</p><h2>{isMaintenance?'렌탈 자산 정비보고':'렌탈 자산 점검보고'}</h2><span>{report?.service_type||'자산 정보를 불러오는 중입니다.'}</span></div><button type="button" onClick={onClose}>×</button></header>
      {message&&<aside>{message}</aside>}
      {report?.report_approval_status==='반려'&&<div className="asset-care-rejection"><b>관리자 반려 사유</b><p>{report.report_rejection_reason||'보완 요청 내용을 확인해 주세요.'}</p></div>}
      {locked&&<div className="asset-care-approved">승인 완료된 보고서입니다. 내용은 조회만 가능합니다.</div>}
      {loading?<div className="admin-report-ing">보고서를 불러오고 있습니다.</div>:<>
        <nav className="work-wizard">{steps.map((label,index)=><button type="button" key={label} className={index===step?'active':index<step?'done':''} onClick={()=>setStep(index)}><b>{index<step?'✓':index+1}</b>{label}</button>)}</nav>
        {step===0&&<section className="wizard-section"><div className="wizard-heading"><small>STEP 1</small><h3>제품 기능과 외관을 확인하세요</h3><p>각 항목을 직접 확인한 결과와 종합 상태를 선택합니다.</p></div>
          <div className="asset-check-grid">{CHECKS.map(([key,label])=><article key={key}><b>{label}</b><div>{CHECK_VALUES.map(value=><button type="button" disabled={locked} className={checklist[key]===value?'selected':''} onClick={()=>setChecklist({...checklist,[key]:value})} key={value}>{value}</button>)}</div></article>)}</div>
          <h4>종합 외관·작동 상태</h4><div className="choice-grid">{CONDITIONS.map(value=><button type="button" disabled={locked} className={condition===value?'selected':''} onClick={()=>setCondition(value)} key={value}>{value}</button>)}</div>
        </section>}
        {step===1&&<section className="wizard-section"><div className="wizard-heading"><small>STEP 2</small><h3>확인 내용과 조치를 기록하세요</h3></div>
          <label className="wizard-textarea"><span>확인 내용·이상 증상</span><textarea disabled={locked} value={issue} onChange={event=>setIssue(event.target.value)} placeholder="이상이 없으면 '전체 기능 정상'으로 기록하세요."/></label>
          <label className="wizard-textarea"><span>{isMaintenance?'정비 내용':'점검·세척 내용'}</span><textarea disabled={locked} value={action} onChange={event=>setAction(event.target.value)} placeholder="실행한 점검, 세척, 조정, 수리 내용을 기록하세요."/></label>
          <label className="wizard-textarea"><span>사용 부품·소모품 (선택)</span><textarea disabled={locked} value={parts} onChange={event=>setParts(event.target.value)} placeholder="부품명과 수량을 기록하세요."/></label>
        </section>}
        {step===2&&<section className="wizard-section"><div className="wizard-heading"><small>STEP 3</small><h3>점검 증빙 사진을 등록하세요</h3><p>정면·측면·라벨은 필수이며 사진은 자동으로 최적화됩니다.</p></div>
          <div className="report-photo-grid">{PHOTO_TYPES.map(item=>{const photo=photoMap[item.type];return <article className={`photo-slot ${photo?'has-photo':''}`} key={item.type}><div className="photo-slot-head"><div><b>{item.label}</b><em className={item.required?'required':'optional'}>{item.required?'필수':'선택'}</em></div></div>{photo?<div className="photo-preview-box"><a href={photo.photo_url} target="_blank" rel="noreferrer"><img src={photo.photo_url} alt={item.label}/></a>{!locked&&<button className="photo-remove-icon" type="button" onClick={()=>void removePhoto(photo.id)}>×</button>}</div>:<label className="photo-empty-box"><span className="camera-icon">📷</span><strong>{item.label} 촬영</strong><b>{uploading===item.type?'등록 중…':'사진 선택'}</b><input className="photo-file-input" disabled={locked||Boolean(uploading)} type="file" accept="image/*" capture="environment" onChange={event=>void uploadPhoto(item.type,event.target.files?.[0])}/></label>}</article>})}</div>
        </section>}
        {step===3&&<section className="wizard-section"><div className="wizard-heading"><small>STEP 4</small><h3>자산의 다음 상태를 판정하세요</h3></div><div className="choice-grid compact">{RESULTS.map(value=><button type="button" disabled={locked} className={result===value?'selected':''} onClick={()=>setResult(value)} key={value}>{value}</button>)}</div><label className="wizard-textarea"><span>관리자 전달사항·후속 권고</span><textarea disabled={locked} value={recommendation} onChange={event=>setRecommendation(event.target.value)} placeholder="재렌탈 준비, 추가 정비, 폐기 검토 등 필요한 후속 조치를 적어주세요."/></label></section>}
        {step===4&&<section className="wizard-section report-review-card"><div className="wizard-heading"><small>STEP 5</small><h3>최종 제출 내용을 확인하세요</h3><p>제출 후 관리자가 승인하면 자산 상태가 자동 변경됩니다.</p></div><dl><div><dt>업무 구분</dt><dd>{isMaintenance?'렌탈 자산 정비':'렌탈 자산 점검'}</dd></div><div><dt>종합 상태</dt><dd>{condition||'미선택'}</dd></div><div><dt>최종 판정</dt><dd>{result||'미선택'}</dd></div><div><dt>증빙 사진</dt><dd>{photos.length}장</dd></div><div><dt>후속 권고</dt><dd>{recommendation||'미입력'}</dd></div></dl>{!locked&&<button className="primary final-save" disabled={saving} type="button" onClick={()=>void submit()}>{saving?'제출 중…':'관리자 검토 요청'}</button>}</section>}
        <footer className="wizard-footer"><button className="wizard-back" type="button" disabled={step===0} onClick={()=>setStep(Math.max(0,step-1))}>이전</button>{step<4?<button className="wizard-next" type="button" onClick={()=>{if(validate(step))setStep(step+1)}}>다음 단계</button>:<button className="wizard-close" type="button" onClick={onClose}>닫기</button>}</footer>
      </>}
    </div>
  </div>;
}
