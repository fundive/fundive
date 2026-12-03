-- Fundive — move a booking to a like-for-like event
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

-- Move a booking to a like-for-like event.
--
-- A diver booked on Saturday's boat dive asks for Sunday's instead; a student
-- moves from this month's Open Water to next month's. Until now the shop's only
-- path was to cancel and re-register, which issues a cancellation credit,
-- forgets the payments, and starts the money over on a new booking. An admin
-- can now move the booking itself: the row keeps its id, so payments, credits,
-- amendments, discounts, notes and its audit trail all come along unchanged.
--
-- That only holds when the money is still right on the other event, so the
-- events must be "like-for-like" (events_like_for_like below): the same kind,
-- the same course for a course, and the same settings the booking's charges
-- were built from — price tier, dive days, gear included, transport offered.
--
-- The move itself is a plain UPDATE of bookings.event_id, which admins could
-- already make. What was missing is everything an event change should set off,
-- and that now lives in the triggers so every path that moves a booking gets
-- it, not only the RPC:
--
--   * both events' capacity-suffixed display titles refresh
--     (trg_bookings_refresh_title only refreshed on a status change);
--   * the seat left behind goes to the old event's waitlist, and any pending
--     waitlist offer for the old event expires (handle_booking_cancellation,
--     which only knew about cancellations);
--   * the ride seat is re-judged against the new event's vans
--     (trg_bookings_set_ride_waitlist only re-ran on a details change);
--   * packing ticks for the old event's days are cleared.
--
-- transfer_booking() adds the rules a move must meet and decides the status
-- the booking lands in: onto a full event it joins the waitlist, the same rule
-- a new registration meets (event_is_full, now shared with
-- set_waitlisted_when_event_full).

-- ---------------------------------------------------------------------------
-- Shared rules
-- ---------------------------------------------------------------------------

