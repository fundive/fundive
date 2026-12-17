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
--
-- Existing rows: currency is tidied to an ISO 4217 code. A row that named a
-- currency gets its price as its listed price, since that is the amount the
-- admin typed in it. Its charge does not change, so the item now reads, say,
-- "USD 50 (TWD 50)", which shows the shop what to correct. A row whose currency
-- is not a code, or is the shop's own, or that has no price, loses its currency.

alter table public.addons add column if not exists listed_price numeric;
alter table public.rooms  add column if not exists listed_price numeric;

update public.addons set currency = nullif(upper(btrim(currency)), '');
update public.rooms  set currency = nullif(upper(btrim(currency)), '');

update public.addons set currency = null
 where currency !~ '^[A-Z]{3}$' or currency = public.shop_currency() or price is null;
update public.rooms set currency = null
 where currency !~ '^[A-Z]{3}$' or currency = public.shop_currency() or added_price is null;

update public.addons set listed_price = price       where currency is not null and listed_price is null;
update public.rooms  set listed_price = added_price where currency is not null and listed_price is null;
update public.addons set listed_price = null where currency is null;
update public.rooms  set listed_price = null where currency is null;

alter table public.addons
  add constraint addons_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint addons_listed_price_nonnegative check (listed_price >= 0),
  add constraint addons_listed_price_with_currency check ((currency is null) = (listed_price is null));

alter table public.rooms
  add constraint rooms_currency_code check (currency ~ '^[A-Z]{3}$'),
  add constraint rooms_listed_price_nonnegative check (listed_price >= 0),
  add constraint rooms_listed_price_with_currency check ((currency is null) = (listed_price is null));

comment on column public.addons.currency is
  'The currency listed_price is in; null for the shop''s own. Never summed: price is what is charged.';
comment on column public.addons.listed_price is
  'The price the shop advertises the add-on at, in currency. Display only; set with currency or not at all.';
comment on column public.rooms.currency is
  'The currency listed_price is in; null for the shop''s own. Never summed: added_price is what is charged.';
comment on column public.rooms.listed_price is
  'The price the shop advertises the room at, in currency. Display only; set with currency or not at all.';
