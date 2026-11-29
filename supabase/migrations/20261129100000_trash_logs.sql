-- Marine trash logging as a module of its own.
--
-- Trash used to be three columns on `almanac_records` (20260827200000, then
-- banded in 20260905100000). It moves here, to a table with its own submit,
-- withdraw, review and read functions, for two reasons:
--
-- 1. A shop turns modules on and off in fundive.config.ts (`features.almanac`,
--    `features.trashLog`, ...). A shop that runs cleanup dives but no almanac,
--    or the other way round, needs the two to stand apart: an almanac form
--    with no trash questions, or a trash log with no almanac behind it.
-- 2. The trash record is a dataset in its own right, read and exported
--    beside other marine-debris surveys. Keeping it in its own table, keyed
--    the same way (site, day, diver), means it can be exported, released or
--    handed to a cleanup organization without carrying anybody's water
--    temperature along, and the almanac without carrying the trash.
--
-- The readings keep their meaning from the almanac versions:
--
-- * `amount` is the band — `none` / `minimal` / `noticeable` / `heavy` /
--   `severe`. NULL is "did not judge how much", which is not the same as
--   `none`: a clean site has to be able to report itself as clean, and an
--   unsurveyed one must not read as pristine.
-- * `kinds` is what it was made of, on the ICC cleanup datasheet split, with
--   fishing gear on its own.
-- * `piece_count` is an exact tally where somebody really counted — rows
--   carried over from the almanac's pre-band `trash_count`, and cleanup dives
--   where counting is the point. Optional, never required.
-- * `notes` is one short line of what a band and a checklist cannot say: a
--   ghost net on the north wall at 15 m, a tire under the entry steps.
--   Moderated with the rest of the record before anyone else reads it.
--
-- Moderation is the almanac's: a diver files and may revise or withdraw while
-- pending; staff approve or reject; only approved records are published.

create table public.trash_logs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  diver_id    uuid not null references auth.users (id) on delete cascade,
  site_id     uuid not null references public.dive_sites (id) on delete restrict,
  obs_date    date not null,

  amount text check (
    amount is null
    or amount in ('none', 'minimal', 'noticeable', 'heavy', 'severe')
  ),
  kinds text[] not null default array[]::text[] check (
    kinds <@ array[
      'plastic', 'fishing_gear', 'styrofoam', 'glass',
      'metal', 'rubber', 'fabric', 'paper', 'other'
    ]::text[]
  ),
  piece_count integer check (piece_count is null or piece_count >= 0),
  notes text check (notes is null or char_length(notes) <= 500),

  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  staff_notes text,

  unique (site_id, obs_date, diver_id),

  -- "None, and here is what it was made of" is not an observation anyone can
  -- make.
  constraint trash_logs_none_has_no_kinds
    check (amount is distinct from 'none' or cardinality(kinds) = 0),
  -- A record has to say something about trash: how much, or what kind. A
  -- note alone is a comment, not a reading, and a row with neither would be
  -- counted as a survey that recorded nothing.
  constraint trash_logs_has_a_reading
    check (amount is not null or cardinality(kinds) > 0)
);

create index trash_logs_site_idx on public.trash_logs (site_id, obs_date desc);
create index trash_logs_status_idx on public.trash_logs (status);
create index trash_logs_diver_idx on public.trash_logs (diver_id);

create function public.touch_trash_log_updated_at()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_trash_logs_touch_updated_at
  before update on public.trash_logs
  for each row execute function public.touch_trash_log_updated_at();

-- Reads through RLS; every write through the functions below, which are where
-- `diver_id`, `status` and the reviewer columns are set by the server rather
-- than claimed by the caller.
alter table public.trash_logs enable row level security;

revoke all on table public.trash_logs from public, anon, authenticated;
grant select, insert, update, delete on table public.trash_logs to service_role;
grant select on table public.trash_logs to authenticated;

create policy "Divers read own and approved trash logs"
  on public.trash_logs for select
  to authenticated
  using (diver_id = auth.uid() or status = 'approved');

