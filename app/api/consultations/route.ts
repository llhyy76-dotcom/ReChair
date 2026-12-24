import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { inferConsultationRegion } from '@/lib/consultationAddress';
import { getSupabaseServer } from '@/lib/supabaseServer';
import {
  LEGACY_TRANSPORT_BOOKING_SOURCE, TRANSPORT_BOOKING_SOURCE, bookingAddress, normalizeBookingPhone,
  readBookingInput, readLegacyBookingInput, transportBookingMessage, transportServiceType,
  validateTransportBooking, type TransportBookingInput,
} from '@/lib/transportBooking';

const PRIVACY_POLICY_VERSION = '2026-08-10-v1';
const TRANSPORT_POLICY_VERSION = 'transport-booking-v2';
const LEGACY_TRANSPORT_POLICY_VERSION = 'transport-booking-v1';
const REQUEST_TOKEN_PATTERN = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const RENTAL_SERVICES = new Set([
  '개인용 안마의자 렌탈',
  '영업용(코인형) 안마의자 렌탈',
]);
const PHOTO_EXCLUDED_SERVICES = new Set([
  '중고구매',
  ...RENTAL_SERVICES,
]);

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

async function uploadPhoto(
  supabase: ReturnType<typeof getSupabaseServer>,
  file: File | null,
  prefix: string
) {
  if (!file || file.size === 0) return null;
  if (file.size > 10 * 1024 * 1024) throw new Error('사진은 한 장당 10MB 이하만 등록할 수 있습니다.');

  const extension = IMAGE_TYPES[file.type];
  if (!extension) throw new Error('사진은 JPG, PNG, WEBP 형식만 등록할 수 있습니다.');

  const path = `consultations/${Date.now()}-${prefix}-${crypto.randomUUID()}.${extension}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  const { error } = await supabase.storage
    .from('consultation-photos')
    .upload(path, buffer, {
      contentType: file.type,
      upsert: false,
    });

  if (error) throw error;
  return path;
}

// Customer records must never be exposed through the public consultation API.
export async function GET() {
  return NextResponse.json(
    { error: '허용되지 않은 요청입니다.' },
    { status: 405, headers: { Allow: 'POST' } }
  );
}

function transportRequestId(token: string, booking: TransportBookingInput) {
  // Repeated delivery of the same request uses the same database primary key.
  const value = createHash('sha256').update(JSON.stringify([token, booking])).digest('hex');
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-8${value.slice(13, 16)}-a${value.slice(17, 20)}-${value.slice(20, 32)}`;
}

