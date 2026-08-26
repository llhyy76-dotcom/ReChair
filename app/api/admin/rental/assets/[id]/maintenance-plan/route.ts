import {NextRequest,NextResponse} from 'next/server';
import {requireAdmin} from '@/lib/adminAuth';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {recordRentalAssetEvent} from '@/lib/rentalAsset';
import {addMonthsDate,normalizeInterval,validDate} from '@/lib/rentalMaintenance';

export const dynamic='force-dynamic';

function unauthorized(error:unknown){
  return error instanceof Error&&(
    error.message==='ADMIN_UNAUTHORIZED'||error.message==='UNAUTHORIZED'
  );
}

export async function PATCH(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    await requireAdmin();
    const {id}=await params;
    const body=await req.json();
    const supabase=getSupabaseServer();
    const {data:asset,error:loadError}=await supabase
      .from('rental_assets').select('*').eq('id',id).maybeSingle();
    if(loadError)throw loadError;
    if(!asset)return NextResponse.json({error:'렌탈 자산을 찾을 수 없습니다.'},{status:404});

    const interval=normalizeInterval(body.inspection_interval_months,Number(asset.inspection_interval_months||6));
    const enabled=body.inspection_reminder_enabled!==false;
    const baseDate=String(
      asset.last_inspected_at||asset.last_maintained_at||asset.returned_at||
      asset.acquired_at||asset.created_at||new Date().toISOString()
    ).slice(0,10);
    const requestedDate=validDate(body.next_inspection_due_at);
    const nextDate=enabled
      ?requestedDate||addMonthsDate(baseDate,interval)
      :null;
    const now=new Date().toISOString();
    const {data,error}=await supabase.from('rental_assets').update({
      inspection_interval_months:interval,
      inspection_reminder_enabled:enabled,
      next_inspection_due_at:nextDate,
      updated_at:now,
    }).eq('id',id).select('*').single();
    if(error)throw error;

    const changed=
      Number(asset.inspection_interval_months||6)!==interval||
      Boolean(asset.inspection_reminder_enabled)!==enabled||
      String(asset.next_inspection_due_at||'')!==String(nextDate||'');
    if(changed){
      await recordRentalAssetEvent({
        supabase,assetId:id,eventType:'preventive_plan_updated',
        fromStatus:asset.status,toStatus:asset.status,actorType:'admin',
        detail:{
          previous_interval_months:asset.inspection_interval_months,
          inspection_interval_months:interval,
          previous_due_at:asset.next_inspection_due_at,
          next_inspection_due_at:nextDate,
          inspection_reminder_enabled:enabled,
        },
      });
    }
    return NextResponse.json({data});
  }catch(error:unknown){
    if(unauthorized(error))return NextResponse.json({error:'관리자 로그인이 필요합니다.'},{status:401});
    console.error('preventive plan update error',error);
    return NextResponse.json({
      error:error instanceof Error?error.message:'예방점검 계획 저장 오류',
    },{status:500});
  }
}
