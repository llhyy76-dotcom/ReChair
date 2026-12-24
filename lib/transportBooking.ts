export const TRANSPORT_BOOKING_LABEL = '간편 운송 예약';
export const TRANSPORT_BOOKING_MARKER = '[' + TRANSPORT_BOOKING_LABEL + ']';
export const TRANSPORT_BOOKING_SOURCE = 'general-transport-booking';
export const LEGACY_TRANSPORT_BOOKING_SOURCE = 'transport-booking';
export const LEGACY_TRANSPORT_SERVICE = '이전설치';
export const TRANSPORT_RECEIPT_PATTERN = /^AW-[0-9a-f]{12}$/i;

export const TRANSPORT_CATEGORIES = [
  { key: 'small-move', label: '소형이사', description: '원룸·자취방, 소량 이삿짐', example: '박스 8개, 책상 1개, 매트리스 1개' },
  { key: 'furniture-appliance', label: '가구·가전 운송', description: '소파, 냉장고, 중고 거래 물품', example: '3인용 소파 1개, 세탁기 1대' },
  { key: 'cargo', label: '일반 화물 운송', description: '박스, 매장 집기, 장비', example: '의류 박스 12개, 접이식 진열대 2개' },
] as const;

export const TRANSPORT_SERVICES = [LEGACY_TRANSPORT_SERVICE, ...TRANSPORT_CATEGORIES.map((category) => category.label)];
export const ACCESS_OPTIONS = ['1층 작업', '엘리베이터 사용 가능', '계단 이용', '확인 필요'] as const;
export const HELP_OPTIONS = [
  '작업 범위 협의',
  '차량만 이용 (상·하차 직접)',
  '상·하차 도움',
  '실내 운반까지 도움',
  '포장·추가 인력 상담',
] as const;
export const VEHICLE_OPTIONS = ['차량 추천받기', '소형 밴', '1톤 카고', '1톤 탑차', '리프트·기타 차량 상담'] as const;
export const TIME_OPTIONS = ['시간 협의', '오전', '오후'] as const;

const LOCATION_FIELDS = {
  pickup_address: '',
  pickup_detail: '',
  pickup_floor: '',
  pickup_access: '확인 필요',
  destination_address: '',
  destination_detail: '',
  destination_floor: '',
  destination_access: '확인 필요',
};

const SCHEDULE_FIELDS = { preferred_date: '', preferred_time: '시간 협의', notes: '' };
const CONTACT_FIELDS = { customer_name: '', phone: '' };

export const INITIAL_BOOKING = {
  category: '',
  cargo_items: '',
  large_item: '',
  move_help: HELP_OPTIONS[0] as string,
  vehicle: VEHICLE_OPTIONS[0] as string,
  ...LOCATION_FIELDS,
  ...SCHEDULE_FIELDS,
  ...CONTACT_FIELDS,
};

// Preserve the original property order and normalization for retries from an older form.
const LEGACY_INITIAL_BOOKING = {
  ...LOCATION_FIELDS,
  model_name: '',
  quantity: '1',
  work: '분해·운반·재설치',
  ...SCHEDULE_FIELDS,
  ...CONTACT_FIELDS,
};
const LEGACY_WORK_OPTIONS = ['분해·운반·재설치', '운반만', '상담 후 결정'] as const;

export type BookingInput = typeof INITIAL_BOOKING;
type LegacyBookingInput = typeof LEGACY_INITIAL_BOOKING;
export type TransportBookingInput = BookingInput | LegacyBookingInput;
export type BookingField = keyof BookingInput;
export type BookingStep = 0 | 1 | 2;
export type BookingIssue = { field: BookingField; message: string };
export type BookingLocation = 'pickup' | 'destination';
export type TransportCategory = (typeof TRANSPORT_CATEGORIES)[number];