create policy "Staff read all trash logs"
  on public.trash_logs for select
  to authenticated
  using (exists (
    select 1 from public.profiles
    where profiles.id = auth.uid()
      and profiles.role in ('staff', 'admin')
  ));


-- ── Carry the almanac's trash readings across ──────────────────────────────
--
-- Every almanac record that answered either trash question becomes a trash
-- log for the same site, day and diver, with its review state, reviewer and
-- staff note intact: a reading staff approved in the almanac was approved,
-- and asking them to rule on it a second time would be asking them to redo
-- work for a schema change.

insert into public.trash_logs (
  created_at, updated_at, diver_id, site_id, obs_date,
  amount, kinds, piece_count,
  status, approved_by, approved_at, staff_notes
)
select
  r.created_at, r.updated_at, r.diver_id, r.site_id, r.obs_date,
  r.trash_band, r.trash_kinds, r.trash_count,
  r.status, r.approved_by, r.approved_at, r.staff_notes
from public.almanac_records r
where r.trash_band is not null
   or cardinality(r.trash_kinds) > 0;


-- An almanac record that answered nothing but the trash questions has said
-- everything it had to say in the trash log above. Left standing it would be an
-- empty record: counted as a report in the almanac's day summaries, or sitting
-- in the review queue with nothing to review. A record with any other reading,
-- or any sighting, stays.
delete from public.almanac_records r
 where (r.trash_band is not null or cardinality(r.trash_kinds) > 0)
   and r.air_temp_c is null and r.water_temp_c is null and r.visibility_m is null
   and r.current_strength is null and r.wave_height_m is null and r.wave_period_s is null
   and r.weather is null and r.coral_health is null
   and r.elevation_m is null and r.route_condition is null and r.summit_visible is null
   and not exists (select 1 from public.almanac_sightings sg where sg.record_id = r.id);


-- ── The almanac without trash ──────────────────────────────────────────────
--
-- The three read/write functions return or take the trash columns, and
-- Postgres will not change a return type or drop a parameter through CREATE
-- OR REPLACE, so each is dropped and rebuilt without them, otherwise as
-- 20260923100000_drop_profile_nickname left it.

drop function if exists public.almanac_records_in_range(date, date);
drop function if exists public.almanac_pending_records();
drop function if exists public.submit_almanac_record(
  uuid, date, numeric, numeric, numeric, text, numeric, numeric,
  text, uuid[], text, numeric, text, boolean, text, text[]
);

alter table public.almanac_records
  drop constraint if exists almanac_records_trash_none_band_has_no_kinds,
  drop constraint if exists almanac_records_trash_band_check,
  drop constraint if exists almanac_records_trash_kinds_check,
  drop constraint if exists almanac_records_trash_count_check,
  drop column trash_band,
  drop column trash_count,
  drop column trash_kinds;

create function public.almanac_records_in_range(p_from date, p_to date)
returns table (
  id uuid,
  site_id uuid,
  site_name text,
  site_kind text,
  created_at timestamptz,
  obs_date date,
  air_temp_c numeric,
  water_temp_c numeric,
  visibility_m numeric,
  current_strength text,
  wave_height_m numeric,
  wave_period_s numeric,
  weather text,
  wildlife_taxa uuid[],
  wildlife_unmatched text[],
  coral_health text,
  elevation_m numeric,
  route_condition text,
  summit_visible boolean,
  diver_display text
)
security definer
set search_path to 'public'
language sql
as $$
  select
    r.id, r.site_id, s.name as site_name, s.kind as site_kind,
    r.created_at, r.obs_date,
    r.air_temp_c, r.water_temp_c, r.visibility_m,
    r.current_strength, r.wave_height_m, r.wave_period_s,
    r.weather,
    coalesce((
      select array_agg(sg.taxon_id order by sg.created_at)
      from public.almanac_sightings sg
      where sg.record_id = r.id and sg.taxon_id is not null
    ), array[]::uuid[]) as wildlife_taxa,
    coalesce((
      select array_agg(sg.raw_label order by sg.raw_label)
      from public.almanac_sightings sg
      where sg.record_id = r.id and sg.raw_label is not null
    ), array[]::text[]) as wildlife_unmatched,
    r.coral_health,
    r.elevation_m, r.route_condition, r.summit_visible,
    p.name as diver_display
  from public.almanac_records r
  join public.profiles p on p.id = r.diver_id
  join public.dive_sites s on s.id = r.site_id
  where r.status = 'approved'
    and r.obs_date between p_from and p_to
  order by r.obs_date desc, s.name, r.created_at desc;
