import {NextRequest,NextResponse} from 'next/server';
import {requireTechnicianSession} from '@/lib/technicianAuth';
import {getSupabaseServer} from '@/lib/supabaseServer';
import {normalizeScheduleKind} from '@/lib/scheduleKind';

export const dynamic='force-dynamic';

const PHOTO_BUCKET='service-report-photos';

const ALLOWED_PHOTO_TYPES=[
  'front',
  'side',
  'label',
  'after',
  'part',
  'receipt',
  'other',
];

const RETURN_CONDITIONS=['정상','경미손상','수리필요','심각손상','부품누락'];
const RETURN_DISPOSITIONS=['재렌탈가능','점검필요','정비필요','폐기검토'];
const CARE_CONDITIONS=['정상','경미오염','사용흔적','수리필요','심각손상'];
const CARE_RESULTS=['렌탈가능','추가점검','정비필요','폐기검토'];
const CARE_CHECKS=['power','remote','massage','airbag','noise','upholstery','safety','cleaning'];
const CARE_CHECK_VALUES=['정상','이상','해당없음'];

function unauthorizedResponse(){
  return NextResponse.json(
    {
      error:'기사 로그인이 필요합니다.',
    },
    {
      status:401,
    }
  );
}

/**
 * 작업보고와 등록 사진 조회
 */
