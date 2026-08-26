import {NextRequest,NextResponse} from 'next/server';
import {requireAdmin} from '@/lib/adminAuth';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {availabilityCheck,kstDayRange,overlaps} from '@/lib/dispatchRecommendation';
import {recordRentalAssetEvent,syncRentalProductFromAssets} from '@/lib/rentalAsset';

export const dynamic='force-dynamic';

const CARE_KINDS=['rental_asset_inspection','rental_asset_maintenance'];

function unauthorized(error:unknown){
  return error instanceof Error&&(
    error.message==='ADMIN_UNAUTHORIZED'||error.message==='UNAUTHORIZED'
  );
}

function isActiveCare(schedule:any){
  if(schedule.status==='취소')return false;
  return !(schedule.status==='완료'&&schedule.report_approval_status==='승인');
}

async function validateTechnician({
  supabase,assignee,requestedStart,durationMinutes,
}:{
  supabase:ReturnType<typeof getSupabaseServer>;
  assignee:string;requestedStart:Date;durationMinutes:number;
}){
  const {data:technician,error:technicianError}=await supabase
    .from('technicians')
    .select('id,name,is_active,daily_capacity')
    .eq('name',assignee)
    .single();
  if(technicianError||!technician||!technician.is_active){
    throw new Error('ACTIVE_TECHNICIAN_REQUIRED');
  }

  const dateText=new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(requestedStart);
  const {start,end}=kstDayRange(dateText);
  const {data:availability,error:availabilityError}=await supabase
    .from('technician_availability')
    .select('technician_id,availability_type,start_time,end_time,note')
    .eq('technician_id',technician.id)
    .eq('work_date',dateText)
    .maybeSingle();
  if(availabilityError)throw availabilityError;
  const available=availabilityCheck({
    technician,availability,requestedStart,requestedDuration:durationMinutes,
  });
  if(!available.available)throw new Error(`TECHNICIAN_UNAVAILABLE:${available.reason}`);

  const {data:existing,error:existingError}=await supabase
    .from('service_schedules')
    .select('id,assignee,scheduled_at,duration_minutes,status')
    .eq('assignee',assignee)
    .gte('scheduled_at',start)
    .lt('scheduled_at',end)
    .neq('status','취소');
  if(existingError)throw existingError;
  if((existing||[]).some(schedule=>overlaps(schedule,requestedStart,durationMinutes))){
    throw new Error('SCHEDULE_CONFLICT');
  }
  if((existing||[]).length>=Math.max(1,Number(technician.daily_capacity||5))){
    throw new Error('TECHNICIAN_CAPACITY');
  }
}

async function loadCare(
  supabase:ReturnType<typeof getSupabaseServer>,
  assetId:string
){
  const {data:history,error}=await supabase
    .from('service_schedules')
    .select(`
      id,rental_asset_id,schedule_kind,service_type,assignee,scheduled_at,
      duration_minutes,status,memo,symptom_text,action_text,replaced_parts,
      asset_care_condition,asset_care_result,asset_care_recommendation,
      field_report_updated_at,report_approval_status,report_rejection_reason,
      report_reviewed_at,completed_at,created_at
    `)
    .eq('rental_asset_id',assetId)
    .in('schedule_kind',CARE_KINDS)
    .order('scheduled_at',{ascending:false})
    .limit(100);
  if(error)throw error;

  const ids=(history||[]).map(item=>item.id);
  let photoCounts:Record<string,number>={};
  if(ids.length){
    const {data:photos,error:photoError}=await supabase
      .from('service_schedule_photos').select('schedule_id').in('schedule_id',ids);
    if(photoError)throw photoError;
    photoCounts=(photos||[]).reduce((map:Record<string,number>,photo:any)=>{
      map[photo.schedule_id]=(map[photo.schedule_id]||0)+1;
      return map;
    },{});
  }
  const rows=(history||[]).map(row=>({...row,photo_count:photoCounts[row.id]||0}));
  return {history:rows,active:rows.find(isActiveCare)||null};
}

export async function GET(
  _req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    await requireAdmin();
    const {id}=await params;
    const supabase=getSupabaseServer();
    const {data:asset,error}=await supabase
      .from('rental_assets').select('*').eq('id',id).maybeSingle();
    if(error)throw error;
    if(!asset)return NextResponse.json({error:'렌탈 자산을 찾을 수 없습니다.'},{status:404});
    return NextResponse.json({data:{asset,...await loadCare(supabase,id)}});
  }catch(error:unknown){
    if(unauthorized(error))return NextResponse.json({error:'관리자 로그인이 필요합니다.'},{status:401});
    return NextResponse.json({error:error instanceof Error?error.message:'점검·정비 이력 조회 오류'},{status:500});
  }
}