$$;

revoke all on function public.almanac_records_in_range(date, date) from public, anon;
grant execute on function public.almanac_records_in_range(date, date) to authenticated, service_role;

create function public.almanac_pending_records()
returns table (
  id uuid,
  site_id uuid,
  site_name text,
  site_kind text,
  obs_date date,
  created_at timestamptz,
  air_temp_c numeric,
  water_temp_c numeric,
  visibility_m numeric,
  current_strength text,
  wave_height_m numeric,
  wave_period_s numeric,
  weather text,
  wildlife_taxa uuid[],
  wildlife_unmatched text[],
  coral_health text,
  elevation_m numeric,
  route_condition text,
  summit_visible boolean,
  diver_display text,
  unreviewed_taxa uuid[]
)
security definer
set search_path to 'public'
language plpgsql
as $$
begin
  if not exists (
    select 1 from public.profiles
    where profiles.id = auth.uid()
      and profiles.role in ('staff', 'admin')
  ) then
    raise exception 'staff or admin role required' using errcode = '42501';
  end if;

  return query
  select
    r.id, r.site_id, s.name as site_name, s.kind as site_kind,
    r.obs_date, r.created_at,
    r.air_temp_c, r.water_temp_c, r.visibility_m,
    r.current_strength, r.wave_height_m, r.wave_period_s,
    r.weather,
    coalesce((
      select array_agg(sg.taxon_id order by sg.created_at)
      from public.almanac_sightings sg
      where sg.record_id = r.id and sg.taxon_id is not null
    ), array[]::uuid[]) as wildlife_taxa,
    coalesce((
      select array_agg(sg.raw_label order by sg.raw_label)
      from public.almanac_sightings sg
      where sg.record_id = r.id and sg.raw_label is not null
    ), array[]::text[]) as wildlife_unmatched,
    r.coral_health,
    r.elevation_m, r.route_condition, r.summit_visible,
    p.name as diver_display,
    coalesce((
      select array_agg(t.id order by t.scientific_name)
      from public.almanac_sightings sg
      join public.taxa t on t.id = sg.taxon_id
      where sg.record_id = r.id and t.status = 'pending'
    ), array[]::uuid[]) as unreviewed_taxa
  from public.almanac_records r
  join public.profiles p on p.id = r.diver_id
  join public.dive_sites s on s.id = r.site_id
  where r.status = 'pending'
  order by r.created_at asc;
end;
$$;

revoke all on function public.almanac_pending_records() from public, anon;
grant execute on function public.almanac_pending_records() to authenticated, service_role;