export async function GET(
  _req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    const session=await requireTechnicianSession();
    const {id}=await params;
    const supabase=getSupabaseServer();

    const {data:schedule,error:scheduleError}=await supabase
      .from('service_schedules')
      .select('*')
      .eq('id',id)
      .eq('assignee',session.technician.name)
      .single();

    if(scheduleError||!schedule){
      return NextResponse.json(
        {
          error:'본인에게 배정된 일정을 찾을 수 없습니다.',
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
        technician_id,
        photo_type,
        photo_url,
        created_at
      `)
      .eq('schedule_id',id)
      .order('created_at',{
        ascending:true,
      });

    if(photoError){
      throw photoError;
    }

    return NextResponse.json({
      success:true,
      data:{
        ...schedule,
        schedule_kind:normalizeScheduleKind(schedule),
        service_schedule_photos:photos||[],
      },
    });
  }catch(error:any){
    if(error?.message==='TECHNICIAN_UNAUTHORIZED'){
      return unauthorizedResponse();
    }

    console.error('field report load error',error);

    return NextResponse.json(
      {
        error:error?.message||'작업보고 조회 오류',
      },
      {
        status:500,
      }
    );
  }
}

/**
 * 증상·조치내용·교체부품·고객 확인사항 저장
 */
export async function PATCH(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    const session=await requireTechnicianSession();
    const {id}=await params;
    const body=await req.json();
    const supabase=getSupabaseServer();

    const now=new Date().toISOString();

    const {data:currentSchedule,error:currentScheduleError}=await supabase
      .from('service_schedules')
      .select(`
        id,
        assignee,
        completed_at,
        schedule_kind,
        service_type,
        report_approval_status
      `)
      .eq('id',id)
      .eq('assignee',session.technician.name)
      .single();

    if(currentScheduleError||!currentSchedule){
      return NextResponse.json(
        {
          error:'본인에게 배정된 일정을 찾을 수 없습니다.',
        },
        {
          status:404,
        }
      );
    }

    const scheduleKind=normalizeScheduleKind(currentSchedule);
    const isRentalInstallation=scheduleKind==='rental_installation';
    const isRentalRetrieval=scheduleKind==='rental_retrieval';
    const isAssetCare=['rental_asset_inspection','rental_asset_maintenance'].includes(scheduleKind);
    if(currentSchedule.report_approval_status==='승인'){
      return NextResponse.json({error:'승인 완료된 보고서는 수정할 수 없습니다.'},{status:409});
    }
    const symptomText=String(body.symptom_text||'').trim();
    const actionText=String(body.action_text||'').trim();
    const partsText=String(body.replaced_parts||'').trim();
    const confirmationText=String(body.customer_confirmation||'').trim();
    const returnCondition=String(body.rental_return_condition||'').trim();
    const returnDisposition=String(body.rental_return_disposition||'').trim();
    const careChecklist=body.asset_care_checklist&&typeof body.asset_care_checklist==='object'
      ?body.asset_care_checklist as Record<string,string>
      :{};
    const careCondition=String(body.asset_care_condition||'').trim();
    const careResult=String(body.asset_care_result||'').trim();
    const careRecommendation=String(body.asset_care_recommendation||'').trim();
    if(isRentalInstallation&&(!symptomText||!actionText||!confirmationText)){
      return NextResponse.json({
        error:'설치환경, 설치·작동시험 내용, 고객 안내 확인을 모두 입력해 주세요.',
      },{status:400});
    }
    if(isRentalRetrieval&&!RETURN_CONDITIONS.includes(returnCondition)){
      return NextResponse.json({error:'회수 제품의 반납상태를 선택해 주세요.'},{status:400});
    }
    if(isRentalRetrieval&&!RETURN_DISPOSITIONS.includes(returnDisposition)){
      return NextResponse.json({error:'회수 후 처리방향을 선택해 주세요.'},{status:400});
    }
    if(isAssetCare){
      if(CARE_CHECKS.some(key=>!CARE_CHECK_VALUES.includes(String(careChecklist[key]||'')))){
        return NextResponse.json({error:'모든 자산 점검 항목을 기록해 주세요.'},{status:400});
      }
      if(!CARE_CONDITIONS.includes(careCondition)){
        return NextResponse.json({error:'자산의 종합 상태를 선택해 주세요.'},{status:400});
      }
      if(!CARE_RESULTS.includes(careResult)){
        return NextResponse.json({error:'자산의 최종 판정을 선택해 주세요.'},{status:400});
      }
      if(!symptomText||!actionText||!careRecommendation){
        return NextResponse.json({error:'확인 내용, 조치 내용, 후속 권고를 모두 입력해 주세요.'},{status:400});
      }
      const {data:requiredPhotos,error:requiredPhotoError}=await supabase
        .from('service_schedule_photos').select('photo_type').eq('schedule_id',id)
        .in('photo_type',['front','side','label']);
      if(requiredPhotoError)throw requiredPhotoError;
      const registered=new Set((requiredPhotos||[]).map(photo=>String(photo.photo_type)));
      if(['front','side','label'].some(type=>!registered.has(type))){
        return NextResponse.json({error:'정면·측면·제품 라벨 사진을 모두 등록해 주세요.'},{status:400});
      }
    }

    const payload={
      status:'완료',

      schedule_kind:scheduleKind,

      completed_at:
        currentSchedule.completed_at||now,

      symptom_text:
        symptomText||null,

      action_text:
        actionText||null,

      replaced_parts:
        partsText||null,

      customer_confirmation:
        confirmationText||null,

      completed_by_technician_id:
        session.technician_id,

      field_report_updated_at:now,

      report_approval_status:'검토대기',

      report_rejection_reason:null,

      report_reviewed_at:null,

      report_reviewed_by:null,

      updated_at:now,

      ...(isRentalRetrieval?{
        rental_return_condition:returnCondition,
        rental_return_disposition:returnDisposition,
      }:{}),
      ...(isAssetCare?{
        asset_care_checklist:careChecklist,
        asset_care_condition:careCondition,
        asset_care_result:careResult,
        asset_care_recommendation:careRecommendation,
      }:{}),
    };
    const {data,error}=await supabase
      .from('service_schedules')
      .update(payload)
      .eq('id',id)
      .eq('assignee',session.technician.name)
      .select('*')
      .single();

    if(error){
      throw error;
    }

    return NextResponse.json({
      success:true,
      data,
    });
  }catch(error:any){
    if(error?.message==='TECHNICIAN_UNAUTHORIZED'){
      return unauthorizedResponse();
    }

    console.error('field report save error',error);

    return NextResponse.json(
      {
        error:error?.message||'작업보고 저장 오류',
      },
      {
        status:500,
      }
    );
  }
}

/**
 * 사진 업로드
 */
export async function POST(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  let uploadedObjectPath:string|null=null;

  try{
    const session=await requireTechnicianSession();
    const {id}=await params;
    const supabase=getSupabaseServer();

    const form=await req.formData();

    const photoType=String(
      form.get('photo_type')||'other'
    );

    const file=form.get('file');

    if(!(file instanceof File)){
      return NextResponse.json(
        {
          error:'사진 파일이 필요합니다.',
        },
        {
          status:400,
        }
      );
    }

    if(!ALLOWED_PHOTO_TYPES.includes(photoType)){
      return NextResponse.json(
        {
          error:'허용되지 않은 사진 구분입니다.',
        },
        {
          status:400,
        }
      );
    }

    /*
     * Vercel 요청 본문 제한을 고려해
     * 클라이언트에서 압축된 3.5MB 이하 파일만 받습니다.
     */
    if(file.size>3.5*1024*1024){
      return NextResponse.json(
        {
          error:
            '사진 용량이 너무 큽니다. 3.5MB 이하로 축소한 뒤 다시 등록하세요.',
        },
        {
          status:400,
        }
      );
    }

    if(!file.type.startsWith('image/')){
      return NextResponse.json(
        {
          error:'이미지 파일만 등록할 수 있습니다.',
        },
        {
          status:400,
        }
      );
    }

    // 로그인한 기사에게 실제 배정된 일정인지 확인
    const {data:schedule,error:scheduleError}=await supabase
      .from('service_schedules')
      .select('id,assignee,report_approval_status')
      .eq('id',id)
      .eq('assignee',session.technician.name)
      .single();

    if(scheduleError||!schedule){
      return NextResponse.json(
        {
          error:'본인 일정에만 사진을 등록할 수 있습니다.',
        },
        {
          status:403,
        }
      );
    }
    if(schedule.report_approval_status==='승인'){
      return NextResponse.json({error:'승인 완료된 보고서에는 사진을 추가할 수 없습니다.'},{status:409});
    }

    const originalExtension=
      file.name.split('.').pop()||
      file.type.split('/').pop()||
      'jpg';

    const extension=
      originalExtension.replace(
        /[^a-zA-Z0-9]/g,
        ''
      )||'jpg';

    const objectPath=[
      session.technician_id,
      id,
      `${photoType}-${Date.now()}.${extension}`,
    ].join('/');

    uploadedObjectPath=objectPath;

    const arrayBuffer=await file.arrayBuffer();
    const bytes=new Uint8Array(arrayBuffer);

    const {error:uploadError}=await supabase.storage
      .from(PHOTO_BUCKET)
      .upload(
        objectPath,
        bytes,
        {
          contentType:file.type||'image/jpeg',
          cacheControl:'3600',
          upsert:false,
        }
      );

    if(uploadError){
      console.error(
        'service report storage upload error',
        uploadError
      );

      throw new Error(
        `사진 Storage 업로드 실패: ${uploadError.message}`
      );
    }

    const {data:publicUrlData}=supabase.storage
      .from(PHOTO_BUCKET)
      .getPublicUrl(objectPath);

    const photoUrl=publicUrlData.publicUrl;

    if(!photoUrl){
      throw new Error(
        '업로드된 사진의 URL을 생성하지 못했습니다.'
      );
    }

    const {data:photo,error:photoInsertError}=await supabase
      .from('service_schedule_photos')
      .insert({
        schedule_id:id,
        technician_id:session.technician_id,
        photo_type:photoType,
        photo_url:photoUrl,
      })
      .select(`
        id,
        schedule_id,
        technician_id,
        photo_type,
        photo_url,
        created_at
      `)
      .single();

    if(photoInsertError){
      console.error(
        'service report photo insert error',
        photoInsertError
      );

      // DB 저장 실패 시 Storage 파일도 제거
      await supabase.storage
        .from(PHOTO_BUCKET)
        .remove([objectPath]);

      uploadedObjectPath=null;

      throw new Error(
        `사진정보 DB 저장 실패: ${photoInsertError.message}`
      );
    }

    return NextResponse.json({
      success:true,
      data:photo,
    });
  }catch(error:any){
    if(error?.message==='TECHNICIAN_UNAUTHORIZED'){
      return unauthorizedResponse();
    }

    console.error('field report photo upload error',error);

    return NextResponse.json(
      {
        error:error?.message||'사진 업로드 오류',
      },
      {
        status:500,
      }
    );
  }
}

/**
 * 등록 사진 삭제
 */
export async function DELETE(
  req:NextRequest,
  {params}:{params:Promise<{id:string}>}
){
  try{
    const session=await requireTechnicianSession();
    const {id}=await params;
    const supabase=getSupabaseServer();

    const photoId=new URL(req.url)
      .searchParams
      .get('photo_id');

    if(!photoId){
      return NextResponse.json(
        {
          error:'삭제할 사진 정보가 필요합니다.',
        },
        {
          status:400,
        }
      );
    }

    const {data:schedule,error:scheduleError}=await supabase
      .from('service_schedules')
      .select('id,assignee,report_approval_status')
      .eq('id',id)
      .eq('assignee',session.technician.name)
      .single();

    if(scheduleError||!schedule){
      return NextResponse.json(
        {
          error:'본인 일정의 사진만 삭제할 수 있습니다.',
        },
        {
          status:403,
        }
      );
    }
    if(schedule.report_approval_status==='승인'){
      return NextResponse.json({error:'승인 완료된 보고서의 사진은 삭제할 수 없습니다.'},{status:409});
    }

    const {data:photo,error:photoLoadError}=await supabase
      .from('service_schedule_photos')
      .select(`
        id,
        schedule_id,
        photo_url
      `)
      .eq('id',photoId)
      .eq('schedule_id',id)
      .single();

    if(photoLoadError||!photo){
      return NextResponse.json(
        {
          error:'삭제할 사진을 찾을 수 없습니다.',
        },
        {
          status:404,
        }
      );
    }

    /*
     * 공개 URL에서 Storage 내부 경로 추출
     *
     * 예:
     * .../storage/v1/object/public/service-report-photos/a/b/c.jpg
     */
    const pathMarker=
      `/storage/v1/object/public/${PHOTO_BUCKET}/`;

    const markerIndex=photo.photo_url.indexOf(pathMarker);

    if(markerIndex>=0){
      const storagePath=decodeURIComponent(
        photo.photo_url.slice(
          markerIndex+pathMarker.length
        )
      );

      const {error:storageDeleteError}=await supabase.storage
        .from(PHOTO_BUCKET)
        .remove([storagePath]);

      if(storageDeleteError){
        console.error(
          'photo storage delete error',
          storageDeleteError
        );
      }
    }

    const {error:deleteError}=await supabase
      .from('service_schedule_photos')
      .delete()
      .eq('id',photoId)
      .eq('schedule_id',id);

    if(deleteError){
      throw deleteError;
    }

    return NextResponse.json({
      success:true,
    });
  }catch(error:any){
    if(error?.message==='TECHNICIAN_UNAUTHORIZED'){
      return unauthorizedResponse();
    }

    console.error('field report photo delete error',error);

    return NextResponse.json(
      {
        error:error?.message||'사진 삭제 오류',
      },
      {
        status:500,
      }
    );
  }
}
