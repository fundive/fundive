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
  )
  select t.seats, t.staff, greatest(0, t.seats - t.staff) as capacity,
         greatest(t.claimed_out, t.claimed_back) as claimed,
         t.claimed_out, t.claimed_back
  from tally t
  order by (greatest(0, t.seats - t.staff) - greatest(t.claimed_out, t.claimed_back)) asc,
           greatest(0, t.seats - t.staff) asc
  limit 1;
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
-- run. A transport_leg on a booking whose event does not offer one-way rides,
-- or that is not 'out' or 'back', is dropped here: the booking is a round trip.
create or replace function public.bookings_set_ride_waitlist() returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
  as $$
declare
  v_leg       text;
  v_capacity  int;
  v_out_all   int;
  v_back_all  int;
  v_out_other int;
  v_back_other int;
  v_full_out  boolean;
  v_full_back boolean;
begin
  -- No ride requested → neither the flag nor a leg means anything. Strip them
  -- so a stray `true` can't notify admins about a ride nobody asked for.
  if coalesce(new.details->>'transportation', '') <> 'true' then
    new.details := (coalesce(new.details, '{}'::jsonb)) - 'ride_waitlisted' - 'transport_leg';
    return new;
  end if;

  v_leg := new.details->>'transport_leg';
  if v_leg is not null and (
       v_leg not in ('out', 'back')
       or new.event_id is null
       or not exists (select 1 from public.events e
                      where e.id = new.event_id and e.one_way_transport)
     ) then
    new.details := new.details - 'transport_leg';
    v_leg := null;
  end if;

  if new.event_id is null then
    new.details := jsonb_set(new.details, '{ride_waitlisted}', 'false'::jsonb);
    return new;
  end if;

  select t.capacity, t.claimed_out, t.claimed_back
    into v_capacity, v_out_other, v_back_other
  from public.event_ride_tally(new.event_id, new.user_id) t;
  select t.claimed_out, t.claimed_back into v_out_all, v_back_all
  from public.event_ride_tally(new.event_id, null) t;

  -- No rideable seat on the run at all means ride capacity has not been set up
  -- yet, not that the ride is full; see 20260724010000 and canRequestRide.
  if coalesce(v_capacity, 0) <= 0 then
    new.details := jsonb_set(new.details, '{ride_waitlisted}', 'false'::jsonb);
    return new;
  end if;

  -- Per leg, as before: a diver already holding the leg elsewhere on the run
  -- keeps it (the two tallies differ by their own claim); otherwise it comes
  -- down to whether the others have left a seat on that leg.
  v_full_out := coalesce(v_out_all, 0) <= coalesce(v_out_other, 0)
                and v_capacity - coalesce(v_out_other, 0) <= 0;
  v_full_back := coalesce(v_back_all, 0) <= coalesce(v_back_other, 0)
                 and v_capacity - coalesce(v_back_other, 0) <= 0;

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
