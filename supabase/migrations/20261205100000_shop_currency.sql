-- Fundive — the shop's currency, not a hard-coded TWD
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

-- Each shop sets its currency in fundive.config.ts (`locale.currency`), or in
-- Manage → Shop profile. The database still wrote TWD in five places:
--
--   1. Column defaults. payments, credits, packages, package_tiers and
--      scheduled_trips defaulted `currency` to 'TWD'. The app recorded single
--      payments without a currency, so a shop configured in USD got TWD
--      payment rows, and the credits returned on cancellation copied them.
--      The defaults go. The columns stay NOT NULL, so a write that names no
--      currency now fails instead of being recorded in the wrong one. The app
--      now names one on every write.
--   2. record_group_payment took the column default for a booking's first
--      payment. It now takes `p_currency`, which the app passes.
--   3. The cancellation and restore triggers fell back to 'TWD' when a booking
--      had no money rows.
--
-- One rule replaces all of them: a booking's money stays in one currency.
-- money_row_currency() runs before every payment and credit is inserted. A row
-- tied to a booking takes the currency of that booking's first money row. A
-- booking's first row, or a row tied to no booking, keeps the currency its
-- writer named, else the shop profile's. With none of these the insert fails.
--
-- Existing rows keep the currency they were recorded in.

-- The currency an admin set in Manage → Shop profile, or null when the shop
-- has left it to fundive.config.ts. The database cannot read the config file,
-- so writes from the app pass the currency themselves; this is the fallback
-- for a row that names none.
create or replace function public.shop_currency()
returns text
language sql
stable
set search_path = public
as $$
  select nullif(btrim(currency), '') from public.shop_profile where singleton
$$;

revoke all on function public.shop_currency() from public, anon, authenticated;
grant execute on function public.shop_currency() to service_role;

-- The currency of a booking's first payment or credit: what all of its money
-- is denominated in. Null for a booking with no money rows yet.
create or replace function public.booking_currency(p_booking uuid)
returns text
language sql
stable
set search_path = public
as $$
  select currency from (
    select currency, created_at from public.payments where booking_id = p_booking
    union all
    select currency, created_at from public.credits  where booking_id = p_booking
  ) money order by created_at asc limit 1
$$;

revoke all on function public.booking_currency(uuid) from public, anon, authenticated;
grant execute on function public.booking_currency(uuid) to service_role;

-- SECURITY DEFINER so the lookup sees every row of the booking's money, not
-- only those the writer may read.
create or replace function public.money_row_currency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.currency := coalesce(
    case when new.booking_id is not null then public.booking_currency(new.booking_id) end,
    nullif(btrim(new.currency), ''),
    public.shop_currency());
  if new.currency is null then
    raise exception 'no currency for this % row: name one, or set it in Manage → Shop profile', tg_table_name
      using errcode = '22023';
  end if;
  return new;
end
$$;

revoke all on function public.money_row_currency() from public, anon, authenticated;

create or replace trigger payments_currency before insert on public.payments
  for each row execute function public.money_row_currency();
create or replace trigger credits_currency before insert on public.credits
  for each row execute function public.money_row_currency();

alter table public.payments        alter column currency drop default;
alter table public.credits         alter column currency drop default;
alter table public.packages        alter column currency drop default;
alter table public.package_tiers   alter column currency drop default;
alter table public.scheduled_trips alter column currency drop default;

-- Cancellation credits: fall back to the shop profile's currency, not 'TWD'.
CREATE OR REPLACE FUNCTION public.bookings_credit_on_cancel()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_net_paid  numeric;
  v_account   numeric;
  v_amount    numeric;
  v_currency  text;
  v_title     text;
  v_in_time   boolean;
  v_reason    text;
  v_dep_ok    boolean;
  v_owed      numeric;
  v_keep      numeric := 0;
  v_payer     uuid;
  v_own       numeric;
  v_evt_off   timestamptz;
  v_source    text;
