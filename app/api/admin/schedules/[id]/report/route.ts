import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {requireAdmin} from '@/lib/adminAuth';
import {normalizeScheduleKind} from '@/lib/scheduleKind';

export const dynamic='force-dynamic';

export async function GET(
  _req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    await requireAdmin();

    const {id}=await params;
    const supabase=getSupabaseServer();

    const {data:schedule,error:scheduleError}=await supabase
      .from('service_schedules')
      .select(`
        id,
        consultation_id,
        rental_asset_id,
        schedule_kind,
        customer_name,
        phone,
        address,
        region,
        service_type,
        assignee,
        scheduled_at,
        duration_minutes,
        status,
        memo,
        symptom_text,
        action_text,
        replaced_parts,
        customer_confirmation,
        customer_signature_url,
        departed_at,
        arrival_at,
        work_started_at,
        completed_at,
        field_report_updated_at,
        report_approval_status,
        report_rejection_reason,
        report_reviewed_at,
        report_reviewed_by,
        rental_return_condition,
        rental_return_disposition,
        asset_care_checklist,
        asset_care_condition,
        asset_care_result,
        asset_care_recommendation
      `)
      .eq('id',id)
      .single();

    if(scheduleError){
      console.error(
        'admin report schedule query error',
        scheduleError
      );

      return NextResponse.json(
        {
          error:`작업보고 조회 오류: ${scheduleError.message}`,
        },
        {
          status:500,
        }
      );
    }

    if(!schedule){
      return NextResponse.json(
        {
          error:'작업보고를 찾을 수 없습니다.',
        },
        {
          status:404,
        }
      );
    }

    const {data:photos,error:photoError}=await supabase
      .from('service_schedule_photos')
      .select(`
        id,
        schedule_id,
        photo_type,
        photo_url,
        created_at
      `)
      .eq('schedule_id',id)
      .order('created_at',{
        ascending:true,
      });

    if(photoError){
      console.error(
        'admin report photo query error',
        photoError
      );

      return NextResponse.json(
        {
          error:`현장사진 조회 오류: ${photoError.message}`,
        },
        {
          status:500,
        }
      );
    }

    return NextResponse.json({
      success:true,
      data:Object.assign(
        {},
        schedule,
        {
          schedule_kind:normalizeScheduleKind(schedule),
          service_schedule_photos:photos||[],
        }
      ),
    });
  }catch(error:any){
    if(
      error?.message==='ADMIN_UNAUTHORIZED'||
      error?.message==='UNAUTHORIZED'
    ){
      return NextResponse.json(
        {
          error:'관리자 로그인이 필요합니다.',
        },
        {
          status:401,
        }
      );
    }

    console.error(
      'admin field report load error',
      error
    );

    return NextResponse.json(
      {
        error:
          error?.message||
          '관리자 작업보고 조회 오류',
      },
      {
        status:500,
      }
    );
  }
}