export async function POST(request: NextRequest) {
  let isTransport = false;
  try {
    const form = await request.formData();
    const source = form.get('source');
    const isLegacyTransport = source === LEGACY_TRANSPORT_BOOKING_SOURCE;
    isTransport = source === TRANSPORT_BOOKING_SOURCE || isLegacyTransport;
    const booking = isTransport
      ? (isLegacyTransport ? readLegacyBookingInput(form) : readBookingInput(form))
      : null;
    let transportId: string | undefined;
    if (booking) {
      const issue = validateTransportBooking(booking);
      if (issue) return NextResponse.json({ error: issue }, { status: 400 });

      const token = String(form.get('request_token') || '').toLowerCase();
      if (!REQUEST_TOKEN_PATTERN.test(token)) {
        return NextResponse.json({ error: '예약 요청을 다시 열어 신청해 주세요.' }, { status: 400 });
      }
      booking.phone = normalizeBookingPhone(booking.phone);
      transportId = transportRequestId(token, booking);
    }

    const customerName = booking?.customer_name ?? String(form.get('customer_name') || '').trim();
    const phone = booking?.phone ?? String(form.get('phone') || '').trim();
    const address = booking ? bookingAddress(booking, 'pickup') : String(form.get('address') || '').trim();
    const region = booking
      ? inferConsultationRegion(booking.pickup_address) || booking.pickup_address
      : String(form.get('region') || '').trim();
    const serviceType = booking ? transportServiceType(booking) : String(form.get('service_type') || '').trim();
    const brand = booking ? '' : String(form.get('brand') || '').trim();
    const modelName = booking
      ? ('model_name' in booking ? booking.model_name : '')
      : String(form.get('model_name') || '').trim();
    const privacyConsent = String(form.get('privacy_consent') || '') === 'agreed';
    const rawProductId = booking ? '' : String(form.get('product_id') || '').trim();
    const productId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawProductId)
      ? rawProductId
      : null;

    if (!customerName || !phone || !address || !region || !serviceType) {
      return NextResponse.json(
        { error: '이름, 연락처, 방문 주소, 지역, 서비스는 필수입니다.' },
        { status: 400 }
      );
    }

    if (!privacyConsent) {
      return NextResponse.json(
        { error: '개인정보 수집·이용 안내 확인이 필요합니다.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServer();
    const isRental = RENTAL_SERVICES.has(serviceType);
    const acceptsProductPhotos = !booking && !PHOTO_EXCLUDED_SERVICES.has(serviceType);
    let rentalProduct: {
      title: string | null;
      monthly_fee: number | null;
      deposit_amount: number | null;
      setup_fee: number | null;
      contract_months: number | null;
    } | null = null;

    if (isRental && productId) {
      const { data, error } = await supabase
        .from('products')
        .select('title,monthly_fee,deposit_amount,setup_fee,contract_months')
        .eq('id', productId)
        .eq('listing_type', 'rental')
        .maybeSingle();

      if (error) throw error;
      rentalProduct = data;
    }

    const [photoFrontUrl, photoSideUrl, photoLabelUrl, photoBackUrl] = !acceptsProductPhotos
      ? [null, null, null, null]
      : await Promise.all([
          uploadPhoto(supabase, form.get('photo_front') as File | null, 'front'),
          uploadPhoto(supabase, form.get('photo_side') as File | null, 'side'),
          uploadPhoto(supabase, form.get('photo_label') as File | null, 'label'),
          uploadPhoto(supabase, form.get('photo_back') as File | null, 'back'),
        ]);

    const consentedAt = new Date();
    const retentionExpiresAt = new Date(consentedAt);
    retentionExpiresAt.setFullYear(retentionExpiresAt.getFullYear() + 1);

    const payload = {
      customer_name: customerName,
      phone,
      address,
      region,
      service_type: serviceType,
      brand: brand || null,
      model_name: modelName || null,
      product_id: productId,
      product_title: booking ? null : rentalProduct?.title || String(form.get('product_title') || '').trim() || null,
      message: booking && transportId
        ? transportBookingMessage(booking, transportId)
        : String(form.get('message') || '').trim() || null,
      photo_front_url: photoFrontUrl,
      photo_side_url: photoSideUrl,
      photo_label_url: photoLabelUrl,
      photo_back_url: photoBackUrl,
      privacy_consent: true,
      privacy_consent_at: consentedAt.toISOString(),
      privacy_policy_version: !booking ? PRIVACY_POLICY_VERSION
        : isLegacyTransport ? LEGACY_TRANSPORT_POLICY_VERSION : TRANSPORT_POLICY_VERSION,
      retention_expires_at: retentionExpiresAt.toISOString(),
      rental_stage: isRental ? '상담접수' : null,
      rental_stage_updated_at: isRental ? consentedAt.toISOString() : null,
      rental_monthly_fee: isRental ? Number(rentalProduct?.monthly_fee || 0) : 0,
      rental_deposit_amount: isRental ? Number(rentalProduct?.deposit_amount || 0) : 0,
      rental_setup_fee: isRental ? Number(rentalProduct?.setup_fee || 0) : 0,
      rental_contract_months: isRental ? Number(rentalProduct?.contract_months || 0) : 0,
      status: '신규',
      updated_at: consentedAt.toISOString(),

      // Legacy compatibility fields retained by the normalized migration.
      name: customerName,
      model: modelName || null,
      front_photo_url: photoFrontUrl,
      side_photo_url: photoSideUrl,
      label_photo_url: photoLabelUrl,
      back_photo_url: photoBackUrl,
    };

    const consultations = supabase.from('consultations');
    const { data, error } = transportId
      ? await consultations
        .upsert({ ...payload, id: transportId }, { onConflict: 'id', ignoreDuplicates: true })
        .select('id')
        .maybeSingle()
      : await consultations.insert(payload).select('id').single();

    if (error) {
      if (isTransport) {
        console.error('transport booking insert error', error.code);
        return NextResponse.json({ error: '운송 접수를 저장하지 못했습니다. 다시 시도해 주세요.' }, { status: 500 });
      }
      console.error('consultation insert error', error);
      throw new Error(`상담 DB 저장 오류: ${error.message}`);
    }

    return NextResponse.json({ data: { id: transportId ?? data.id } }, { status: 201 });
  } catch (error) {
    if (isTransport) {
      console.error('transport booking POST failed');
      return NextResponse.json({ error: '운송 접수를 처리하지 못했습니다. 다시 시도해 주세요.' }, { status: 500 });
    }
    const message = error instanceof Error ? error.message : '상담 등록 오류';
    console.error('consultation POST error', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
