-- Anma World OMS v0.8.8
-- Rental asset inspection and maintenance field history.
-- Run after supabase/v087_rental_asset_registry.sql.

alter table public.rental_assets
  add column if not exists last_inspected_at timestamptz,
  add column if not exists last_maintained_at timestamptz;

alter table public.service_schedules
  add column if not exists asset_care_checklist jsonb not null default '{}'::jsonb,
  add column if not exists asset_care_condition text,
  add column if not exists asset_care_result text,
  add column if not exists asset_care_recommendation text;

-- v0.8.1에서 생성된 업무유형 제약조건에 자산 점검·정비 유형을 추가합니다.
alter table public.service_schedules
  drop constraint if exists service_schedules_schedule_kind_check;

alter table public.service_schedules
  add constraint service_schedules_schedule_kind_check
  check (schedule_kind in (
    'service','rental_installation','rental_retrieval',
    'rental_asset_inspection','rental_asset_maintenance'
  )) not valid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='service_schedules_asset_care_condition_check'
      and conrelid='public.service_schedules'::regclass
  ) then
    alter table public.service_schedules
      add constraint service_schedules_asset_care_condition_check
      check (
        asset_care_condition is null or
        asset_care_condition in ('정상','경미오염','사용흔적','수리필요','심각손상')
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname='service_schedules_asset_care_result_check'
      and conrelid='public.service_schedules'::regclass
  ) then
    alter table public.service_schedules
      add constraint service_schedules_asset_care_result_check
      check (
        asset_care_result is null or
        asset_care_result in ('렌탈가능','추가점검','정비필요','폐기검토')
      );
  end if;
end
$$;

create index if not exists service_schedules_rental_asset_care_idx
  on public.service_schedules(rental_asset_id,scheduled_at desc)
  where schedule_kind in ('rental_asset_inspection','rental_asset_maintenance');
