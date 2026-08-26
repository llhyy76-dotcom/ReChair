import {NextRequest,NextResponse} from 'next/server';
import {requireAdmin} from '@/lib/adminAuth';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {kstDate,preventiveStatus} from '@/lib/rentalMaintenance';

export const dynamic='force-dynamic';

function unauthorized(error:unknown){
  return error instanceof Error&&(
    error.message==='ADMIN_UNAUTHORIZED'||error.message==='UNAUTHORIZED'
  );
}

function activeCare(schedule:any){
  if(!schedule||schedule.status==='취소')return false;
  return !(schedule.status==='완료'&&schedule.report_approval_status==='승인');
}

export async function GET(req:NextRequest){
  try{
    await requireAdmin();
    const supabase=getSupabaseServer();
    const keyword=String(req.nextUrl.searchParams.get('q')||'').trim();
    const today=kstDate();
    let query=supabase.from('rental_assets').select('*').order('updated_at',{ascending:false}).limit(1500);
    if(keyword){
      const safe=keyword.replace(/[%_,]/g,' ');
      query=query.or(
        `asset_no.ilike.%${safe}%,serial_number.ilike.%${safe}%,title.ilike.%${safe}%,brand.ilike.%${safe}%,model_name.ilike.%${safe}%,location_text.ilike.%${safe}%`
      );
    }
    const {data:assets,error:assetError}=await query;
    if(assetError)throw assetError;

    const assetIds=(assets||[]).map((asset:any)=>asset.id);
    let careSchedules:any[]=[];
    if(assetIds.length){
      const {data,error}=await supabase.from('service_schedules')
        .select(`
          id,rental_asset_id,schedule_kind,assignee,scheduled_at,status,
          report_approval_status,asset_care_condition,asset_care_result,
          completed_at,field_report_updated_at
        `)
        .in('rental_asset_id',assetIds)
        .in('schedule_kind',['rental_asset_inspection','rental_asset_maintenance'])
        .neq('status','취소')
        .order('scheduled_at',{ascending:false})
        .limit(3000);
      if(error)throw error;
      careSchedules=data||[];
    }

    const rows=(assets||[]).map((asset:any)=>{
      const own=careSchedules.filter(schedule=>schedule.rental_asset_id===asset.id);
      const active=own.find(activeCare)||null;
      const lastApproved=own.find(schedule=>schedule.report_approval_status==='승인')||null;
      const state=preventiveStatus({
        status:asset.status,dueDate:asset.next_inspection_due_at,
        enabled:asset.inspection_reminder_enabled,hasActiveCare:Boolean(active),
        lastCareResult:lastApproved?.asset_care_result,today,
      });
      return {
        ...asset,
        preventive_status:state.label,
        inspection_days_remaining:state.days,
        preventive_rank:state.rank,
        active_care_schedule:active,
        last_approved_care:lastApproved,
      };
    }).sort((a:any,b:any)=>
      a.preventive_rank-b.preventive_rank||
      String(a.next_inspection_due_at||'9999-12-31').localeCompare(String(b.next_inspection_due_at||'9999-12-31'))
    );

    const consultationIds=rows.map((row:any)=>row.current_consultation_id).filter(Boolean);
    let consultations:any[]=[];
    if(consultationIds.length){
      const {data,error}=await supabase.from('consultations')
        .select('id,customer_name,name,phone,region,address,rental_stage')
        .in('id',consultationIds);
      if(error)throw error;
      consultations=data||[];
    }
    const linkedRows=rows.map((row:any)=>({
      ...row,
      customer:consultations.find(item=>item.id===row.current_consultation_id)||null,
    }));

    const summary={
      total:linkedRows.filter((row:any)=>row.preventive_status!=='관리제외').length,
      action:linkedRows.filter((row:any)=>row.preventive_status==='조치필요').length,
      active:linkedRows.filter((row:any)=>row.preventive_status==='점검진행').length,
      unset:linkedRows.filter((row:any)=>row.preventive_status==='일정미설정').length,
      overdue:linkedRows.filter((row:any)=>row.preventive_status==='기한초과').length,
      today:linkedRows.filter((row:any)=>row.preventive_status==='오늘점검').length,
      upcoming:linkedRows.filter((row:any)=>row.preventive_status==='30일이내').length,
      normal:linkedRows.filter((row:any)=>row.preventive_status==='정상').length,
      preparing:linkedRows.filter((row:any)=>row.preventive_status==='계약준비').length,
      excluded:linkedRows.filter((row:any)=>row.preventive_status==='관리제외').length,
    };
    return NextResponse.json({data:linkedRows,summary,today});
  }catch(error:unknown){
    if(unauthorized(error))return NextResponse.json({error:'관리자 로그인이 필요합니다.'},{status:401});
    console.error('preventive maintenance load error',error);
    return NextResponse.json({
      error:error instanceof Error?error.message:'예방점검 현황 조회 오류',
    },{status:500});
  }
}
