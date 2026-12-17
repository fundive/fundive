-- Fundive — packages and scheduled trips priced in the shop's currency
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

-- A package tier and a scheduled trip each carried their own currency, while
-- the catalog add-ons and rooms offered with them are priced in the shop's. The
-- estimate summed the two as one: a USD 1,000 tier with a TWD 950/day add-on
-- for three days was estimated at "USD 3,850". The app converts nothing, so the
-- rule add-ons and rooms follow (20261217100000) now covers these too:
--
--   package_tiers.price,     what the estimate is made of, in the shop's
--   scheduled_trips.price    currency
--   packages.currency +      the price the partner or the shop advertises it
--   package_tiers.listed_price,  at, in another currency. Shown beside the
--   scheduled_trips.currency +   price, never summed. No currency means the
--   scheduled_trips.listed_price shop's own.
--
-- A package's tiers share its listed currency, so package_tiers.currency goes:
-- the app always wrote the package's currency into it.
--
-- Existing prices are kept as shop-currency prices and their currency labels
-- cleared. A migration cannot convert them, and the column defaulted to TWD
-- until 20261205100000, so a label rarely recorded a choice: a shop whose
-- currency is written "NTD" had "TWD" packages in the same money. A package a
-- shop did price in a partner's currency is re-priced in Manage → Packages, with
-- the partner's price as its listed price.
--
-- Registrations keep estimated_currency: past estimates stay in what they were
-- made in, and new ones are made in the shop's currency.

alter table public.packages        alter column currency drop not null;
alter table public.scheduled_trips alter column currency drop not null;

update public.packages        set currency = null where currency is not null;
update public.scheduled_trips set currency = null where currency is not null;

alter table public.package_tiers   add column if not exists listed_price numeric;
alter table public.scheduled_trips add column if not exists listed_price numeric;

-- list_package_tiers reads package_tiers.currency, so it goes before the column.
drop function if exists public.list_package_tiers(uuid);
alter table public.package_tiers drop column if exists currency;

alter table public.packages
  add constraint packages_currency_code check (currency ~ '^[A-Z]{3}$');

alter table public.package_tiers
  add constraint package_tiers_listed_price_nonnegative check (listed_price >= 0);

-- As on add-ons and rooms: both or neither, and a listed trip has its price.
alter table public.scheduled_trips
  add constraint scheduled_trips_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint scheduled_trips_listed_price_nonnegative check (listed_price >= 0),
  add constraint scheduled_trips_listed_price_with_currency check ((currency is null) = (listed_price is null)),
  add constraint scheduled_trips_listed_has_price check (currency is null or price is not null);

comment on column public.packages.currency is
  'The currency its tiers'' listed_price is in; null for the shop''s own. Never summed: package_tiers.price is the estimate.';
comment on column public.package_tiers.listed_price is
  'The price the partner advertises the tier at, in packages.currency. Display only.';
comment on column public.scheduled_trips.currency is
  'The currency listed_price is in; null for the shop''s own. Never summed: price is the estimate.';
comment on column public.scheduled_trips.listed_price is
  'The price the trip is advertised at, in currency. Display only; set with currency or not at all.';

-- The diver-safe projections: the listed price beside each price. A function's
-- result columns cannot change in place, so each is dropped and created again.

drop function if exists public.list_package_board();
create function public.list_package_board() returns table(
  "id" uuid, "title" text, "destination" text, "summary" text, "description" text,
  "currency" text, "hero_image_url" text, "highlights" text[],
  "addon_ids" uuid[], "room_type_ids" uuid[], "min_price" numeric, "min_listed_price" numeric,
  "tier_count" bigint,
  "published_at" timestamptz, "trusted_partner_id" uuid,
  "partner_name" text, "partner_country" text, "partner_location" text,
  "partner_website" text, "partner_logo_url" text, "partner_vouch_notes" text)
  language sql stable security definer set search_path to 'public'
  as $$
  select
    p.id, p.title, p.destination, p.summary, p.description,
    p.currency, p.hero_image_url, p.highlights,
    p.addon_ids, p.room_type_ids,
    cheapest.price, cheapest.listed_price,
    (select count(*) from public.package_tiers t where t.package_id = p.id),
    p.published_at, tp.id, tp.name, tp.country, tp.location, tp.website, tp.logo_url, tp.vouch_notes
  from public.packages p
  join public.trusted_partners tp on tp.id = p.trusted_partner_id
  -- The "from" price is the cheapest tier's, and its listed price that tier's.
  left join lateral (
    select t.price, t.listed_price from public.package_tiers t
    where t.package_id = p.id order by t.price, t.sort_order limit 1
  ) cheapest on true
  where p.status = 'published' and tp.active
$$;
alter function public.list_package_board() owner to postgres;

create function public.list_package_tiers("p_package_id" uuid) returns table(
  "id" uuid, "package_id" uuid, "name" text, "price" numeric, "listed_price" numeric, "sort_order" int)
  language sql stable security definer set search_path to 'public'
  as $$
  select t.id, t.package_id, t.name, t.price, t.listed_price, t.sort_order
  from public.package_tiers t
  join public.packages p on p.id = t.package_id
  where t.package_id = p_package_id and p.status = 'published'
  order by t.sort_order, t.price
$$;
alter function public.list_package_tiers(uuid) owner to postgres;

drop function if exists public.list_scheduled_trips();
create function public.list_scheduled_trips() returns table(
  "id" uuid, "title" text, "destination" text, "summary" text, "description" text,
  "start_date" date, "end_date" date, "price" numeric, "currency" text, "listed_price" numeric,
  "hero_image_url" text, "highlights" text[], "addon_ids" uuid[], "room_type_ids" uuid[],
  "published_at" timestamptz)
  language sql stable security definer set search_path to 'public'
  as $$
  select
    s.id, s.title, s.destination, s.summary, s.description,
    s.start_date, s.end_date, s.price, s.currency, s.listed_price,
    s.hero_image_url, s.highlights, s.addon_ids, s.room_type_ids, s.published_at
  from public.scheduled_trips s
  where s.status = 'published'
$$;
alter function public.list_scheduled_trips() owner to postgres;

revoke all on function public.list_package_board() from public;
revoke all on function public.list_package_tiers(uuid) from public;
revoke all on function public.list_scheduled_trips() from public;
grant execute on function public.list_package_board() to authenticated, anon, service_role;
grant execute on function public.list_package_tiers(uuid) to authenticated, anon, service_role;
grant execute on function public.list_scheduled_trips() to authenticated, anon, service_role;

notify pgrst, 'reload schema';