export async function POST(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    await requireAdmin();
    const {id}=await params;
    const body=await req.json();
    const careType=String(body.care_type||'inspection');
    if(!['inspection','maintenance'].includes(careType)){
      return NextResponse.json({error:'점검 또는 정비 유형을 선택해 주세요.'},{status:400});
    }
    const scheduleKind=careType==='maintenance'
      ?'rental_asset_maintenance'
      :'rental_asset_inspection';
    const nextAssetStatus=careType==='maintenance'?'정비중':'점검중';
    const allowedStatuses=careType==='maintenance'
      ?['점검중','정비중','폐기검토','렌탈중']
      :['렌탈가능','점검중','렌탈중'];
    const supabase=getSupabaseServer();
    const {data:asset,error:assetError}=await supabase
      .from('rental_assets').select('*').eq('id',id).single();
    if(assetError||!asset)return NextResponse.json({error:'렌탈 자산을 찾을 수 없습니다.'},{status:404});
    if(!allowedStatuses.includes(String(asset.status))){
      return NextResponse.json({
        error:`현재 '${asset.status}' 상태에서는 ${careType==='maintenance'?'정비':'점검'} 일정을 만들 수 없습니다.`,
      },{status:409});
    }
    const care=await loadCare(supabase,id);
    if(care.active){
      return NextResponse.json({error:'이미 진행 중이거나 관리자 검토 전인 점검·정비 일정이 있습니다.'},{status:409});
    }

    const requestedStart=new Date(body.scheduled_at||'');
    if(Number.isNaN(requestedStart.getTime())){
      return NextResponse.json({error:'점검·정비 예정일을 입력해 주세요.'},{status:400});
    }
    const assignee=String(body.assignee||'').trim();
    if(!assignee)return NextResponse.json({error:'담당기사를 선택해 주세요.'},{status:400});
    const requestedDuration=Number(body.duration_minutes||90);
    if(!Number.isFinite(requestedDuration)){
      return NextResponse.json({error:'예상 소요시간을 숫자로 입력해 주세요.'},{status:400});
    }
    const durationMinutes=Math.max(30,Math.min(480,requestedDuration));
    await validateTechnician({supabase,assignee,requestedStart,durationMinutes});

    const customerSiteCare=asset.status==='렌탈중'&&Boolean(asset.current_consultation_id);
    let consultation:any=null;
    if(customerSiteCare){
      const {data,error}=await supabase.from('consultations')
        .select('id,customer_name,name,phone,region,address,rental_stage')
        .eq('id',asset.current_consultation_id).maybeSingle();
      if(error)throw error;
      if(!data)return NextResponse.json({error:'렌탈중 자산에 연결된 고객 계약을 찾을 수 없습니다.'},{status:409});
      consultation=data;
    }
    const locationText=String(
      body.location_text||consultation?.address||asset.location_text||''
    ).trim();
    const memo=[
      `[렌탈 자산 ${careType==='maintenance'?'정비':'점검'}] ${asset.asset_no}`,
      `${asset.title} · ${asset.brand||'-'} ${asset.model_name||'-'}`,
      asset.serial_number?`제조번호: ${asset.serial_number}`:null,
      String(body.memo||'').trim()||null,
    ].filter(Boolean).join('\n');
    const now=new Date().toISOString();
    const {data:schedule,error:scheduleError}=await supabase
      .from('service_schedules')
      .insert({
        consultation_id:customerSiteCare?asset.current_consultation_id:null,
        rental_asset_id:id,
        schedule_kind:scheduleKind,
        customer_name:customerSiteCare
          ?consultation?.customer_name||consultation?.name||`${asset.asset_no} 자산`
          :`${asset.asset_no} 자산`,
        phone:customerSiteCare?consultation?.phone||null:null,
        region:customerSiteCare?consultation?.region||null:null,
        address:locationText||null,
        service_type:customerSiteCare
          ?`${asset.title} · 렌탈 현장 ${careType==='maintenance'?'후속정비':'예방점검'}`
          :`${asset.title} · 렌탈 자산 ${careType==='maintenance'?'정비':'점검'}`,
        assignee,
        scheduled_at:requestedStart.toISOString(),
        duration_minutes:durationMinutes,
        status:'배정완료',
        memo,
        updated_at:now,
      })
      .select('*')
      .single();
    if(scheduleError)throw scheduleError;

    if(!customerSiteCare){
      const {error:updateError}=await supabase.from('rental_assets').update({
        status:nextAssetStatus,
        location_type:'정비처',
        location_text:locationText||asset.location_text,
        updated_at:now,
      }).eq('id',id);
      if(updateError){
        await supabase.from('service_schedules').delete().eq('id',schedule.id);
        throw updateError;
      }
    }
    await recordRentalAssetEvent({
      supabase,assetId:id,consultationId:customerSiteCare?asset.current_consultation_id:null,
      scheduleId:schedule.id,
      eventType:careType==='maintenance'?'maintenance_scheduled':'inspection_scheduled',
      fromStatus:asset.status,toStatus:customerSiteCare?asset.status:nextAssetStatus,actorType:'admin',
      detail:{scheduled_at:requestedStart.toISOString(),assignee,customer_site:customerSiteCare},
    });
    await syncRentalProductFromAssets(supabase,asset.product_id);
    return NextResponse.json({data:schedule},{status:201});
  }catch(error:unknown){
    if(unauthorized(error))return NextResponse.json({error:'관리자 로그인이 필요합니다.'},{status:401});
    const message=error instanceof Error?error.message:'';
    if(message==='ACTIVE_TECHNICIAN_REQUIRED')return NextResponse.json({error:'활성 상태의 기사에게만 배정할 수 있습니다.'},{status:400});
    if(message.startsWith('TECHNICIAN_UNAVAILABLE:'))return NextResponse.json({error:`선택한 기사는 배정할 수 없습니다. ${message.split(':').slice(1).join(':')}`},{status:409});
    if(message==='SCHEDULE_CONFLICT')return NextResponse.json({error:'선택한 기사에게 같은 시간대의 일정이 있습니다.'},{status:409});
    if(message==='TECHNICIAN_CAPACITY')return NextResponse.json({error:'선택한 기사의 일일 처리한도를 초과합니다.'},{status:409});
    console.error('rental asset care schedule error',error);
    return NextResponse.json({error:message||'점검·정비 일정 생성 오류'},{status:500});
  }
}