create function public.submit_almanac_record(
  p_site_id uuid,
  p_obs_date date,
  p_air_temp_c numeric default null,
  p_water_temp_c numeric default null,
  p_visibility_m numeric default null,
  p_current_strength text default null,
  p_wave_height_m numeric default null,
  p_wave_period_s numeric default null,
  p_weather text default null,
  p_taxon_ids uuid[] default null,
  p_coral_health text default null,
  p_elevation_m numeric default null,
  p_route_condition text default null,
  p_summit_visible boolean default null
)
returns uuid
security definer
set search_path to 'public'
language plpgsql
as $$
declare
  v_record_id uuid;
  v_existing_status text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- A day of slack: the client sends a date in the shop's timezone and the
  -- database clock is UTC.
  if p_obs_date > current_date + 1 then
    raise exception 'almanac_obs_date_in_future' using errcode = '23514';
  end if;

  -- Every id has to name something this diver may file against: the approved
  -- catalog, or a proposal of their own still waiting on staff.
  if exists (
    select 1 from unnest(coalesce(p_taxon_ids, array[]::uuid[])) as u(id)
    where not exists (
      select 1
      from public.taxa t
      join public.taxa r on r.id = coalesce(t.accepted_id, t.id)
      where t.id = u.id
        and (r.status = 'approved' or (r.status = 'pending' and r.proposed_by = auth.uid()))
    )
  ) then
    raise exception 'almanac_taxon_not_selectable' using errcode = '23503';
  end if;

  select id, status into v_record_id, v_existing_status
    from public.almanac_records
    where site_id = p_site_id
      and obs_date = p_obs_date
      and diver_id = auth.uid();

  if v_record_id is not null and v_existing_status <> 'pending' then
    raise exception 'almanac_record_already_reviewed' using errcode = '23505';
  end if;

  if v_record_id is null then
    insert into public.almanac_records (
      diver_id, site_id, obs_date,
      air_temp_c, water_temp_c, visibility_m,
      current_strength, wave_height_m, wave_period_s,
      weather, coral_health,
      elevation_m, route_condition, summit_visible
    ) values (
      auth.uid(), p_site_id, p_obs_date,
      p_air_temp_c, p_water_temp_c, p_visibility_m,
      p_current_strength, p_wave_height_m, p_wave_period_s,
      p_weather, p_coral_health,
      p_elevation_m, p_route_condition, p_summit_visible
    ) returning id into v_record_id;
  else
    update public.almanac_records
      set air_temp_c = p_air_temp_c,
          water_temp_c = p_water_temp_c,
          visibility_m = p_visibility_m,
          current_strength = p_current_strength,
          wave_height_m = p_wave_height_m,
          wave_period_s = p_wave_period_s,
          weather = p_weather,
          coral_health = p_coral_health,
          elevation_m = p_elevation_m,
          route_condition = p_route_condition,
          summit_visible = p_summit_visible
      where id = v_record_id;
  end if;

  delete from public.almanac_sightings
    where record_id = v_record_id and taxon_id is not null;

  insert into public.almanac_sightings (record_id, taxon_id)
  select distinct v_record_id, coalesce(t.accepted_id, t.id)
    from unnest(coalesce(p_taxon_ids, array[]::uuid[])) as u(id)
    join public.taxa t on t.id = u.id;

  return v_record_id;
end;
$$;

revoke all on function public.submit_almanac_record(
  uuid, date, numeric, numeric, numeric, text, numeric, numeric,
  text, uuid[], text, numeric, text, boolean
) from public, anon;
grant execute on function public.submit_almanac_record(
  uuid, date, numeric, numeric, numeric, text, numeric, numeric,
  text, uuid[], text, numeric, text, boolean
) to authenticated, service_role;


-- ── Trash log functions ────────────────────────────────────────────────────

-- File or revise the caller's own trash log for one site and day. A revision
-- is allowed only while the log is pending: an approved reading is part of
-- what has been published.
create function public.submit_trash_log(
  p_site_id uuid,
  p_obs_date date,
  p_amount text default null,
  p_kinds text[] default null,
  p_piece_count integer default null,
  p_notes text default null
)
returns uuid
security definer
set search_path to 'public'
language plpgsql
as $$
declare
  v_log_id uuid;
  v_existing_status text;
  v_kinds text[];
  v_notes text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  if p_obs_date > current_date + 1 then
    raise exception 'trash_log_obs_date_in_future' using errcode = '23514';
  end if;

  -- An amount of "none" settles the kinds question on its own, so a stale
  -- selection left behind by a diver correcting their answer downwards is
  -- dropped rather than rejected, and so is a count above zero.
  v_kinds := coalesce(p_kinds, array[]::text[]);
  if p_amount = 'none' then
    v_kinds := array[]::text[];
  end if;
  v_notes := nullif(btrim(coalesce(p_notes, '')), '');

  select id, status into v_log_id, v_existing_status
    from public.trash_logs
    where site_id = p_site_id
      and obs_date = p_obs_date
      and diver_id = auth.uid();

  if v_log_id is not null and v_existing_status <> 'pending' then
    raise exception 'trash_log_already_reviewed' using errcode = '23505';
  end if;

  if v_log_id is null then
    insert into public.trash_logs (
      diver_id, site_id, obs_date, amount, kinds, piece_count, notes
    ) values (
      auth.uid(), p_site_id, p_obs_date, p_amount, v_kinds,
      case when p_amount = 'none' then null else p_piece_count end,
      v_notes
    ) returning id into v_log_id;
  else
    update public.trash_logs
      set amount = p_amount,
          kinds = v_kinds,
          piece_count = case when p_amount = 'none' then null else p_piece_count end,
          notes = v_notes
      where id = v_log_id;
  end if;

  return v_log_id;
