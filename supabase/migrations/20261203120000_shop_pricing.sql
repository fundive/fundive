-- Fundive — prices the shop sets in the app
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

-- Prices the shop changes from the app instead of from fundive.config.ts.
--
-- The nitrox course's fee and deposit, and the daily price of each rental item,
-- were compiled in: changing one meant a code edit and a redeploy. They now
-- live here, edited at Manage → Nitrox & gear prices, and read at runtime by both register
-- forms and create-registration, so a change prices the next booking.
--
-- Every field is an override. Null (or an item missing from gear_prices) means
-- "what fundive.config.ts says", so a shop that never opens the page prices
-- exactly as before. Which items are rented at all is not here: an item with no
-- config price is owned-only, and that list is part of how the app is built
-- (the packing list and profile checklist are keyed on it). The rule that
-- merges the two is resolveShopPricing in src/lib/pricing.ts.

create table public.shop_pricing (
  singleton             boolean primary key default true check (singleton),

  -- The nitrox course a diver can add on a nitrox-required dive.
  nitrox_course_fee     bigint check (nitrox_course_fee is null or nitrox_course_fee >= 0),
  -- What taking it adds to the booking's deposit: the eLearning the shop buys
  -- before the diver arrives.
  nitrox_course_deposit bigint check (nitrox_course_deposit is null or nitrox_course_deposit >= 0),

  -- Rental item → daily price, for the items whose config price the shop has
  -- changed. Validated by the trigger below.
  gear_prices           jsonb not null default '{}'::jsonb,

  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.profiles(id) on delete set null
);

comment on table public.shop_pricing is
  'Prices the shop sets in the app: the nitrox course fee and deposit, and daily '
  'gear rental prices. Exactly one row. Null fields fall back to fundive.config.ts.';

insert into public.shop_pricing (singleton) values (true);

alter table public.shop_pricing enable row level security;

-- Public read: a guest registering before sign-in is quoted these prices.
create policy "shop_pricing: public select" on public.shop_pricing
  for select to authenticated, anon using (true);
create policy "shop_pricing: admin update" on public.shop_pricing
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.shop_pricing to anon, authenticated;
grant update on public.shop_pricing to authenticated;
grant all on public.shop_pricing to service_role;

create or replace function public.shop_pricing_stamp_updated()
returns trigger
language plpgsql
as $$
begin
  if jsonb_typeof(new.gear_prices) <> 'object'
     or exists (
       select 1 from jsonb_each(new.gear_prices) e
       -- case, not or: SQL doesn't promise to short-circuit, and a cast of a
       -- string would raise its own error instead of this one.
       where case when jsonb_typeof(e.value) = 'number' then (e.value)::numeric < 0 else true end
     )
  then
    raise exception 'gear_prices must map each item to a price of 0 or more'
      using errcode = 'check_violation';
  end if;

  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger shop_pricing_stamp_updated_trg
  before update on public.shop_pricing
  for each row execute function public.shop_pricing_stamp_updated();
