// Fundive — Manage → Diver categories: the kinds of people the shop serves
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
import { CatalogManager, type CatalogField } from '../../components/admin/CatalogManager'
import { t } from '../../i18n'
import type { DiverCategory } from '../../types/database'

const dc = t.admin.catalog.diverCategories
const fields: CatalogField<DiverCategory>[] = [
  { key: 'label',       label: dc.label,       type: 'text',     required: true, placeholder: dc.labelPh },
  { key: 'description', label: dc.description, type: 'textarea', placeholder: dc.descriptionPh },
  { key: 'retired',     label: dc.retired,     type: 'boolean' },
]

export function AdminDiverCategoriesPage() {
  return (
    <CatalogManager<DiverCategory>
      title={dc.title}
      table="diver_categories"
      noun={dc.noun}
      orderBy="label"
      fields={fields}
      rowLabel={r => r.label}
      rowDetail={r => [r.retired ? dc.retiredTag : null, r.description].filter(Boolean).join(' · ') || null}
      deleteBody={dc.deleteBody}
    />
  )
}
