// Fundive — a person's diver category, as a small badge beside their name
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
import { pick } from '../../styles/tokens'
import type { DiverCategory } from '../../types/database'

const BADGE = `inline-flex items-center shrink-0 align-middle text-[11px] leading-4 font-semibold px-1.5 py-0.5 rounded-full select-none ${pick(
  'bg-surface-200 text-brand-900',
  'bg-white/15 text-brand-50',
)}`

/**
 * The shop's category for a person (Manage → Diver categories), looked up in
 * the page's loaded list. Nothing for a person without one, or before the list
 * has loaded.
 */
export function DiverCategoryBadge({ categoryId, categories, className = '' }: {
  categoryId: string | null | undefined
  categories: Map<string, DiverCategory>
  className?: string
}) {
  const category = categoryId ? categories.get(categoryId) : undefined
  if (!category) return null
  return <span className={`${BADGE} ${className}`}>{category.label}</span>
}