export const BOOKING_FIELDS = Object.keys(INITIAL_BOOKING) as BookingField[];
export const BOOKING_LIMITS = {
  address: 180,
  addressDetail: 100,
  floor: 24,
  cargo: 450,
  largeItem: 160,
  notes: 600,
  name: 60,
  phone: 24,
};

export function getTransportCategory(key: string | undefined): TransportCategory | undefined {
  return TRANSPORT_CATEGORIES.find((category) => category.key === key);
}

function readInput<T extends Record<string, string>>(fields: T, form: FormData): T {
  const input: Record<string, string> = {};
  for (const field of Object.keys(fields)) {
    const value = form.get(field);
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (field === 'cargo_items') input[field] = trimmed.replace(/\r\n?/g, '\n');
    else input[field] = field === 'notes' ? trimmed : trimmed.replace(/\s+/g, ' ');
  }
  return input as T;
}

export function readBookingInput(form: FormData) {
  return readInput(INITIAL_BOOKING, form);
}

export function readLegacyBookingInput(form: FormData) {
  return readInput(LEGACY_INITIAL_BOOKING, form);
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
  const local = phone.trim().startsWith('+82') ? '0' + digits.slice(2).replace(/^0/, '') : digits;
  return /^0\d{8,10}$/.test(local) ? local : '';
}

export function bookingAddress(input: typeof LOCATION_FIELDS, location: BookingLocation) {
  return [input[`${location}_address`].trim(), input[`${location}_detail`].trim()]
    .filter(Boolean).join(', ');
}

function validateLocations(input: typeof LOCATION_FIELDS): BookingIssue | null {
  for (const location of ['pickup', 'destination'] as const) {
    const label = location === 'pickup' ? '출발지' : '도착지';
    const address = `${location}_address` as const;
    const detail = `${location}_detail` as const;
    const floor = `${location}_floor` as const;
    const access = `${location}_access` as const;

    if (!input[address].trim()) return { field: address, message: label + ' 주소를 입력해 주세요.' };
    if (input[address].length > BOOKING_LIMITS.address) return { field: address, message: label + ' 주소를 줄여 주세요.' };
    if (input[detail].length > BOOKING_LIMITS.addressDetail) return { field: detail, message: label + ' 상세 주소를 줄여 주세요.' };
    if (input[floor].length > BOOKING_LIMITS.floor) return { field: floor, message: label + ' 층수 입력을 줄여 주세요.' };
    if (!ACCESS_OPTIONS.some((option) => option === input[access])) {
      return { field: access, message: label + '의 운반 환경을 선택해 주세요.' };
    }
  }
  return null;
}

function validateSchedule(input: typeof SCHEDULE_FIELDS, today: string): BookingIssue | null {
  if (input.preferred_date) {
    const date = new Date(input.preferred_date + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.preferred_date) || Number.isNaN(date.getTime())
      || date.toISOString().slice(0, 10) !== input.preferred_date || input.preferred_date < today) {
      return { field: 'preferred_date', message: '희망일은 오늘부터 선택할 수 있습니다.' };
    }
  }
  if (!TIME_OPTIONS.some((option) => option === input.preferred_time)) {
    return { field: 'preferred_time', message: '희망 시간대를 선택해 주세요.' };
  }
  if (input.notes.length > BOOKING_LIMITS.notes) {
    return { field: 'notes', message: '요청사항은 600자 이내로 입력해 주세요.' };
  }
  return null;
}

function validateContact(input: typeof CONTACT_FIELDS): BookingIssue | null {
  if (!input.customer_name.trim() || input.customer_name.length > BOOKING_LIMITS.name) {
    return { field: 'customer_name', message: '신청자 이름을 60자 이내로 입력해 주세요.' };
  }
  if (input.phone.length > BOOKING_LIMITS.phone || !normalizeBookingPhone(input.phone)) {
    return { field: 'phone', message: '연락받을 전화번호를 확인해 주세요.' };
  }
  return null;
}

