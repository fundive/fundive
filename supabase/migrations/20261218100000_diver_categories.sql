-- Fundive — diver categories: the shop's own label for each person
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

-- A shop sorts the people it serves: divers, snorkelers, freedivers, boat
-- passengers. The list is the shop's own (Manage → Diver categories), each
-- person has at most one, and admins and staff set it. It is the shop's label,
-- not the person's: divers neither see the list nor change their own. For now
-- it is shown and filtered on, and changes no booking rule.

create table public.diver_categories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  -- Shop-authored ("Snorkeler"). Never translated, like every shop-authored label.
  label text not null,
  description text,
  -- A retired category stays on the people who have it, and is no longer
  -- offered for anyone else. Listed by label, so there is no sort order.
  retired boolean not null default false,
  constraint diver_categories_label_check check (char_length(btrim(label)) between 1 and 60),
  constraint diver_categories_description_check check (description is null or char_length(description) <= 500)
);

-- Two categories that read the same would split one group of people in two.
create unique index diver_categories_label_uniq
  on public.diver_categories using btree (lower(btrim(label)));

alter table public.diver_categories enable row level security;

create policy "diver_categories: staff_or_admin select" on public.diver_categories
  for select to authenticated using (public.is_staff_or_admin());
create policy "diver_categories: admin insert" on public.diver_categories
  for insert to authenticated with check (public.is_admin());
create policy "diver_categories: admin update" on public.diver_categories
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "diver_categories: admin delete" on public.diver_categories
  for delete to authenticated using (public.is_admin());

revoke all on public.diver_categories from anon;
grant select, insert, update, delete on public.diver_categories to authenticated;
grant all on public.diver_categories to service_role;

-- Deleting a category leaves the people who had it uncategorized.
alter table public.profiles
  add column if not exists diver_category_id uuid
    references public.diver_categories(id) on delete set null;

create index if not exists profiles_diver_category_idx
  on public.profiles using btree (diver_category_id) where (diver_category_id is not null);

comment on column public.profiles.diver_category_id is
  'The shop''s category for this person (diver_categories). Set by admins and staff through set_diver_category; never by the person.';

-- The guard on a person's own row (and a parent's on a child's) gains the
-- category: only admins and staff change it. Role, status and parent_account
-- stay admin-only, as before.
create or replace function public.block_self_privileged_profile_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if new.role            is distinct from old.role
     or new.status         is distinct from old.status
     or new.parent_account is distinct from old.parent_account then
    raise exception
      'role, status, and parent_account are admin-managed'
      using errcode = 'insufficient_privilege';
  end if;
  if new.diver_category_id is distinct from old.diver_category_id
     and not public.is_staff_or_admin() then
    raise exception
      'diver_category_id is set by the shop''s admins and staff'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Staff may set a category but may not update profiles in general (the
-- "profiles: admin update" policy), so the one column goes through here.
-- p_category null clears it.
create or replace function public.set_diver_category(p_profile uuid, p_category uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not public.is_staff_or_admin() then
    raise exception 'only admins and staff set a diver category'
      using errcode = 'insufficient_privilege';
  end if;
  update public.profiles set diver_category_id = p_category where id = p_profile;
  if not found then
    raise exception 'no such person' using errcode = 'no_data_found';
  end if;
end;
$$;

alter function public.set_diver_category(uuid, uuid) owner to postgres;
revoke all on function public.set_diver_category(uuid, uuid) from public, anon;
grant execute on function public.set_diver_category(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