-- Whether a new arrival on this event would be waitlisted: the admin's
-- "fully booked" switch, or confirmed bookings at capacity. Only confirmed
-- bookings take a seat, as everywhere else (event_confirmed_count_one).
create or replace function public.event_is_full(p_event_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path to 'public'
as $$
  select coalesce(e.fully_booked, false)
      or (e.capacity is not null and public.event_confirmed_count_one(e.id) >= e.capacity)
    from public.events e
   where e.id = p_event_id;
$$;
alter function public.event_is_full(uuid) owner to postgres;
revoke all on function public.event_is_full(uuid) from public, anon;
grant execute on function public.event_is_full(uuid) to authenticated, service_role;

-- The insert-time waitlisting, now reading the shared rule.
create or replace function public.set_waitlisted_when_event_full()
  returns trigger
  language plpgsql
as $$
begin
  if new.status = 'pending' and new.event_id is not null
     and coalesce(public.event_is_full(new.event_id), false) then
    new.status := 'waitlisted';
  end if;
  return new;
end;
$$;

-- The first day an event runs: a course's earliest course day, otherwise the
-- start of its date envelope.
create or replace function public.event_first_day(e public.events)
  returns date
  language sql
  immutable
as $$
  select case when e.kind = 'course'
              then (select min(d) from unnest(e.course_days) d)
              else e.start_date end;
$$;
alter function public.event_first_day(public.events) owner to postgres;
revoke all on function public.event_first_day(public.events) from public, anon;
grant execute on function public.event_first_day(public.events) to authenticated, service_role;

-- Whether a booking made on `a` can move to `b` with its money unchanged.
-- Every column compared here feeds what the booking was charged: the price
-- tier (base, deposit, transport), the dive days (gear rental is per day),
-- whether gear comes with the event, and whether a ride was on offer. A course
-- must also be the same course; for a course admin_title is its category
-- (AppEvent.course_category), picked from the shop's list.
create or replace function public.events_like_for_like(a public.events, b public.events)
  returns boolean
  language sql
  immutable
as $$
  select a.kind = b.kind
     and (a.kind <> 'course'
          or lower(btrim(coalesce(a.admin_title, ''))) = lower(btrim(coalesce(b.admin_title, ''))))
     and a.price          is not distinct from b.price
     and a.dive_days      is not distinct from b.dive_days
     and a.gear_included  =  b.gear_included
     and a.has_transport  =  b.has_transport;
$$;
alter function public.events_like_for_like(public.events, public.events) owner to postgres;
revoke all on function public.events_like_for_like(public.events, public.events) from public, anon;
grant execute on function public.events_like_for_like(public.events, public.events) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- What an event change sets off
-- ---------------------------------------------------------------------------

-- Refresh both events' titles when a booking moves, as well as on a status
-- change.
create or replace function public.trg_bookings_refresh_event_title()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $$
begin
  if TG_OP = 'INSERT' then
    perform public.refresh_event_display_title(new.event_id);
  elsif TG_OP = 'UPDATE' then
    if new.event_id is distinct from old.event_id then
      perform public.refresh_event_display_title(old.event_id);
      perform public.refresh_event_display_title(new.event_id);
    elsif new.status is distinct from old.status then
      perform public.refresh_event_display_title(new.event_id);
    end if;
  elsif TG_OP = 'DELETE' then
    perform public.refresh_event_display_title(old.event_id);
  end if;
  return null;
end;
$$;

-- A booking leaves its event when it is cancelled or moved to another one.
-- Either way a pending waitlist offer it held for that event is void, and the
-- seat goes to the next person on that event's waitlist: the seat it occupied
-- if it was pending or confirmed, or the seat its offer was holding open. (That
-- second case used to strand the seat: a diver who cancelled while holding an
-- offer left it unoffered until another booking freed one.) A move also clears
-- the packing ticks, which were for the old event's days.
create or replace function public.handle_booking_cancellation()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  v_cancelled boolean := new.status = 'cancelled' and old.status is distinct from 'cancelled';
  v_moved     boolean := new.event_id is distinct from old.event_id;
  v_offers    int;
begin
  if not (v_cancelled or v_moved) then
    return new;
  end if;
  update public.waitlist_offers set status = 'expired'
   where booking_id = new.id and status = 'pending';
  get diagnostics v_offers = row_count;
  if old.status in ('pending', 'confirmed') or v_offers > 0 then
    perform public.offer_next_waitlist_spot(old.event_id);
  end if;
  if v_moved then
    delete from public.packed_pieces where booking_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_bookings_cancellation_offer_next on public.bookings;
create trigger trg_bookings_cancellation_offer_next
  after update of status, event_id on public.bookings
  for each row execute function public.handle_booking_cancellation();

-- Re-judge the ride seat when a booking moves: the new event has its own vans.
drop trigger if exists trg_bookings_set_ride_waitlist on public.bookings;
create trigger trg_bookings_set_ride_waitlist
  before insert or update of details, event_id on public.bookings
  for each row execute function public.bookings_set_ride_waitlist();

-- ---------------------------------------------------------------------------
-- The admin entry points
-- ---------------------------------------------------------------------------

-- The events a booking can move to, soonest first: like-for-like, not
-- cancelled, not yet started (by the shop's calendar), and not one the diver
-- is already booked on. `full` says the booking would land on the waitlist.
drop function if exists public.booking_transfer_targets(uuid);
create function public.booking_transfer_targets(p_booking uuid)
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
begin
  if not public.is_admin() then
    raise exception 'only an admin can move a booking';
  end if;
  select * into v_booking from public.bookings where bookings.id = p_booking;
  if not found then
    return;
  end if;
  select * into v_source from public.events where events.id = v_booking.event_id;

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

-- Move a booking to another event. Returns the status it landed in.
--
-- Status: onto a full event the booking joins the waitlist, whatever it was.
-- Onto an event with room, a waitlisted booking becomes pending (as accepting a
-- waitlist offer does) and a pending or confirmed one keeps its status.
--
-- attend_days is cleared: it lists days of the old course. A booking in a
-- course-continuation pair is refused, because the pair's days and money are
-- tied to both events; the admin unpicks the continuation first.
create or replace function public.transfer_booking(p_booking uuid, p_event_id uuid)
  returns text
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  v_booking public.bookings;
  v_source  public.events;
  v_target  public.events;
  v_status  text;
begin
  if not public.is_admin() then
    raise exception 'only an admin can move a booking';
  end if;

  select * into v_booking from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'that booking no longer exists';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'a cancelled booking cannot be moved';
  end if;
  if v_booking.continues_booking_id is not null
     or exists (select 1 from public.bookings c where c.continues_booking_id = p_booking) then
    raise exception 'this booking is part of a course continued on another course, so it cannot be moved';
  end if;

  select * into v_source from public.events where id = v_booking.event_id;
  select * into v_target from public.events where id = p_event_id for update;
  if not found then
    raise exception 'the event to move to no longer exists';
  end if;
  if v_target.id = v_source.id then
    raise exception 'the booking is already on that event';
  end if;
  if v_target.cancelled_at is not null then
    raise exception 'that event is cancelled';
  end if;
  if public.event_first_day(v_target) < (now() at time zone public.shop_timezone())::date then
    raise exception 'that event has already started';
  end if;
  if not public.events_like_for_like(v_source, v_target) then
    raise exception 'a booking can only move to the same kind of event at the same price';
  end if;
  if exists (
    select 1 from public.bookings
     where user_id = v_booking.user_id
       and event_id = p_event_id
       and status <> 'cancelled'
  ) then
    raise exception 'this diver is already booked on that event';
  end if;

  v_status := case
    when coalesce(public.event_is_full(p_event_id), false) then 'waitlisted'
    when v_booking.status = 'waitlisted' then 'pending'
    else v_booking.status
  end;

  update public.bookings
     set event_id    = p_event_id,
         status      = v_status,
         attend_days = null
   where id = p_booking;

  return v_status;
end;
$$;
alter function public.transfer_booking(uuid, uuid) owner to postgres;
revoke all on function public.transfer_booking(uuid, uuid) from public, anon;
grant execute on function public.transfer_booking(uuid, uuid) to authenticated;
