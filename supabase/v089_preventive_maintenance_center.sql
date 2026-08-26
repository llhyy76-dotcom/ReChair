-- Anma World OMS v0.8.9
-- Preventive inspection cycle and next-due-date management.
-- Run after supabase/v088_rental_asset_care_history.sql.

alter table public.rental_assets
  add column if not exists inspection_interval_months integer not null default 6,
  add column if not exists next_inspection_due_at date,
  add column if not exists inspection_reminder_enabled boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='rental_assets_inspection_interval_check'
      and conrelid='public.rental_assets'::regclass
  ) then
    alter table public.rental_assets
      add constraint rental_assets_inspection_interval_check
      check (inspection_interval_months between 1 and 36);
  end if;
end
$$;

-- 기존 자산은 최근 점검·정비·회수·취득·등록일 순으로 기준일을 정해
-- 6개월 기본 점검일을 계산합니다. 관리자는 화면에서 개별 수정할 수 있습니다.
update public.rental_assets
set next_inspection_due_at=(
  coalesce(
    last_inspected_at::date,
    last_maintained_at::date,
    case
      when status in ('렌탈중','회수예정') then installed_at::date
      else returned_at::date
    end,
    acquired_at,
    created_at::date,
    current_date
  ) + make_interval(months=>inspection_interval_months)
)::date
where next_inspection_due_at is null
  and inspection_reminder_enabled=true
  and status not in ('폐기검토','폐기완료');

create index if not exists rental_assets_next_inspection_due_idx
  on public.rental_assets(next_inspection_due_at,status)
  where inspection_reminder_enabled=true;
