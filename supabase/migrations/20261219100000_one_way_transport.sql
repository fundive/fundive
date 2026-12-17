-- Fundive — one-way rides: there only or back only, seated per leg
-- Copyright (C) 2026 Fundive contributors
--
-- This program is free software: you can redistribute it and/or modify it under
-- the terms of the GNU Affero General Public License as published by the Free
-- Software Foundation, either version 3 of the License, or (at your option) any
-- later version.
--
-- This program is distributed in the hope that it will be useful, but WITHOUT ANY
-- WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
-- PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
--
-- You should have received a copy of the GNU Affero General Public License along
-- with this program. If not, see <https://www.gnu.org/licenses/>.
--
-- SPDX-License-Identifier: AGPL-3.0-or-later

-- One-way rides (issue #22).
--
-- On a longer trip a diver may want the shop's van one way only: driven out and
-- home under their own steam, or the reverse. Divers asked for it again and
-- again during the 2026 season. Until now the ride question had two answers,
-- a round trip or none.
--
-- Three pieces:
--
--   events.one_way_transport  The admin offers it per event. Off by default,
--                             so a day dive keeps the plain yes/no question.
--   prices.transport_one_way  What a one-way ride costs on the tier. NULL
--                             means the same as the round trip; 0 means it is
--                             included in the price, like transport itself.
--   details.transport_leg     On the booking: 'out' (there only) or 'back'
--                             (back only). Absent means the round trip.
--                             details.transportation stays true for any ride,
--                             so everything that asks "does this diver ride?"
--                             keeps its answer.
--
-- And the seat count goes per leg. Someone riding out only and someone riding
-- back only can share one seat, so a run's claimed seats are the busier of its
-- two legs, not the sum of every rider.

alter table public.events
  add column one_way_transport boolean not null default false;

comment on column public.events.one_way_transport is
  'True when divers may book a one-way ride (there only, or back only) as well as the round trip. Only meaningful with has_transport. Set in the vehicle section of the admin event form.';

alter table public.prices
  add column transport_one_way bigint
    check (transport_one_way is null or transport_one_way >= 0);

comment on column public.prices.transport_one_way is
  'One-way transport price for the tier, in the shop currency, on events that offer one-way rides. NULL means the same as transport (the round trip).';

-- NOT NULL, as with has_transport (20260821000000): create_events_with_relations
-- builds rows with jsonb_populate_record, where a key the payload omits lands
-- as NULL, so a payload that forgets this fails loudly instead of writing a
-- NULL nothing branches on. src/lib/event-series.ts sends it on every row.

-- The seat tally, now per leg. claimed_out counts riders going out (round trip
-- or there only); claimed_back, riders coming back (round trip or back only).
-- `claimed` stays, as the busier leg, so every caller that only reads it keeps
-- working and reads the right number: the seats a run must have.
--
-- A run can span several ride days, and each leg is judged on its own worst
-- day: claimed_out is set so that capacity - claimed_out is the fewest seats
-- free on the way out across the run's days, and the same for the way back.
-- Without one-way rides both legs match and this is the old figure exactly.
-- Like the round trip before it, a one-way rider holds their leg on every ride
-- day of the run: the Logistics board lists a multi-day trip on its first day
-- only, and plans every rider there.
--
-- The return type changes, so both functions are dropped and recreated. The
-- waitlist trigger function calls the tally by name at run time, so it needs
-- no drop; it is replaced below to decide per leg.
drop function public.event_ride_seats(uuid);
drop function public.event_ride_tally(uuid, uuid);

create function public.event_ride_tally(p_event_id uuid, p_exclude_user uuid)
  returns table(seats integer, staff integer, capacity integer, claimed integer,
                claimed_out integer, claimed_back integer)
  language sql
  security definer
  set search_path to 'public'
  as $$
  with my_groups as (
    select g.ride_day, g.group_id
    from public.event_ride_groups g
    where g.event_id = p_event_id
      -- Only days the event actually runs on; see 20260724000000.
      and exists (
        select 1 from public.events e
        where e.id = g.event_id
          and (
            (e.course_days is not null and g.ride_day = any(e.course_days))
            or (e.start_date is not null
                and g.ride_day between e.start_date and coalesce(e.end_date, e.start_date))
          )
      )
  ),
  runs as (
    select mg.ride_day, peer.event_id
    from my_groups mg
    join public.event_ride_groups peer
      on peer.ride_day = mg.ride_day and peer.group_id = mg.group_id
    union
    select null::date, p_event_id
    where not exists (select 1 from my_groups)
  ),
  run_days as (select distinct ride_day from runs),
  riders as (
    -- Every live ride on the run, with the legs it takes.
    select r.ride_day, b.user_id,
           coalesce(b.details->>'transport_leg', '') <> 'back' as goes_out,
           coalesce(b.details->>'transport_leg', '') <> 'out'  as comes_back
    from public.bookings b
    join runs r on r.event_id = b.event_id
    where b.status <> 'cancelled'
      and (b.details->>'transportation') = 'true'
      and (p_exclude_user is null or b.user_id <> p_exclude_user)
  ),
  tally as (
    select
      rd.ride_day,
      coalesce((
        select sum(v.passenger_seats)::int
        from (
          select distinct ev.vehicle_id
          from public.event_vehicles ev
          join runs r on r.event_id = ev.event_id
                     and r.ride_day is not distinct from rd.ride_day
        ) c
        join public.vehicles v on v.id = c.vehicle_id
      ), 0) as seats,
      coalesce((
        select count(distinct d.assignee_id)::int
        from public.duties d
        join runs r on r.event_id = d.event_id
                   and r.ride_day is not distinct from rd.ride_day
        where rd.ride_day is null
           or (d.start_date <= rd.ride_day
               and (d.end_date is null or d.end_date >= rd.ride_day))
      ), 0) as staff,
      coalesce((
        select count(distinct x.user_id)::int from riders x
        where x.ride_day is not distinct from rd.ride_day and x.goes_out
      ), 0) as claimed_out,
      coalesce((
        select count(distinct x.user_id)::int from riders x
        where x.ride_day is not distinct from rd.ride_day and x.comes_back
      ), 0) as claimed_back
    from run_days rd
  ),
  free as (
    select min(greatest(0, t.seats - t.staff) - t.claimed_out)  as free_out,
           min(greatest(0, t.seats - t.staff) - t.claimed_back) as free_back
    from tally t
  ),
  tightest as (
    select t.seats, t.staff, greatest(0, t.seats - t.staff) as capacity
    from tally t
    order by (greatest(0, t.seats - t.staff) - greatest(t.claimed_out, t.claimed_back)) asc,
             greatest(0, t.seats - t.staff) asc
    limit 1
  )
  select k.seats, k.staff, k.capacity,
         greatest(k.capacity - f.free_out, k.capacity - f.free_back) as claimed,
         k.capacity - f.free_out  as claimed_out,
         k.capacity - f.free_back as claimed_back
  from tightest k cross join free f;
$$;

alter function public.event_ride_tally(uuid, uuid) owner to postgres;
revoke all on function public.event_ride_tally(uuid, uuid) from public, anon, authenticated;
grant execute on function public.event_ride_tally(uuid, uuid) to service_role;

create function public.event_ride_seats(p_event_id uuid)
  returns table(seats integer, staff integer, capacity integer, claimed integer,
                claimed_out integer, claimed_back integer)
  language sql
  security definer
  set search_path to 'public'
  as $$
  select * from public.event_ride_tally(p_event_id, null);
$$;

alter function public.event_ride_seats(uuid) owner to postgres;
revoke all on function public.event_ride_seats(uuid) from public, anon;
grant execute on function public.event_ride_seats(uuid) to authenticated, service_role;

-- The ride waitlist, per leg. A booking is waitlisted when a leg it rides has
-- no free seat left, unless the diver already holds that leg elsewhere on the
-- run. A transport_leg that is not 'out' or 'back' is dropped here, and so is
-- a new one on an event that does not offer one-way rides: the booking is a
-- round trip. A leg the booking already had stays, so turning one-way rides
-- off leaves the bookings made under it as they were booked and billed.
create or replace function public.bookings_set_ride_waitlist() returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
  as $$
declare
  v_leg            text;
  v_capacity       int;
  v_free_out_all   int;
  v_free_back_all  int;
  v_free_out_other int;
  v_free_back_other int;
  v_full_out       boolean;
  v_full_back      boolean;
begin
  -- No ride requested → neither the flag nor a leg means anything. Strip them
  -- so a stray `true` can't notify admins about a ride nobody asked for.
  if coalesce(new.details->>'transportation', '') <> 'true' then
    new.details := (coalesce(new.details, '{}'::jsonb)) - 'ride_waitlisted' - 'transport_leg';
    return new;
  end if;

  v_leg := new.details->>'transport_leg';
  -- A booking riding one way cannot move to an event that offers only the
  -- round trip: dropping the leg would seat it both ways while its frozen
  -- charges still bill one. booking_transfer_targets leaves such events out;
  -- this catches a move made any other way.
  if tg_op = 'UPDATE' and old.event_id is distinct from new.event_id
     and new.event_id is not null
     and new.details->>'transportation' = 'true'
     and v_leg in ('out', 'back')
     and not exists (select 1 from public.events e
                     where e.id = new.event_id and e.one_way_transport) then
    raise exception 'this booking rides one way, and that event offers only the round trip';
  end if;
  if v_leg is not null and (
       v_leg not in ('out', 'back')
       or new.event_id is null
       or (not exists (select 1 from public.events e
                       where e.id = new.event_id and e.one_way_transport)
           and not (tg_op = 'UPDATE'
                    and old.event_id is not distinct from new.event_id
                    and old.details->>'transportation' is not distinct from 'true'
                    and old.details->>'transport_leg' is not distinct from v_leg))
     ) then
    new.details := new.details - 'transport_leg';
    v_leg := null;
  end if;

  if new.event_id is null then
    new.details := jsonb_set(new.details, '{ride_waitlisted}', 'false'::jsonb);
    return new;
  end if;

  -- Free seats per leg, on that leg's worst day: without this diver's own
  -- claims, and with them.
  select t.capacity, t.capacity - t.claimed_out, t.capacity - t.claimed_back
    into v_capacity, v_free_out_other, v_free_back_other
  from public.event_ride_tally(new.event_id, new.user_id) t;
  select t.capacity - t.claimed_out, t.capacity - t.claimed_back
    into v_free_out_all, v_free_back_all
  from public.event_ride_tally(new.event_id, null) t;

  -- No rideable seat on the run at all means ride capacity has not been set up
  -- yet, not that the ride is full; see 20260724010000 and canRequestRide.
  if coalesce(v_capacity, 0) <= 0 then
    new.details := jsonb_set(new.details, '{ride_waitlisted}', 'false'::jsonb);
    return new;
  end if;

  -- Per leg, as before: a diver already holding the leg elsewhere on the run
  -- keeps it (their own claim leaves fewer seats free than the others'
  -- alone do); otherwise it comes down to whether the others have left a
  -- seat on that leg. Free seats, not claims, are compared: each is the
  -- leg's worst day in its own call, so two calls agree on what they count.
  v_full_out := not (v_free_out_all < v_free_out_other)
                and v_free_out_other <= 0;
  v_full_back := not (v_free_back_all < v_free_back_other)
                 and v_free_back_other <= 0;

  new.details := jsonb_set(
    new.details, '{ride_waitlisted}',
    to_jsonb(case v_leg
      when 'out'  then v_full_out
      when 'back' then v_full_back
      else v_full_out or v_full_back
    end)
  );
  return new;
end;
$$;

alter function public.bookings_set_ride_waitlist() owner to postgres;

-- The events a booking can move to (20261203100000), now also leaving out,
-- for a booking that rides one way, an event that offers only the round trip.
-- bookings_set_ride_waitlist refuses that move too.
create or replace function public.booking_transfer_targets(p_booking uuid)
  returns table (
    id         uuid,
    kind       text,
    title      text,
    first_day  date,
    last_day   date,
    start_time time,
    full       boolean
  )
  language plpgsql
  stable
  security definer
  set search_path to 'public'
as $$
declare
  v_booking public.bookings;
  v_source  public.events;
  v_one_way boolean;
begin
  if not public.is_admin() then
    raise exception 'only an admin can move a booking';
  end if;
  select * into v_booking from public.bookings where bookings.id = p_booking;
  if not found then
    return;
  end if;
  select * into v_source from public.events where events.id = v_booking.event_id;
  v_one_way := v_booking.details->>'transportation' = 'true'
               and coalesce(v_booking.details->>'transport_leg', '') in ('out', 'back');

  return query
    select e.id, e.kind::text, coalesce(e.display_title, e.admin_title),
           public.event_first_day(e),
           case when e.kind = 'course'
                then (select max(d) from unnest(e.course_days) d)
                else coalesce(e.end_date, e.start_date) end,
           e.start_time,
           coalesce(public.event_is_full(e.id), false)
      from public.events e
     where e.id <> v_source.id
       and e.cancelled_at is null
       and public.events_like_for_like(v_source, e)
       and (e.one_way_transport or not coalesce(v_one_way, false))
       and public.event_first_day(e) >= (now() at time zone public.shop_timezone())::date
       and not exists (
         select 1 from public.bookings o
          where o.user_id = v_booking.user_id
            and o.event_id = e.id
            and o.status <> 'cancelled'
       )
     order by public.event_first_day(e), e.start_time nulls first, e.id;
end;
$$;
alter function public.booking_transfer_targets(uuid) owner to postgres;
revoke all on function public.booking_transfer_targets(uuid) from public, anon;
grant execute on function public.booking_transfer_targets(uuid) to authenticated;
