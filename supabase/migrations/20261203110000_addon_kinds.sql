-- Fundive — add-on kinds, and the deposit a course add-on carries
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

-- What an add-on is, and what it adds to the deposit.
--
-- A course add-on on a dive booking (a Deep specialty, say) comes with its own
-- PADI eLearning, which the shop has to buy before the diver arrives. The
-- event's deposit was set for the dive alone, so a diver could secure a spot
-- with a course on it while the shop fronted the eLearning. A course add-on now
-- raises the booking's deposit by its own deposit_amount (the eLearning cost),
-- or by its full price when the shop leaves that blank.
--
-- kind classifies every add-on: 'gear' (a camera or SMB rental), 'course', or
-- 'other'. Only 'course' moves money today. Existing add-ons start as 'other':
-- which of them are courses is the shop's call, not a guess from the title.
--
-- The deposit is computed in create-registration (computeBookingMoney) and
-- mirrored by the register forms; nothing in the database reads these columns.

alter table public.addons
  add column kind text not null default 'other'
    constraint addons_kind_check check (kind in ('gear', 'course', 'other')),
  add column deposit_amount bigint
    constraint addons_deposit_amount_check check (deposit_amount is null or deposit_amount >= 0);

comment on column public.addons.kind is
  'gear | course | other. A course add-on raises the booking deposit by deposit_amount (or its full price when null).';
comment on column public.addons.deposit_amount is
  'For a course add-on: what it adds to the booking deposit, e.g. the eLearning the shop buys up front. Null means the full price. Ignored for other kinds.';