end;
$$;

revoke all on function public.submit_trash_log(uuid, date, text, text[], integer, text) from public, anon;
grant execute on function public.submit_trash_log(uuid, date, text, text[], integer, text) to authenticated, service_role;

-- A diver takes back a log staff have not ruled on yet.
create function public.withdraw_trash_log(p_log_id uuid)
returns void
security definer
set search_path to 'public'
language plpgsql
as $$
declare
  v_diver_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select diver_id, status into v_diver_id, v_status
    from public.trash_logs
    where id = p_log_id;

  -- One answer for "no such log" and "not yours", so the error cannot be
  -- used to probe which ids exist.
  if v_diver_id is null or v_diver_id <> auth.uid() then
    raise exception 'trash_log_not_yours' using errcode = '42501';
  end if;

  if v_status <> 'pending' then
    raise exception 'trash_log_already_reviewed' using errcode = '23505';
  end if;

  delete from public.trash_logs where id = p_log_id;
end;
$$;

revoke all on function public.withdraw_trash_log(uuid) from public, anon;
grant execute on function public.withdraw_trash_log(uuid) to authenticated, service_role;

-- Staff/admin ruling on one log.
create function public.moderate_trash_log(
  p_log_id uuid,
  p_status text,
  p_staff_notes text default null
)
returns void
security definer
set search_path to 'public'
language plpgsql
as $$
begin
  if not exists (
    select 1 from public.profiles
    where profiles.id = auth.uid()
      and profiles.role in ('staff', 'admin')
  ) then
    raise exception 'staff or admin role required' using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'trash_log_status_must_be_approved_or_rejected' using errcode = '23514';
  end if;

  update public.trash_logs
    set status = p_status,
        staff_notes = p_staff_notes,
        approved_by = auth.uid(),
        approved_at = now()
    where id = p_log_id;

  if not found then
    raise exception 'trash_log_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.moderate_trash_log(uuid, text, text) from public, anon;
grant execute on function public.moderate_trash_log(uuid, text, text) to authenticated, service_role;

-- The approved logs for a window of days, with the site and the contributor's
-- display name joined on.
create function public.trash_logs_in_range(p_from date, p_to date)
returns table (
  id uuid,
  site_id uuid,
  site_name text,
  site_kind text,
  created_at timestamptz,
  obs_date date,
  amount text,
  kinds text[],
  piece_count integer,
  notes text,
  diver_display text
)
security definer
set search_path to 'public'
language sql
as $$
  select
    l.id, l.site_id, s.name as site_name, s.kind as site_kind,
    l.created_at, l.obs_date,
    l.amount, l.kinds, l.piece_count, l.notes,
    p.name as diver_display
  from public.trash_logs l
  join public.profiles p on p.id = l.diver_id
  join public.dive_sites s on s.id = l.site_id
  where l.status = 'approved'
    and l.obs_date between p_from and p_to
  order by l.obs_date desc, s.name, l.created_at desc;
$$;

revoke all on function public.trash_logs_in_range(date, date) from public, anon;
grant execute on function public.trash_logs_in_range(date, date) to authenticated, service_role;

