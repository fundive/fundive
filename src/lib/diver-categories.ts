// Fundive — the shop's diver categories, and setting one on a person
// Copyright (C) 2026 Fundive contributors
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU Affero General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option) any
// later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT ANY
// WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
// PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License along
// with this program. If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { DiverCategory } from '../types/database'

/**
 * The shop's diver categories (Manage → Diver categories), by label. Readable
 * by admins and staff only; anyone else gets an empty list from RLS.
 */
export async function fetchDiverCategories(): Promise<DiverCategory[]> {
  const { data, error } = await supabase.from('diver_categories').select('*').order('label')
  if (error) throw error
  return data ?? []
}

/** The categories by id, loaded once per page. Empty until loaded, and on error. */
export function useDiverCategories(): Map<string, DiverCategory> {
  const [byId, setById] = useState<Map<string, DiverCategory>>(() => new Map())
  useEffect(() => {
    let cancelled = false
    fetchDiverCategories()
      .then(list => { if (!cancelled) setById(new Map(list.map(c => [c.id, c]))) })
      .catch(() => { /* a page without its badges still works */ })
    return () => { cancelled = true }
  }, [])
  return byId
}

/**
 * Set a person's category, or clear it with null. Goes through the
 * set_diver_category RPC because staff may set it without being allowed to
 * update profiles otherwise.
 */
export async function setDiverCategory(profileId: string, categoryId: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_diver_category', { p_profile: profileId, p_category: categoryId })
  if (error) throw error
}
