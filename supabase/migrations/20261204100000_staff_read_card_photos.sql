-- Fundive — staff read divers' certification card photos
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

-- Staff read the card photos (certification, nitrox, deep).
--
-- The event page and the logistics board show a thumbnail of each diver's card
-- beside their name: a second check, by eye, on the certification the app
-- matched from what the diver typed, made by whoever is on the counter or the
-- boat. Staff read both pages, and already read every diver's profile,
-- certification level included; until now only admins could open the photo
-- behind it. Reading only: uploading, replacing and removing a card stay with
-- the diver, their parent and admins.

create policy "cert-cards: staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'cert-cards' and public.is_staff_or_admin());

create policy "nitrox-cards: staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'nitrox-cards' and public.is_staff_or_admin());

create policy "deep-cards: staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'deep-cards' and public.is_staff_or_admin());