begin
  if new.user_id is null then
    return new;
  end if;

  -- Only a credit that already RETURNED this booking's money blocks a second
  -- return. A goodwill credit or a carry-forward row tied to the booking is
  -- unrelated money and must not suppress the refund.
  if exists (
    select 1 from public.credits
     where booking_id = new.id
       and source in ('event_cancellation', 'booking_cancellation_return')
  ) then
    return new;
  end if;

  select coalesce(sum(case when status = 'refunded' then -amount else amount end), 0)
    into v_net_paid
    from public.payments
   where booking_id = new.id
     and status in ('paid', 'refunded');
  v_currency := public.booking_currency(new.id);

  select coalesce(sum(case when status = 'refunded' then -amount else amount end), 0)
    into v_account
    from public.payments
   where booking_id = new.id
     and method = 'account_credit'
     and status in ('paid', 'refunded');

  select public.cancellation_in_time(new.refund_requested_at, e.cancel_date),
         coalesce(e.display_title, e.admin_title, e.calendar_title),
         coalesce(p.deposit_refundable, true),
         e.cancelled_at
    into v_in_time, v_title, v_dep_ok, v_evt_off
    from public.events e
    left join public.cancellation_policies p on p.id = e.cancel_policy
   where e.id = new.event_id;

  -- The shop called it off: everything back, no timeliness test, no deposit
  -- withheld. Nothing the diver did is in question.
  if v_evt_off is not null then
    v_in_time := true;
    v_dep_ok  := true;
  end if;

  v_source := case when v_evt_off is not null
                   then 'event_cancellation'
                   else 'booking_cancellation_return' end;

  if not coalesce(v_dep_ok, true) then
    v_owed := coalesce((new.details ->> 'total')::numeric, 0)
            + coalesce((select sum(amount) from public.booking_amendments
                        where booking_id = new.id), 0);
    v_keep := greatest(least(
      coalesce((new.details ->> 'deposit')::numeric, 0), v_owed, v_net_paid), 0);
  end if;

  -- In time: everything they paid, by whatever method. Late or unasked: only
  -- the account credit, which is internal and the one thing the app can move
  -- on its own. Never more than was actually paid, and never the deposit the
  -- shop has already spent.
  v_amount := least(
    case when coalesce(v_in_time, false) then v_net_paid else v_account end,
    v_net_paid - v_keep);

  -- The deposit is the whole of what stays behind, so no human has a decision
  -- left to make on this booking.
  if v_keep > 0 and v_net_paid - greatest(v_amount, 0) = v_keep then
    update public.bookings
       set cancellation_settled_at   = now(),
           cancellation_settled_note = 'Non-refundable deposit kept under the event''s cancellation policy: '
                                       || to_char(v_keep, 'FM999999990.00')
                                       || coalesce(' ' || v_currency, '')
     where id = new.id;
  end if;

  if v_amount <= 0 then
    return new;
  end if;

  v_reason := case
                when v_evt_off is not null
                  then 'Refund credit for cancelled event'
                when coalesce(v_in_time, false)
                  then 'Refund credit for cancellation within the cancel-by date'
                else 'Account credit returned for cancelled booking'
              end
              || coalesce(': ' || v_title, '')
              || case when v_keep > 0 then ' (non-refundable deposit withheld)' else '' end;

  v_payer := coalesce(new.payer_id, new.user_id);

  if v_payer = new.user_id then
    insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
    values (new.user_id, new.id, v_amount, v_currency,
            v_reason, 'open', auth.uid(), v_source);
    return new;
  end if;

  v_own := least(v_amount, greatest(v_account, 0));

  if v_own > 0 then
    insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
    values (new.user_id, new.id, v_own, v_currency,
            v_reason || ' (store credit returned to the diver who spent it)',
            'open', auth.uid(), v_source);
  end if;

  if v_amount - v_own > 0 then
    insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
    values (v_payer, new.id, v_amount - v_own, v_currency,
            v_reason || ' (returned to the lead booker who paid)',
            'open', auth.uid(), v_source);
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reclaim_returned_credit(p_booking_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user      uuid;
  v_returned  numeric;
  v_reclaim   numeric;
  v_take      numeric;
  v_spent     numeric;
  v_currency  text;
  c           record;
begin
  select user_id into v_user from public.bookings where id = p_booking_id;
  if v_user is null then
    return 0;
  end if;

  -- What this booking's cancellation handed back and has not been reclaimed
  -- yet. A partial spend settles the original row in full and carries the
  -- remainder into a 'carry_forward' child, so summing the original source
  -- stays stable across spends.
  select coalesce(sum(amount), 0) into v_returned
    from public.credits
   where booking_id = p_booking_id
     and source = 'booking_cancellation_return';

  if v_returned <= 0 then
    return 0;
  end if;

  -- Reclaim from what is still open on this booking, oldest first. A
  -- carry_forward row tied to this booking is the unspent tail of that same
  -- refund, so it counts too.
  v_reclaim := v_returned;
  for c in
    select id, amount, currency, reason, created_by, booking_id
      from public.credits
     where booking_id = p_booking_id
       and status = 'open'
       and source in ('booking_cancellation_return', 'carry_forward')
     order by created_at asc, id asc
  loop
    exit when v_reclaim <= 0;
    v_take := least(c.amount, v_reclaim);

    if v_take >= c.amount then
      update public.credits
         set status       = 'settled',
             source       = 'return_reclaimed',
             settled_at   = now(),
             settled_note = 'Booking restored; credit re-applied to booking ' || p_booking_id
       where id = c.id;
    else
      -- Only part of this row belongs to the refund being reclaimed. Settle it
      -- and hand the rest straight back, so unrelated credit is never consumed.
      update public.credits
         set status       = 'settled',
             source       = 'return_reclaimed',
             settled_at   = now(),
             settled_note = 'Booking restored; ' || c.currency || ' ' || v_take
                            || ' re-applied to booking ' || p_booking_id
                            || '; ' || c.currency || ' ' || (c.amount - v_take)
                            || ' carried forward'
       where id = c.id;

      insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
      values (v_user, c.booking_id, c.amount - v_take, c.currency, c.reason, 'open', c.created_by, 'carry_forward');
    end if;

    v_reclaim := v_reclaim - v_take;
  end loop;

  -- Anything we could not reclaim was already spent on another booking. That
  -- money is gone from this one, so its account-credit payment no longer backs
  -- it in full.
  v_spent := v_reclaim;
  if v_spent > 0 then
    v_currency := public.booking_currency(p_booking_id);

    insert into public.payments (user_id, booking_id, amount, currency, status, method, note, recorded_by)
    values (
      v_user, p_booking_id, v_spent, v_currency,
      'refunded', 'account_credit',
      'Returned credit already spent elsewhere before this booking was restored',
      auth.uid()
    );
  end if;

  -- Retire the refund itself, including rows already settled by a spend. Left
  -- as 'booking_cancellation_return' they would still read as "this booking's
  -- money is given back", which would both suppress the next cancellation's
  -- refund and make the next restore reclaim the same money again.
  update public.credits
     set source = 'return_reclaimed'
   where booking_id = p_booking_id
     and source = 'booking_cancellation_return';

  return v_returned;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bookings_reclaim_returned_credit_on_restore()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_returned  numeric;
  v_reclaim   numeric;
  v_take      numeric;
  v_spent     numeric;
  v_currency  text;
  c           record;
begin
  if new.user_id is null then
    return new;
  end if;

  -- What this booking's cancellation handed back and has not been reclaimed
  -- yet. A partial spend settles the original row in full and carries the
  -- remainder into a 'carry_forward' child, so summing the original source
  -- stays stable across spends.
  select coalesce(sum(amount), 0) into v_returned
    from public.credits
   where booking_id = new.id
     and source in ('event_cancellation', 'booking_cancellation_return');

  if v_returned <= 0 then
    return new;
  end if;

  -- Reclaim from what is still open on this booking, oldest first. A
  -- carry_forward row tied to this booking is the unspent tail of that same
  -- refund, so it counts too.
  v_reclaim := v_returned;
  for c in
    select id, user_id, amount, currency, reason, created_by, booking_id
      from public.credits
     where booking_id = new.id
       and status = 'open'
       and source in ('event_cancellation', 'booking_cancellation_return', 'carry_forward')
     order by created_at asc, id asc
  loop
    exit when v_reclaim <= 0;
    v_take := least(c.amount, v_reclaim);

    if v_take >= c.amount then
      update public.credits
         set status       = 'settled',
             source       = 'return_reclaimed',
             settled_at   = now(),
             settled_note = 'Booking restored; credit re-applied to booking ' || new.id
       where id = c.id;
    else
      -- Only part of this row belongs to the refund being reclaimed. Settle it
      -- and hand the rest straight back, so unrelated credit is never consumed.
      update public.credits
         set status       = 'settled',
             source       = 'return_reclaimed',
             settled_at   = now(),
             settled_note = 'Booking restored; ' || c.currency || ' ' || v_take
                            || ' re-applied to booking ' || new.id
                            || '; ' || c.currency || ' ' || (c.amount - v_take)
                            || ' carried forward'
       where id = c.id;

      insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
      values (c.user_id, c.booking_id, c.amount - v_take, c.currency, c.reason, 'open', c.created_by, 'carry_forward');
    end if;

    v_reclaim := v_reclaim - v_take;
  end loop;

  -- Anything we could not reclaim was already spent on another booking. That
  -- money is gone from this one, so its account-credit payment no longer backs
  -- it in full. The payment row stays under the booking owner, matching
  -- record_group_payment: payments are attributed by booking, not by payer.
  v_spent := v_reclaim;
  if v_spent > 0 then
    v_currency := public.booking_currency(new.id);

    insert into public.payments (user_id, booking_id, amount, currency, status, method, note, recorded_by)
    values (
      new.user_id, new.id, v_spent, v_currency,
      'refunded', 'account_credit',
      'Returned credit already spent elsewhere before this booking was restored',
      auth.uid()
    );
  end if;

  -- Retire the refund itself, including rows already settled by a spend. Left
  -- as a return source they would still read as "this booking's money is given
  -- back", which would both suppress the next cancellation's refund and make
  -- the next restore reclaim the same money again.
  update public.credits
     set source = 'return_reclaimed'
   where booking_id = new.id
     and source in ('event_cancellation', 'booking_cancellation_return');

  return new;
end;
$function$;

-- Only a comment changes here: it named the TWD default that no longer exists.
CREATE OR REPLACE FUNCTION public.apply_credit_to_booking(p_booking_id uuid, p_amount numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller    uuid    := auth.uid();
  v_is_admin  boolean := public.is_admin();
  v_booking   public.bookings%rowtype;
  v_owed      numeric;
  v_paid      numeric;
  v_self_cred numeric;
  v_due       numeric;
  v_avail     numeric;
  v_apply     numeric;
  v_deposit   numeric;
  v_remaining numeric;
  v_take      numeric;
  v_currency  text;
  c           record;
begin
  if v_caller is null then
    raise exception 'auth required' using errcode = 'insufficient_privilege';
  end if;

  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then
    raise exception 'booking not found' using errcode = 'no_data_found';
  end if;

  -- A diver may spend against their own booking; a parent against their
  -- child's; admins against anyone's.
  if v_booking.user_id <> v_caller
     and not v_is_admin
     and not exists (
       select 1 from public.profiles
       where id = v_booking.user_id and parent_account = v_caller
     )
  then
    raise exception 'not your booking' using errcode = 'insufficient_privilege';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = 'check_violation';
  end if;

  -- A cancelled booking has no live balance to settle -- its frozen
  -- details.total is not money owed. Refuse rather than burn credit into it.
  if v_booking.status = 'cancelled' then
    raise exception 'cannot apply credit to a cancelled booking'
      using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.events e
              where e.id = v_booking.event_id and e.cancelled_at is not null) then
    raise exception 'cannot apply credit to a booking on a cancelled event'
      using errcode = 'check_violation';
  end if;

  -- owed = frozen total snapshot + signed amendment ledger.
  v_owed := coalesce((v_booking.details ->> 'total')::numeric, 0)
          + coalesce((select sum(amount) from public.booking_amendments
                      where booking_id = p_booking_id), 0);

  v_paid := public.booking_net_paid(p_booking_id);

  -- Credit already tied to THIS booking is shown as an offset against its
  -- balance everywhere in the UI, so the spendable "balance due" nets it out
  -- and we never re-spend it. The pool we consume is the diver's OTHER open
  -- credit (general credits + credits from other/cancelled bookings).
  v_self_cred := coalesce((select sum(amount) from public.credits
                           where booking_id = p_booking_id
                             and user_id = v_booking.user_id
                             and status = 'open'), 0);

  v_due := v_owed - v_paid - v_self_cred;
  if v_due <= 0 then
    return 0;
  end if;

  -- Nets account charges (negative rows, source 'admin_charge'), so a diver
  -- who owes the shop for goods cannot spend credit they have effectively
  -- already used. The <= 0 guard below covers the case where charges swallow
  -- the whole pool.
  v_avail := coalesce((select sum(amount) from public.credits
                       where user_id = v_booking.user_id
                         and status = 'open'
                         and booking_id is distinct from p_booking_id), 0);
  if v_avail <= 0 then
    return 0;
  end if;

  v_apply := least(p_amount, v_due, v_avail);

  -- The payment row records money moving out of these credit rows, so it is
  -- denominated in their currency, unless the booking already holds money in
  -- another (money_row_currency).
  select currency into v_currency
    from public.credits
   where user_id = v_booking.user_id
     and status = 'open'
     and amount > 0
     and booking_id is distinct from p_booking_id
   order by created_at asc, id asc
   limit 1;

  -- Consume open credit rows oldest-first. A row fully covered by the
  -- remaining need is settled; the row that straddles the boundary is
  -- settled in full and its unspent part carried forward as a new open row.
  v_remaining := v_apply;
  for c in
    select id, amount, reason, booking_id, currency, created_by
    from public.credits
    where user_id = v_booking.user_id
      and status = 'open'
      -- Charges are money the diver OWES; they net out of v_avail above but
      -- must never be consumed here. Settling one would erase the debt and
      -- `least(c.amount, v_remaining)` on a negative would hand credit back.
      and amount > 0
      and booking_id is distinct from p_booking_id
    order by created_at asc, id asc
  loop
    exit when v_remaining <= 0;
    v_take := least(c.amount, v_remaining);

    update public.credits
    set status       = 'settled',
        settled_at   = now(),
        settled_note = 'Applied ' || c.currency || ' ' || v_take
                       || ' to booking ' || p_booking_id
                       || case when c.amount > v_take
                               then '; ' || c.currency || ' ' || (c.amount - v_take)
                                    || ' carried forward'
                               else '' end
    where id = c.id;

    if c.amount > v_take then
      insert into public.credits (user_id, booking_id, amount, currency, reason, status, created_by, source)
      values (v_booking.user_id, c.booking_id, c.amount - v_take, c.currency, c.reason, 'open', c.created_by, 'carry_forward');
    end if;

    v_remaining := v_remaining - v_take;
  end loop;

  -- v_currency cannot be null here: v_avail > 0 guarantees at least one open
  -- credit row, and credits.currency is NOT NULL.
  insert into public.payments (user_id, booking_id, amount, currency, status, method, note, recorded_by)
  values (
    v_booking.user_id, p_booking_id, v_apply, v_currency,
    'paid', 'account_credit', 'Applied account credit', v_caller
  );

  -- Crossing the deposit threshold confirms a pending spot, matching
  -- recordPayment()'s promotion rule.
  v_deposit := coalesce((v_booking.details ->> 'deposit')::numeric, 0);
  -- Against the deposit clamped to what is owed. The deposit is frozen at
  -- booking time and amendments never reduce it, so after a discount it can
  -- exceed the balance -- and a diver settling that balance in full would never
  -- cross it, leaving their booking pending forever.
  if v_booking.status = 'pending' and (v_paid + v_apply) >= least(v_deposit, v_owed) then
    update public.bookings set status = 'confirmed' where id = p_booking_id;
  end if;

  return v_apply;
end;
$function$;

-- A new argument is a new signature, so the old function is dropped rather
-- than left behind as an overload that still writes without a currency.
drop function if exists public.record_group_payment(uuid, numeric, text, uuid);

CREATE OR REPLACE FUNCTION public.record_group_payment(p_lead uuid, p_amount numeric, p_reference text, p_group_id uuid DEFAULT NULL::uuid, p_currency text DEFAULT NULL::text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller    uuid    := auth.uid();
  v_remaining numeric;
  v_applied   numeric := 0;
  v_alloc     jsonb   := '{}'::jsonb;
  v_owed      numeric;
  v_paid      numeric;
  v_due       numeric;
  v_deposit   numeric;
  v_dep_due   numeric;
  v_self_cred numeric;
  v_so_far    numeric;
  v_take      numeric;
  v_method    text;
  b           record;
begin
  if v_caller is null then
    raise exception 'auth required' using errcode = 'insufficient_privilege';
  end if;
  if not public.is_admin() then
    raise exception 'admin only' using errcode = 'insufficient_privilege';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive' using errcode = 'check_violation';
  end if;
  if p_reference is null or btrim(p_reference) = '' then
    raise exception 'a payment reference is required' using errcode = 'check_violation';
  end if;

  v_remaining := p_amount;

  -- Pass 1: cover each sibling's outstanding deposit, oldest first.
  for b in
    select id, details from public.bookings
    where payer_id = p_lead and status <> 'cancelled'
      and (p_group_id is null or group_id = p_group_id)
    order by created_at asc, id asc
  loop
    exit when v_remaining <= 0;
    v_paid := public.booking_net_paid(b.id);
    v_owed := coalesce((b.details ->> 'total')::numeric, 0)
            + coalesce((select sum(amount) from public.booking_amendments
                        where booking_id = b.id), 0);
    -- Credit already tied to this booking offsets its balance on every
    -- surface, so cash must not be collected against it too.
    v_self_cred := coalesce((select sum(amount) from public.credits
                             where booking_id = b.id and status = 'open'), 0);
    v_due := v_owed - v_paid - v_self_cred;
    if v_due <= 0 then continue; end if;
    v_deposit := coalesce((b.details ->> 'deposit')::numeric, 0);
    v_dep_due := least(greatest(v_deposit - v_paid - v_self_cred, 0), v_due);
    if v_dep_due <= 0 then continue; end if;
    v_take := least(v_dep_due, v_remaining);
    v_alloc := jsonb_set(v_alloc, array[b.id::text],
                         to_jsonb(coalesce((v_alloc ->> b.id::text)::numeric, 0) + v_take));
    v_remaining := v_remaining - v_take;
  end loop;

  -- Pass 2: apply the rest against remaining balances, oldest first.
  for b in
    select id, details from public.bookings
    where payer_id = p_lead and status <> 'cancelled'
      and (p_group_id is null or group_id = p_group_id)
    order by created_at asc, id asc
  loop
    exit when v_remaining <= 0;
    v_paid := public.booking_net_paid(b.id);
    v_owed := coalesce((b.details ->> 'total')::numeric, 0)
            + coalesce((select sum(amount) from public.booking_amendments
                        where booking_id = b.id), 0);
    v_so_far := coalesce((v_alloc ->> b.id::text)::numeric, 0);
    v_self_cred := coalesce((select sum(amount) from public.credits
                             where booking_id = b.id and status = 'open'), 0);
    v_due := v_owed - v_paid - v_self_cred - v_so_far;
    if v_due <= 0 then continue; end if;
    v_take := least(v_due, v_remaining);
    v_alloc := jsonb_set(v_alloc, array[b.id::text],
                         to_jsonb(v_so_far + v_take));
    v_remaining := v_remaining - v_take;
  end loop;

  -- Settle: one payment row per allocated booking; confirm pending spots
  -- whose deposit is now covered.
  for b in
    select id, user_id, status, details from public.bookings
    where payer_id = p_lead and status <> 'cancelled'
      and (p_group_id is null or group_id = p_group_id)
    order by created_at asc, id asc
  loop
    v_take := coalesce((v_alloc ->> b.id::text)::numeric, 0);
    if v_take <= 0 then continue; end if;
    v_method := b.details ->> 'payment_method';
    -- p_currency is the app's configured currency, for a booking's first
    -- payment; money_row_currency keeps a later one in the booking's.
    insert into public.payments (user_id, booking_id, amount, currency, status, method, note, reference, recorded_by)
    values (b.user_id, b.id, v_take, p_currency, 'paid', v_method, 'Group payment', btrim(p_reference), v_caller);

    v_applied := v_applied + v_take;

    v_paid := public.booking_net_paid(b.id);
    v_deposit := coalesce((b.details ->> 'deposit')::numeric, 0);
    -- Clamped to what is owed, for the same reason as the allocation pass
    -- above: a discount can push the frozen deposit past the balance.
    v_owed := coalesce((b.details ->> 'total')::numeric, 0)
            + coalesce((select sum(amount) from public.booking_amendments
                        where booking_id = b.id), 0);
    if b.status = 'pending' and v_paid >= least(v_deposit, v_owed) then
      update public.bookings set status = 'confirmed' where id = b.id;
    end if;
  end loop;

  return v_applied;
end;
$function$;

revoke all on function public.record_group_payment(uuid, numeric, text, uuid, text) from public, anon;
grant execute on function public.record_group_payment(uuid, numeric, text, uuid, text) to authenticated, service_role;
