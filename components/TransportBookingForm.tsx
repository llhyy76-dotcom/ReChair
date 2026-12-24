'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { openConsultationAddressSearch } from '@/lib/consultationAddress';
import {
  ACCESS_OPTIONS, BOOKING_FIELDS, BOOKING_LIMITS, HELP_OPTIONS, INITIAL_BOOKING, TIME_OPTIONS,
  TRANSPORT_BOOKING_SOURCE, TRANSPORT_CATEGORIES, VEHICLE_OPTIONS,
  bookingAddress, formatTransportReceipt, getTransportCategory, seoulDate, validateBookingStep,
  type BookingField, type BookingInput, type BookingLocation, type BookingStep,
} from '@/lib/transportBooking';
import styles from './TransportBookingForm.module.css';

const STEPS = ['짐과 작업', '운송 경로', '일정과 신청'] as const;
const STEP_TITLES = ['무엇을 옮기시나요?', '어디에서 어디로 옮기시나요?', '희망 일정과 연락처를 남겨주세요'] as const;

function inputId(field: BookingField) {
  return `transport-${field}`;
}

type BookingFieldsProps = {
  input: BookingInput;
  update: (field: BookingField, value: string) => void;
  invalidField: BookingField | 'consent' | null;
};

function LocationFields({
  input, update, invalidField, location, onSearch,
}: BookingFieldsProps & { location: BookingLocation; onSearch: () => void }) {
  const isPickup = location === 'pickup';
  const title = isPickup ? '출발지' : '도착지';
  const address = `${location}_address` as const;
  const detail = `${location}_detail` as const;
  const floor = `${location}_floor` as const;
  const access = `${location}_access` as const;

  return (
    <fieldset className={styles.location}>
      <legend>
        <span className={styles.locationDot} data-location={location} aria-hidden="true" />
        {title}
      </legend>
      <div className={styles.field}>
        <label htmlFor={inputId(address)}>{title} 주소</label>
        <div className={styles.addressRow}>
          <input
            id={inputId(address)}
            value={input[address]}
            maxLength={BOOKING_LIMITS.address}
            required
            aria-invalid={invalidField === address || undefined}
            placeholder="도로명 주소 입력"
            onChange={(event) => update(address, event.target.value)}
          />
          <button type="button" className={styles.secondary} aria-label={`${title} 주소 검색`} onClick={onSearch}>
            주소 검색
          </button>
        </div>
      </div>
      <div className={styles.field}>
        <label htmlFor={inputId(detail)}>{title} 상세 주소 <small>선택</small></label>
        <input
          id={inputId(detail)}
          value={input[detail]}
          maxLength={BOOKING_LIMITS.addressDetail}
          aria-invalid={invalidField === detail || undefined}
          placeholder="건물명, 동·호수 등"
          onChange={(event) => update(detail, event.target.value)}
        />
      </div>
      <div className={styles.split}>
        <div className={styles.field}>
          <label htmlFor={inputId(floor)}>{title} 층수 <small>선택</small></label>
          <input
            id={inputId(floor)}
            value={input[floor]}
            maxLength={BOOKING_LIMITS.floor}
            aria-invalid={invalidField === floor || undefined}
            placeholder="예: 5층, 지하 1층"
            onChange={(event) => update(floor, event.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={inputId(access)}>{title} 운반 환경</label>
          <select
            id={inputId(access)}
            value={input[access]}
            aria-invalid={invalidField === access || undefined}
            onChange={(event) => update(access, event.target.value)}
          >
            {ACCESS_OPTIONS.map((option) => <option key={option}>{option}</option>)}
          </select>
        </div>
      </div>
    </fieldset>
  );
}

function CargoFields({ input, update, invalidField }: BookingFieldsProps) {
  const category = getTransportCategory(input.category);
  return (
    <div className={styles.fields}>
      <fieldset className={styles.serviceChoices}>
        <legend>서비스 유형</legend>
        {TRANSPORT_CATEGORIES.map((option, index) => (
          <label className={styles.serviceOption} key={option.key}>
            <input
              id={index === 0 ? inputId('category') : undefined}
              type="radio"
              name="transport-category"
              value={option.key}
              required
              checked={option.key === input.category}
              aria-label={option.label}
              aria-invalid={invalidField === 'category' || undefined}
              onChange={() => update('category', option.key)}
            />
            <span><strong>{option.label}</strong><small>{option.description}</small></span>
          </label>
        ))}
      </fieldset>
      <div className={styles.field}>
        <label htmlFor={inputId('cargo_items')}>짐 종류와 수량</label>
        <textarea
          id={inputId('cargo_items')}
          rows={3}
          required
          maxLength={BOOKING_LIMITS.cargo}
          value={input.cargo_items}
          aria-invalid={invalidField === 'cargo_items' || undefined}
          placeholder={'예: ' + (category?.example || '박스 5개, 책상 1개')}
          onChange={(event) => update('cargo_items', event.target.value)}
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={inputId('large_item')}>큰 짐의 크기·무게 <small>선택</small></label>
        <input
          id={inputId('large_item')}
          value={input.large_item}
          maxLength={BOOKING_LIMITS.largeItem}
          aria-invalid={invalidField === 'large_item' || undefined}
          placeholder="예: 소파 가로 210cm, 약 45kg"
          onChange={(event) => update('large_item', event.target.value)}
        />
      </div>
      <div className={`${styles.split} ${styles.vehicleOptions}`}>
        <div className={styles.field}>
          <label htmlFor={inputId('vehicle')}>희망 차량</label>
          <select
            id={inputId('vehicle')}
            value={input.vehicle}
            aria-invalid={invalidField === 'vehicle' || undefined}
            onChange={(event) => update('vehicle', event.target.value)}
          >
            {VEHICLE_OPTIONS.map((option) => <option key={option}>{option}</option>)}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={inputId('move_help')}>운반 도움</label>
          <select
            id={inputId('move_help')}
            value={input.move_help}
            aria-invalid={invalidField === 'move_help' || undefined}
            onChange={(event) => update('move_help', event.target.value)}
          >
            {HELP_OPTIONS.map((option) => <option key={option}>{option}</option>)}
          </select>
        </div>
      </div>
    </div>
  );
}

function ScheduleFields({ input, update, invalidField }: BookingFieldsProps) {
  return (
    <>
      <div className={styles.split}>
        <div className={styles.field}>
          <label htmlFor={inputId('preferred_date')}>희망 운송일 <small>선택</small></label>
          <input
            id={inputId('preferred_date')}
            type="date"
            min={seoulDate()}
            value={input.preferred_date}
            aria-invalid={invalidField === 'preferred_date' || undefined}
            onChange={(event) => update('preferred_date', event.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={inputId('preferred_time')}>희망 시간대</label>
          <select
            id={inputId('preferred_time')}
            value={input.preferred_time}
            aria-invalid={invalidField === 'preferred_time' || undefined}
            onChange={(event) => update('preferred_time', event.target.value)}
          >
            {TIME_OPTIONS.map((option) => <option key={option}>{option}</option>)}
          </select>
        </div>
      </div>
      <div className={styles.field}>
        <label htmlFor={inputId('notes')}>추가 요청사항 <small>선택</small></label>
        <textarea
          id={inputId('notes')}
          rows={3}
          value={input.notes}
          maxLength={BOOKING_LIMITS.notes}
          aria-invalid={invalidField === 'notes' || undefined}
          placeholder="가구 분해, 주차 공간·진입 제한 등"
          onChange={(event) => update('notes', event.target.value)}
        />
      </div>
    </>
  );
}

function BookingSummary({ input }: { input: BookingInput }) {
  return (
    <aside className={styles.summary} aria-label="예약 내용 요약">
      <h2>예약 내용</h2>
      <dl className={styles.routeSummary}>
        {(['pickup', 'destination'] as const).map((location) => (
          <div key={location}>
            <dt>
              <span className={styles.locationDot} data-location={location} aria-hidden="true" />
              {location === 'pickup' ? '출발지' : '도착지'}
            </dt>
            <dd>{bookingAddress(input, location) || '주소 미입력'}</dd>
            {input[`${location}_address`].trim() && (
              <dd className={styles.accessSummary}>
                {[input[`${location}_floor`], input[`${location}_access`]].filter(Boolean).join(' · ')}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <dl className={styles.jobSummary}>
        <div><dt>서비스</dt><dd>{getTransportCategory(input.category)?.label || '선택 전'}</dd></div>
        <div><dt>짐 목록</dt><dd>{input.cargo_items.trim() || '미입력'}</dd></div>
        {input.large_item.trim() && <div><dt>큰 짐</dt><dd>{input.large_item}</dd></div>}
        <div><dt>희망 차량</dt><dd>{input.vehicle}</dd></div>
        <div><dt>운반 도움</dt><dd>{input.move_help}</dd></div>
        <div><dt>희망 일정</dt><dd>{input.preferred_date || '날짜 협의'} · {input.preferred_time}</dd></div>
        {input.notes.trim() && <div><dt>요청사항</dt><dd>{input.notes}</dd></div>}
      </dl>
      <p>견적과 확정 일정은 담당자가 확인 후 안내합니다.</p>
    </aside>
  );
}

export default function TransportBookingForm() {
  const [input, setInput] = useState<BookingInput>(INITIAL_BOOKING);
  const [step, setStep] = useState<BookingStep>(0);
  const [consent, setConsent] = useState(false);
  const [invalidField, setInvalidField] = useState<BookingField | 'consent' | null>(null);
  const [feedback, setFeedback] = useState('');
  const [receipt, setReceipt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const requestToken = useRef('');
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const needsFocus = useRef(false);

  useEffect(() => {
    const category = getTransportCategory(new URLSearchParams(window.location.search).get('type') ?? undefined);
    if (category) {
      setInput((current) => current.category ? current : { ...current, category: category.key });
    }
  }, []);

  useEffect(() => {
    if (!needsFocus.current) return;
    needsFocus.current = false;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [step, receipt]);

  function update(field: BookingField, value: string) {
    setInput((current) => ({ ...current, [field]: value }));
    if (invalidField === field) {
      setInvalidField(null);
      setFeedback('');
    }
  }

  function selectStep(next: BookingStep) {
    if (next === step) return;
    setFeedback('');
    setInvalidField(null);
    needsFocus.current = true;
    setStep(next);
  }

  function searchAddress(location: BookingLocation) {
    const field = `${location}_address` as const;
    openConsultationAddressSearch(
      (address) => update(field, address),
      () => {
        setInvalidField(field);
        setFeedback('주소 검색을 불러오지 못했습니다. 도로명 주소를 직접 입력해 주세요.');
        document.getElementById(inputId(field))?.focus();
      },
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    const issue = validateBookingStep(input, step);
    if (issue) {
      setInvalidField(issue.field);
      setFeedback(issue.message);
      document.getElementById(inputId(issue.field))?.focus();
      return;
    }
    if (step === 0 || step === 1) {
      selectStep(step === 0 ? 1 : 2);
      return;
    }
    if (!consent) {
      setInvalidField('consent');
      setFeedback('개인정보 수집·이용 안내를 확인하고 동의해 주세요.');
      document.getElementById('transport-consent')?.focus();
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setFeedback('');
    setInvalidField(null);

    try {
      requestToken.current ||= crypto.randomUUID();
      const body = new FormData();
      for (const field of BOOKING_FIELDS) body.set(field, input[field]);
      body.set('source', TRANSPORT_BOOKING_SOURCE);
      body.set('request_token', requestToken.current);
      body.set('privacy_consent', 'agreed');

      const response = await fetch('/api/consultations', { method: 'POST', body });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.data?.id !== 'string' || !result.data.id) {
        setFeedback(result?.error || '접수를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }

      needsFocus.current = true;
      setReceipt(formatTransportReceipt(result.data.id));
    } catch {
      setFeedback('접수를 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function reset() {
    requestToken.current = '';
    setInput(INITIAL_BOOKING);
    setConsent(false);
    setReceipt('');
    selectStep(0);
  }

  if (receipt) {
    return (
      <div className={styles.shell}>
        <section className={styles.receipt} aria-labelledby="transport-receipt-title">
          <div className={styles.successMark} aria-hidden="true">✓</div>
          <h2 id="transport-receipt-title" ref={heading} tabIndex={-1}>운송 요청이 접수되었습니다</h2>
          <p>담당자가 운송 조건을 확인한 뒤 견적과 일정을 안내합니다.</p>
          <dl>
            <dt>접수번호</dt>
            <dd>{receipt}</dd>
          </dl>
          <div className={styles.actions}>
            <a className={styles.secondary} href="/">홈으로</a>
            <button type="button" className={styles.primary} onClick={reset}>새 운송 신청</button>
          </div>
        </section>
      </div>
    );
  }

  const fields = { input, update, invalidField };

  return (
    <div className={styles.shell}>
      <ol className={styles.steps} aria-label="운송 예약 단계">
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? 'step' : undefined} data-completed={index < step}>
            <span aria-hidden="true">{index < step ? '✓' : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className={styles.layout} data-review={step === 2}>
        <form className={styles.form} onSubmit={submit} noValidate aria-labelledby="transport-step-title">
          <div className={styles.formHeader}>
            <h2 id="transport-step-title" ref={heading} tabIndex={-1}>{STEP_TITLES[step]}</h2>
            {step === 1 && <p>두 장소의 주소와 계단·엘리베이터 조건을 알려주세요.</p>}
          </div>

          {step === 0 && <CargoFields {...fields} />}
          {step === 1 && (
            <div className={styles.locations}>
              <LocationFields {...fields} location="pickup" onSearch={() => searchAddress('pickup')} />
              <LocationFields {...fields} location="destination" onSearch={() => searchAddress('destination')} />
            </div>
          )}
          {step === 2 && (
            <div className={styles.fields}>
              <ScheduleFields {...fields} />
              <div className={styles.split}>
                <div className={styles.field}>
                  <label htmlFor={inputId('customer_name')}>신청자 이름</label>
                  <input
                    id={inputId('customer_name')}
                    value={input.customer_name}
                    required
                    maxLength={BOOKING_LIMITS.name}
                    autoComplete="name"
                    aria-invalid={invalidField === 'customer_name' || undefined}
                    onChange={(event) => update('customer_name', event.target.value)}
                  />
                </div>
                <div className={styles.field}>
                  <label htmlFor={inputId('phone')}>연락처</label>
                  <input
                    id={inputId('phone')}
                    type="tel"
                    value={input.phone}
                    required
                    maxLength={BOOKING_LIMITS.phone}
                    autoComplete="tel"
                    placeholder="010-0000-0000"
                    aria-invalid={invalidField === 'phone' || undefined}
                    onChange={(event) => update('phone', event.target.value)}
                  />
                </div>
              </div>
              <div className={styles.consent}>
                <details>
                  <summary>개인정보 수집·이용 안내 (필수)</summary>
                  <dl>
                    <div><dt>이용 목적</dt><dd>운송 요청 접수, 견적 안내, 일정 조정 및 서비스 제공</dd></div>
                    <div><dt>수집 항목</dt><dd>신청자 이름, 연락처, 출발·도착 주소, 서비스 유형, 짐 목록과 운송 조건을 수집합니다. 상세 주소, 층수, 짐의 크기·무게, 희망일과 요청사항은 입력한 경우에 함께 받습니다.</dd></div>
                    <div><dt>보유 기간</dt><dd>접수일로부터 1년. 계약·분쟁 기록은 관계 법령에서 정한 기간까지 보관합니다.</dd></div>
                  </dl>
                  <p>동의를 거부할 수 있으며, 거부 시 온라인 예약 요청 접수가 어렵습니다.</p>
                </details>
                <label>
                  <input
                    id="transport-consent"
                    type="checkbox"
                    checked={consent}
                    required
                    aria-invalid={invalidField === 'consent' || undefined}
                    onChange={(event) => {
                      setConsent(event.target.checked);
                      if (invalidField === 'consent') {
                        setInvalidField(null);
                        setFeedback('');
                      }
                    }}
                  />
                  개인정보 수집·이용에 동의합니다.
                </label>
              </div>
            </div>
          )}

          {feedback && <p className={styles.error} role="alert">{feedback}</p>}
          <div className={styles.actions}>
            {step !== 0 && (
              <button type="button" className={styles.secondary} disabled={submitting} onClick={() => selectStep(step === 2 ? 1 : 0)}>
                이전
              </button>
            )}
            <button type="submit" className={styles.primary} disabled={submitting}>
              {step === 0 ? '출발지와 도착지 입력' : step === 1 ? '일정과 연락처 입력' : submitting ? '접수 중…' : '운송 요청 접수'}
            </button>
          </div>
        </form>
        <BookingSummary input={input} />
      </div>
    </div>
  );
}