-- The staff review queue, oldest first.
create function public.trash_pending_logs()
returns table (
  id uuid,
  site_id uuid,
  site_name text,
  site_kind text,
  obs_date date,
  created_at timestamptz,
  amount text,
  kinds text[],
  piece_count integer,
  notes text,
  diver_display text
)
security definer
set search_path to 'public'
language plpgsql
as $$
begin
  if not exists (
    select 1 from public.profiles
    where profiles.id = auth.uid()
      and profiles.role in ('staff', 'admin')
  ) then
    raise exception 'staff or admin role required' using errcode = '42501';
  end if;

  return query
  select
    l.id, l.site_id, s.name as site_name, s.kind as site_kind,
    l.obs_date, l.created_at,
    l.amount, l.kinds, l.piece_count, l.notes,
    p.name as diver_display
  from public.trash_logs l
  join public.profiles p on p.id = l.diver_id
  join public.dive_sites s on s.id = l.site_id
  where l.status = 'pending'
  order by l.created_at asc;
end;
$$;

revoke all on function public.trash_pending_logs() from public, anon;
grant execute on function public.trash_pending_logs() to authenticated, service_role;


-- ── Merging dive sites carries trash logs along ────────────────────────────
--
-- merge_dive_sites moves a duplicate's records onto the place it is kept as,
-- then deletes the duplicate. trash_logs.site_id is ON DELETE RESTRICT, so a
-- duplicate with any trash log would refuse the delete and roll the merge back.
-- Rebuilt as 20260827300000 defined it, with trash logs handled the way the
-- almanac's records are: a diver who logged both places on the same day keeps
-- the log already on the survivor (the unique key allows one), and the rest
-- move across.
create or replace function public.merge_dive_sites(p_keep uuid, p_merge uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_kept   public.dive_sites%rowtype;
  v_merged public.dive_sites%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin role required' using errcode = '42501';
  end if;
  if p_keep = p_merge then
    raise exception 'a place cannot be merged into itself' using errcode = '23514';
  end if;

  select * into v_kept from public.dive_sites where id = p_keep;
  if not found then raise exception 'place to keep not found' using errcode = 'no_data_found'; end if;
  select * into v_merged from public.dive_sites where id = p_merge;
  if not found then raise exception 'place to merge not found' using errcode = 'no_data_found'; end if;

  -- Every name the duplicate answered to becomes a name the survivor answers
  -- to, so the search that should have prevented this finds it next time.
  insert into public.dive_site_aliases (site_id, name, locale, created_by)
  select p_keep, n.name, n.locale, auth.uid()
    from public.dive_site_known_names() n
   where n.site_id = p_merge
     and public.dive_site_match_key(n.name) <> ''
  on conflict do nothing;

  -- Anything the survivor was missing and the duplicate had.
  update public.dive_sites
     set name_zh_tw = coalesce(name_zh_tw, v_merged.name_zh_tw),
         name_ja    = coalesce(name_ja,    v_merged.name_ja),
         region     = coalesce(region,     v_merged.region),
         latitude   = coalesce(latitude,   v_merged.latitude),
         longitude  = coalesce(longitude,  v_merged.longitude),
         updated_at = now()
   where id = p_keep;

  delete from public.almanac_records dup
   where dup.site_id = p_merge
     and exists (
       select 1 from public.almanac_records keep
        where keep.site_id  = p_keep
          and keep.obs_date = dup.obs_date
          and keep.diver_id = dup.diver_id
     );

  delete from public.trash_logs dup
   where dup.site_id = p_merge
     and exists (
       select 1 from public.trash_logs keep
        where keep.site_id  = p_keep
          and keep.obs_date = dup.obs_date
          and keep.diver_id = dup.diver_id
     );

  update public.almanac_records set site_id = p_keep where site_id = p_merge;
  update public.trash_logs      set site_id = p_keep where site_id = p_merge;
  update public.coral_surveys   set site_id = p_keep where site_id = p_merge;
  update public.events          set site_id = p_keep where site_id = p_merge;

  delete from public.dive_sites where id = p_merge;
end;
$$;

revoke all on function public.merge_dive_sites(uuid, uuid) from public, anon;
grant execute on function public.merge_dive_sites(uuid, uuid) to authenticated, service_role;
