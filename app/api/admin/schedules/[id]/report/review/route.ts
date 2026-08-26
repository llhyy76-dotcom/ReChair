import {NextRequest,NextResponse} from 'next/server';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {requireAdmin} from '@/lib/adminAuth';
import {normalizeScheduleKind} from '@/lib/scheduleKind';
import {
  recordRentalAssetEvent,
  returnDispositionStatus,
  statusLocation,
  syncRentalProductFromAssets,
} from '@/lib/rentalAsset';
import {addMonthsDate} from '@/lib/rentalMaintenance';

export const dynamic='force-dynamic';

const ALLOWED_STATUSES=[
  '검토대기',
  '승인',
  '반려',
] as const;

export async function PATCH(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    await requireAdmin();

    const {id}=await params;
    const body=await req.json();

    const approvalStatus=String(
      body.approval_status||''
    ).trim();

    const rejectionReason=String(
      body.rejection_reason||''
    ).trim();

    if(!ALLOWED_STATUSES.includes(
      approvalStatus as typeof ALLOWED_STATUSES[number]
    )){
      return NextResponse.json(
        {
          error:'올바른 검토 상태가 아닙니다.',
        },
        {
          status:400,
        }
      );
    }

    if(
      approvalStatus==='반려'&&
      !rejectionReason
    ){
      return NextResponse.json(
        {
          error:'반려 사유를 입력하세요.',
        },
        {
          status:400,
        }
      );
    }

    const supabase=getSupabaseServer();

    const {
      data:schedule,
      error:loadError,
    }=await supabase
      .from('service_schedules')
      .select(`
        id,
        consultation_id,
        rental_asset_id,
        schedule_kind,
        service_type,
        customer_name,
        status,
        symptom_text,
        action_text,
        customer_confirmation,
        customer_signature_url,
        completed_at,
        field_report_updated_at,
        rental_return_condition,
        rental_return_disposition,
        asset_care_checklist,
        asset_care_condition,
        asset_care_result,
        asset_care_recommendation
      `)
      .eq('id',id)
      .single();

    if(loadError||!schedule){
      console.error(
        'admin report review load error',
        loadError
      );

      return NextResponse.json(
        {
          error:'검토할 작업보고를 찾을 수 없습니다.',
        },
        {
          status:404,
        }
      );
    }

    const hasSubmittedReport=Boolean(
      schedule.field_report_updated_at||
      schedule.completed_at||
      schedule.symptom_text||
      schedule.action_text||
      schedule.customer_signature_url
    );

    const scheduleKind=normalizeScheduleKind(schedule);
    const isAssetCare=['rental_asset_inspection','rental_asset_maintenance'].includes(scheduleKind);

    if(!hasSubmittedReport){
      return NextResponse.json(
        {
          error:'제출된 작업보고가 없어 검토할 수 없습니다.',
        },
        {
          status:400,
        }
      );
    }

    if(
      scheduleKind==='rental_retrieval'&&
      approvalStatus==='승인'&&
      (!schedule.rental_return_condition||!schedule.rental_return_disposition)
    ){
      return NextResponse.json({
        error:'회수 제품의 반납상태와 후속 처리방향이 기록되지 않아 승인할 수 없습니다.',
      },{status:400});
    }

    if(
      scheduleKind==='rental_installation'&&
      approvalStatus==='승인'&&
      (!schedule.symptom_text||!schedule.action_text||
        !schedule.customer_confirmation||!schedule.customer_signature_url)
    ){
      return NextResponse.json({
        error:'설치환경, 설치·작동시험, 고객 안내, 고객 서명이 모두 기록되어야 승인할 수 있습니다.',
      },{status:400});
    }
    if(
      isAssetCare&&approvalStatus==='승인'&&
      (!schedule.asset_care_condition||!schedule.asset_care_result||
        !schedule.asset_care_recommendation||!schedule.symptom_text||!schedule.action_text)
    ){
      return NextResponse.json({
        error:'점검표, 확인 내용, 조치 내용, 최종 판정, 후속 권고가 모두 기록되어야 승인할 수 있습니다.',
      },{status:400});
    }

    const now=new Date().toISOString();

    const payload={
      status:'완료',

      schedule_kind:scheduleKind,

      completed_at:
        schedule.completed_at||now,

      report_approval_status:approvalStatus,

      report_rejection_reason:
        approvalStatus==='반려'
          ? rejectionReason
          : null,

      report_reviewed_at:
        approvalStatus==='검토대기'
          ? null
          : now,

      report_reviewed_by:
        approvalStatus==='검토대기'
          ? null
          : '관리자',
    };

    const {
      data,
      error,
    }=await supabase
      .from('service_schedules')
      .update(payload)
      .eq('id',id)
      .select(`
        id,
        status,
        completed_at,
        report_approval_status,
        report_rejection_reason,
        report_reviewed_at,
        report_reviewed_by
      `)
      .single();

    if(error){
      console.error(
        'admin report review update error',
        error
      );

      return NextResponse.json(
        {
          error:`작업보고 검토 저장 오류: ${error.message}`,
        },
        {
          status:500,
        }
      );
    }

    let consultationUpdated=false;
    let productUpdated=false;
    if(
      scheduleKind==='rental_installation'&&
      schedule.consultation_id
    ){
      const consultationPayload:Record<string,unknown>={
        updated_at:now,
        rental_stage_updated_at:now,
      };

      if(approvalStatus==='승인'){
        consultationPayload.rental_stage='운영중';
        consultationPayload.status='운영중';
        consultationPayload.rental_installation_completed_at=
          schedule.completed_at||now;
        consultationPayload.rental_operating_started_at=now;
        consultationPayload.next_action_at=null;
      }else{
        consultationPayload.rental_stage='설치예약';
        consultationPayload.status='예약완료';
      }

      const {data:consultation,error:consultationError}=await supabase
        .from('consultations')
        .update(consultationPayload)
        .eq('id',schedule.consultation_id)
        .select('id,product_id,address,rental_asset_id')
        .single();

      if(consultationError){
        console.error('rental consultation stage sync error',consultationError);
        return NextResponse.json({
          error:`작업보고는 저장되었지만 렌탈 단계 연동에 실패했습니다: ${consultationError.message}`,
        },{status:500});
      }
      consultationUpdated=true;

      const rentalAssetId=schedule.rental_asset_id||consultation.rental_asset_id;
      if(rentalAssetId){
        const {data:asset,error:assetLoadError}=await supabase
          .from('rental_assets').select('*').eq('id',rentalAssetId).maybeSingle();
        if(assetLoadError)throw assetLoadError;
        if(asset){
          const nextStatus=approvalStatus==='승인'?'렌탈중':'설치예약';
          const {error:assetError}=await supabase.from('rental_assets').update({
            status:nextStatus,
            location_type:approvalStatus==='승인'?'고객설치':'창고',
            location_text:approvalStatus==='승인'?(consultation.address||asset.location_text):asset.location_text,
            installed_at:approvalStatus==='승인'?(schedule.completed_at||now):asset.installed_at,
            next_inspection_due_at:approvalStatus==='승인'
              ?addMonthsDate(
                String(schedule.completed_at||now).slice(0,10),
                Number(asset.inspection_interval_months||6)
              )
              :asset.next_inspection_due_at,
            current_consultation_id:schedule.consultation_id,
            updated_at:now,
          }).eq('id',asset.id);
          if(assetError)throw assetError;
          if(String(asset.status)!==nextStatus){
            await recordRentalAssetEvent({
              supabase,assetId:asset.id,consultationId:schedule.consultation_id,
              scheduleId:schedule.id,eventType:approvalStatus==='승인'?'installation_approved':'installation_review_reset',
              fromStatus:asset.status,toStatus:nextStatus,actorType:'admin',
              detail:{approval_status:approvalStatus,rejection_reason:rejectionReason||null},
            });
          }
          productUpdated=await syncRentalProductFromAssets(supabase,asset.product_id);
        }
      }else if(approvalStatus==='승인'&&consultation.product_id){
        const {data:product,error:productLoadError}=await supabase
          .from('products').select('id,stock_qty')
          .eq('id',consultation.product_id).maybeSingle();
        if(productLoadError)throw productLoadError;
        if(product&&Number(product.stock_qty||1)<=1){
          const {error:productError}=await supabase.from('products').update({
            status:'렌탈중',is_visible:false,updated_at:now,
          }).eq('id',product.id);
          if(productError)throw productError;
          productUpdated=true;
        }
      }
    }

    if(
      scheduleKind==='rental_retrieval'&&
      schedule.consultation_id
    ){
      const consultationPayload:Record<string,unknown>={
        rental_stage:'계약종료',
        status:'계약종료',
        rental_stage_updated_at:now,
        next_action_at:null,
        updated_at:now,
      };
      if(approvalStatus==='승인'){
        consultationPayload.rental_retrieval_completed_at=schedule.completed_at||now;
        consultationPayload.rental_return_condition=schedule.rental_return_condition;
        consultationPayload.rental_return_disposition=schedule.rental_return_disposition;
      }

      const {data:consultation,error:consultationError}=await supabase
        .from('consultations')
        .update(consultationPayload)
        .eq('id',schedule.consultation_id)
        .select('id,product_id,rental_asset_id')
        .single();
      if(consultationError){
        return NextResponse.json({
          error:`작업보고는 저장되었지만 회수 계약 연동에 실패했습니다: ${consultationError.message}`,
        },{status:500});
      }
      consultationUpdated=true;

      const rentalAssetId=schedule.rental_asset_id||consultation.rental_asset_id;
      if(rentalAssetId){
        const {data:asset,error:assetLoadError}=await supabase
          .from('rental_assets').select('*').eq('id',rentalAssetId).maybeSingle();
        if(assetLoadError)throw assetLoadError;
        if(asset){
          const nextStatus=approvalStatus==='승인'
            ?returnDispositionStatus(schedule.rental_return_disposition)
            :'회수예정';
          const {error:assetError}=await supabase.from('rental_assets').update({
            status:nextStatus,
            location_type:statusLocation(nextStatus),
            location_text:approvalStatus==='승인'?null:asset.location_text,
            returned_at:approvalStatus==='승인'?(schedule.completed_at||now):asset.returned_at,
            current_consultation_id:approvalStatus==='승인'?null:schedule.consultation_id,
            updated_at:now,
          }).eq('id',asset.id);
          if(assetError)throw assetError;
          if(String(asset.status)!==nextStatus){
            await recordRentalAssetEvent({
              supabase,assetId:asset.id,consultationId:schedule.consultation_id,
              scheduleId:schedule.id,eventType:approvalStatus==='승인'?'retrieval_approved':'retrieval_review_reset',
              fromStatus:asset.status,toStatus:nextStatus,actorType:'admin',
              detail:{approval_status:approvalStatus,return_condition:schedule.rental_return_condition,
                return_disposition:schedule.rental_return_disposition,rejection_reason:rejectionReason||null},
            });
          }
          productUpdated=await syncRentalProductFromAssets(supabase,asset.product_id);
        }
      }else if(consultation.product_id){
        const {data:product,error:productLoadError}=await supabase
          .from('products')
          .select('id,stock_qty')
          .eq('id',consultation.product_id)
          .maybeSingle();
        if(productLoadError)throw productLoadError;
        if(product&&Number(product.stock_qty||1)<=1){
          const statusMap:Record<string,string>={
            재렌탈가능:'렌탈가능',
            점검필요:'점검중',
            정비필요:'정비중',
            폐기검토:'폐기검토',
          };
          const nextProductStatus=approvalStatus==='승인'
            ?statusMap[String(schedule.rental_return_disposition)]||'점검중'
            :'회수예정';
          const {error:productError}=await supabase.from('products').update({
            status:nextProductStatus,
            is_visible:approvalStatus==='승인'&&nextProductStatus==='렌탈가능',
            updated_at:now,
          }).eq('id',product.id);
          if(productError)throw productError;
          productUpdated=true;
        }
      }
    }

    if(isAssetCare&&schedule.rental_asset_id){
      const {data:asset,error:assetLoadError}=await supabase
        .from('rental_assets').select('*').eq('id',schedule.rental_asset_id).maybeSingle();
      if(assetLoadError)throw assetLoadError;
      if(!asset){
        return NextResponse.json({error:'연결된 렌탈 자산을 찾을 수 없습니다.'},{status:404});
      }
      const approvedStatusMap:Record<string,string>={
        렌탈가능:'렌탈가능',추가점검:'점검중',정비필요:'정비중',폐기검토:'폐기검토',
      };
      const workingStatus=scheduleKind==='rental_asset_maintenance'?'정비중':'점검중';
      const customerOperating=Boolean(asset.current_consultation_id)&&
        ['렌탈중','회수예정'].includes(String(asset.status));
      const nextStatus=customerOperating
        ?String(asset.status)
        :approvalStatus==='승인'
          ?approvedStatusMap[String(schedule.asset_care_result)]||workingStatus
          :workingStatus;
      const assetPayload:Record<string,unknown>={
        status:nextStatus,
        location_type:customerOperating?asset.location_type:statusLocation(nextStatus as any),
        updated_at:now,
      };
      if(approvalStatus==='승인'){
        if(scheduleKind==='rental_asset_maintenance')assetPayload.last_maintained_at=schedule.completed_at||now;
        else assetPayload.last_inspected_at=schedule.completed_at||now;
        assetPayload.next_inspection_due_at=
          customerOperating&&['추가점검','정비필요','폐기검토'].includes(String(schedule.asset_care_result))
            ?String(schedule.completed_at||now).slice(0,10)
            :String(schedule.asset_care_result)==='폐기검토'
              ?null
              :addMonthsDate(
            String(schedule.completed_at||now).slice(0,10),
            Number(asset.inspection_interval_months||6)
          );
        const conditionGradeMap:Record<string,string>={정상:'A급',경미오염:'B급',사용흔적:'B급',수리필요:'정비필요',심각손상:'C급'};
        assetPayload.condition_grade=conditionGradeMap[String(schedule.asset_care_condition)]||asset.condition_grade;
      }
      const {error:assetUpdateError}=await supabase.from('rental_assets').update(assetPayload).eq('id',asset.id);
      if(assetUpdateError)throw assetUpdateError;
      await recordRentalAssetEvent({
        supabase,assetId:asset.id,consultationId:asset.current_consultation_id,
        scheduleId:schedule.id,
        eventType:approvalStatus==='승인'
          ?(scheduleKind==='rental_asset_maintenance'?'maintenance_approved':'inspection_approved')
          :(approvalStatus==='반려'?'asset_care_rejected':'asset_care_review_reset'),
        fromStatus:asset.status,toStatus:nextStatus,actorType:'admin',
        detail:{approval_status:approvalStatus,condition:schedule.asset_care_condition,
          result:schedule.asset_care_result,rejection_reason:rejectionReason||null,
          customer_site:customerOperating},
      });
      productUpdated=await syncRentalProductFromAssets(supabase,asset.product_id);
    }

    return NextResponse.json({
      success:true,
      data,
      consultation_updated:consultationUpdated,
      product_updated:productUpdated,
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
      'admin report review error',
      error
    );

    return NextResponse.json(
      {
        error:
          error?.message||
          '작업보고 검토 처리 오류',
      },
      {
        status:500,
      }
    );
  }
}