export function validateBookingStep(input: BookingInput, step: BookingStep, today = seoulDate()): BookingIssue | null {
  if (step === 1) return validateLocations(input);
  if (step === 2) return validateSchedule(input, today) ?? validateContact(input);

  if (!getTransportCategory(input.category)) return { field: 'category', message: '필요한 운송 서비스를 선택해 주세요.' };
  if (!input.cargo_items.trim() || input.cargo_items.length > BOOKING_LIMITS.cargo) {
    return { field: 'cargo_items', message: '짐의 종류와 수량을 450자 이내로 입력해 주세요.' };
  }
  if (input.large_item.length > BOOKING_LIMITS.largeItem) {
    return { field: 'large_item', message: '큰 짐 정보는 160자 이내로 입력해 주세요.' };
  }
  if (!VEHICLE_OPTIONS.some((option) => option === input.vehicle)) {
    return { field: 'vehicle', message: '희망 차량을 선택해 주세요.' };
  }
  if (!HELP_OPTIONS.some((option) => option === input.move_help)) {
    return { field: 'move_help', message: '필요한 운반 도움을 선택해 주세요.' };
  }
  return null;
}

export function validateTransportBooking(input: TransportBookingInput, today = seoulDate()) {
  if ('category' in input) {
    for (const step of [0, 1, 2] as const) {
      const issue = validateBookingStep(input, step, today);
      if (issue) return issue.message;
    }
    return null;
  }

  const locationError = validateLocations(input);
  if (locationError) return locationError.message;
  if (!/^\d+$/.test(input.quantity) || !Number.isSafeInteger(Number(input.quantity)) || Number(input.quantity) < 1) {
    return '운송 수량을 1대 이상의 정수로 입력해 주세요.';
  }
  if (!LEGACY_WORK_OPTIONS.some((option) => option === input.work)) return '필요한 작업을 선택해 주세요.';
  if (input.model_name.length > 80) return '모델명은 80자 이내로 입력해 주세요.';
  return (validateSchedule(input, today) ?? validateContact(input))?.message ?? null;
}

export function formatTransportReceipt(id: string) {
  return 'AW-' + id.replace(/-/g, '').slice(0, 12).toUpperCase();
}

export function isTransportBookingMessage(message: unknown): message is string {
  return typeof message === 'string' && message.startsWith(TRANSPORT_BOOKING_MARKER + '\n');
}

function formatLocation(input: typeof LOCATION_FIELDS, location: BookingLocation) {
  const floor = location === 'pickup' ? input.pickup_floor : input.destination_floor;
  const access = location === 'pickup' ? input.pickup_access : input.destination_access;
  return bookingAddress(input, location) + ' (' + (floor || '층수 미입력') + ', ' + access + ')';
}

export function transportServiceType(input: TransportBookingInput) {
  return 'category' in input ? getTransportCategory(input.category)?.label ?? '' : LEGACY_TRANSPORT_SERVICE;
}

export function transportBookingMessage(input: TransportBookingInput, id: string) {
  const cargo = 'category' in input
    ? [
        '서비스: ' + transportServiceType(input),
        '짐 목록: ' + input.cargo_items,
        input.large_item ? '큰 짐 정보: ' + input.large_item : '',
        '희망 차량: ' + input.vehicle,
        '운반 도움: ' + input.move_help,
      ]
    : [
        '제품: 안마의자 ' + input.quantity + '대' + (input.model_name ? ' · ' + input.model_name : ''),
        '작업: ' + input.work,
      ];

  return [
    TRANSPORT_BOOKING_MARKER,
    '접수번호 ' + formatTransportReceipt(id),
    '출발지: ' + formatLocation(input, 'pickup'),
    '도착지: ' + formatLocation(input, 'destination'),
    ...cargo,
    '희망 일정: ' + (input.preferred_date || '날짜 협의') + ' · ' + input.preferred_time,
    input.notes ? '요청사항: ' + input.notes : '',
  ].filter(Boolean).join('\n');
}
