-- Fundive — add-ons and rooms listed in another currency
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

-- addons.currency and rooms.currency were free text the admin pages showed and
-- registration ignored: an add-on entered as "USD 50" was billed as 50 in the
-- shop's currency. A booking's money is in one currency (20261205100000), and
-- the app converts nothing, so the shop prices such an item twice:
--
--   price / added_price  what the booking is charged, in the shop's currency
--                        (unchanged: every total, deposit and payment reads it)
--   currency +           the price the shop advertises it at, in another
--   listed_price         currency. Shown beside the charge, never summed.
--
-- Both or neither: a currency with no listed price says nothing, and a listed
-- price with no currency cannot be read. No currency means the shop's own.
-- And a listed item has a charged price: one listed at "USD 50" with none would
-- show divers that and charge them nothing.
--
-- Existing currency values are cleared. Nothing ever applied them: the admin
-- list showed them, and every price a diver saw or paid was the bare number in
-- the shop's currency. Carrying one over would need a listed price nobody set,
-- and copying the charged price in would show divers a wrong one ("USD 50" for
-- an item billed TWD 50) and freeze it into every booking made before an admin
-- noticed. A shop that does list an item in another currency sets both prices
-- again in Manage → Add-ons or Rooms.

alter table public.addons add column if not exists listed_price numeric;
alter table public.rooms  add column if not exists listed_price numeric;

update public.addons set currency = null where currency is not null;
update public.rooms  set currency = null where currency is not null;

alter table public.addons
  add constraint addons_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint addons_listed_price_nonnegative check (listed_price >= 0),
  add constraint addons_listed_price_with_currency check ((currency is null) = (listed_price is null)),
  add constraint addons_listed_has_price check (currency is null or price is not null);

alter table public.rooms
  add constraint rooms_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint rooms_listed_price_nonnegative check (listed_price >= 0),
  add constraint rooms_listed_price_with_currency check ((currency is null) = (listed_price is null)),
  add constraint rooms_listed_has_price check (currency is null or added_price is not null);

comment on column public.addons.currency is
  'The currency listed_price is in; null for the shop''s own. Never summed: price is what is charged.';
comment on column public.addons.listed_price is
  'The price the shop advertises the add-on at, in currency. Display only; set with currency or not at all.';
comment on column public.rooms.currency is
  'The currency listed_price is in; null for the shop''s own. Never summed: added_price is what is charged.';
comment on column public.rooms.listed_price is
  'The price the shop advertises the room at, in currency. Display only; set with currency or not at all.';
