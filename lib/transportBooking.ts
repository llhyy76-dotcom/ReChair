export const TRANSPORT_BOOKING_LABEL = '간편 운송 예약';
export const TRANSPORT_BOOKING_MARKER = `[${TRANSPORT_BOOKING_LABEL}]`;
export const TRANSPORT_BOOKING_SOURCE = 'transport-booking';
export const TRANSPORT_SERVICE = '이전설치';
export const TRANSPORT_RECEIPT_PATTERN = /^AW-[0-9a-f]{12}$/i;

export const ACCESS_OPTIONS = ['1층 작업', '엘리베이터 사용 가능', '계단 이용', '확인 필요'] as const;
export const WORK_OPTIONS = ['분해·운반·재설치', '운반만', '상담 후 결정'] as const;
export const TIME_OPTIONS = ['시간 협의', '오전', '오후'] as const;

export const INITIAL_BOOKING = {
  pickup_address: '',
  pickup_detail: '',
  pickup_floor: '',
  pickup_access: '확인 필요',
  destination_address: '',
  destination_detail: '',
  destination_floor: '',
  destination_access: '확인 필요',
  model_name: '',
  quantity: '1',
  work: '분해·운반·재설치',
  preferred_date: '',
  preferred_time: '시간 협의',
  notes: '',
  customer_name: '',
  phone: '',
};

export type BookingInput = typeof INITIAL_BOOKING;
export type BookingField = keyof BookingInput;
export type BookingStep = 0 | 1 | 2;
export type BookingIssue = { field: BookingField; message: string };
export type BookingLocation = 'pickup' | 'destination';

export const BOOKING_FIELDS = Object.keys(INITIAL_BOOKING) as BookingField[];

const MAX_LENGTH: Partial<Record<BookingField, number>> = {
  pickup_address: 180,
  pickup_detail: 100,
  pickup_floor: 24,
  destination_address: 180,
  destination_detail: 100,
  destination_floor: 24,
  model_name: 80,
  notes: 600,
  customer_name: 60,
  phone: 24,
};

export function readBookingInput(form: FormData): BookingInput {
  const input = { ...INITIAL_BOOKING };
  for (const field of BOOKING_FIELDS) {
    const value = form.get(field);
    input[field] = typeof value === 'string' ? value.trim() : '';
    if (field !== 'notes') input[field] = input[field].replace(/\s+/g, ' ');
  }
  return input;
}

export function seoulDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function transportDateTimeInput(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date).replace(' ', 'T');
}

export function normalizeBookingPhone(phone: string) {
  if (!/^\+?[\d ()-]+$/.test(phone.trim())) return '';
  const digits = phone.replace(/\D/g, '');
  const local = phone.trim().startsWith('+82') ? `0${digits.slice(2).replace(/^0/, '')}` : digits;
  return /^0\d{8,10}$/.test(local) ? local : '';
}

export function bookingAddress(input: BookingInput, location: BookingLocation) {
  return [input[`${location}_address`].trim(), input[`${location}_detail`].trim()]
    .filter(Boolean).join(', ');
}

export function validateBookingStep(
  input: BookingInput,
  step: BookingStep,
  today = seoulDate(),
): BookingIssue | null {
  if (step === 0) {
    for (const location of ['pickup', 'destination'] as const) {
      const label = location === 'pickup' ? '출발지' : '도착지';
      const address = `${location}_address` as const;
      const access = `${location}_access` as const;
      if (!input[address].trim()) return { field: address, message: `${label} 주소를 입력해 주세요.` };
      if (!ACCESS_OPTIONS.some((value) => value === input[access])) {
        return { field: access, message: `${label}의 운반 방법을 선택해 주세요.` };
      }
      for (const field of [address, `${location}_detail`, `${location}_floor`] as const) {
        if (input[field].length > MAX_LENGTH[field]) {
          return { field, message: `${label} 주소 또는 층수 입력을 줄여 주세요.` };
        }
      }
    }
  }

  if (step === 1) {
    if (!/^\d+$/.test(input.quantity) || !Number.isSafeInteger(Number(input.quantity)) || Number(input.quantity) < 1) {
      return { field: 'quantity', message: '운송 수량을 1대 이상의 정수로 입력해 주세요.' };
    }
    if (!WORK_OPTIONS.some((value) => value === input.work)) {
      return { field: 'work', message: '필요한 작업을 선택해 주세요.' };
    }
    if (input.preferred_date) {
      const date = new Date(`${input.preferred_date}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.preferred_date) || Number.isNaN(date.getTime())
        || date.toISOString().slice(0, 10) !== input.preferred_date || input.preferred_date < today) {
        return { field: 'preferred_date', message: '희망일은 오늘부터 선택할 수 있습니다.' };
      }
    }
    if (!TIME_OPTIONS.some((value) => value === input.preferred_time)) {
      return { field: 'preferred_time', message: '희망 시간대를 선택해 주세요.' };
    }
    if (input.model_name.length > MAX_LENGTH.model_name) {
      return { field: 'model_name', message: '모델명은 80자 이내로 입력해 주세요.' };
    }
    if (input.notes.length > MAX_LENGTH.notes) {
      return { field: 'notes', message: '요청사항은 600자 이내로 입력해 주세요.' };
    }
  }

  if (step === 2) {
    if (!input.customer_name.trim() || input.customer_name.length > MAX_LENGTH.customer_name) {
      return { field: 'customer_name', message: '신청자 이름을 60자 이내로 입력해 주세요.' };
    }
    if (input.phone.length > MAX_LENGTH.phone || !normalizeBookingPhone(input.phone)) {
      return { field: 'phone', message: '연락받을 전화번호를 확인해 주세요.' };
    }
  }

  return null;
}

export function formatTransportReceipt(id: string) {
  return `AW-${id.replace(/-/g, '').slice(0, 12).toUpperCase()}`;
}

export function isTransportBookingMessage(message: unknown): message is string {
  return typeof message === 'string' && message.startsWith(`${TRANSPORT_BOOKING_MARKER}\n`);
}

export function transportBookingMessage(input: BookingInput, id: string) {
  return [
    TRANSPORT_BOOKING_MARKER,
    `접수번호 ${formatTransportReceipt(id)}`,
    `출발지: ${bookingAddress(input, 'pickup')} (${input.pickup_floor || '층수 미입력'}, ${input.pickup_access})`,
    `도착지: ${bookingAddress(input, 'destination')} (${input.destination_floor || '층수 미입력'}, ${input.destination_access})`,
    `제품: 안마의자 ${input.quantity}대${input.model_name ? ` · ${input.model_name}` : ''}`,
    `작업: ${input.work}`,
    `희망 일정: ${input.preferred_date || '날짜 협의'} · ${input.preferred_time}`,
    input.notes ? `요청사항: ${input.notes}` : '',
  ].filter(Boolean).join('\n');
}
