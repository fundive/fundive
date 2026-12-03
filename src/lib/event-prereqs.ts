// Fundive — loading what events require, for the prerequisite rule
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

import { supabase } from './supabase'
import { CERT_LADDER_COLUMNS, type EventPrereqs } from './prerequisites'
import type { CertLadderRow } from './cert-level'

export interface EventPrereqInfo extends EventPrereqs {
  /** The required certification's name, for the warning; null when none. */
  certName: string | null
}

export interface PrereqContext {
  /** The shop's whole ladder, every agency, which ranks a diver's level. */
  ladder: CertLadderRow[]
  byEvent: Map<string, EventPrereqInfo>
}

/**
 * The prerequisites of these events, with the ladder that ranks them. Both are
 * publicly readable, so a guest registering before sign-in gets the same
 * warning. Ordered as create-registration orders it, so a level matches the
 * same rung in both.
 */
export async function fetchPrereqContext(eventIds: string[]): Promise<PrereqContext> {
  const [{ data: events, error: eventError }, { data: ladder, error: ladderError }] = await Promise.all([
    supabase.from('events').select('id, prereq_cert_id, req_dives, nitrox_required').in('id', eventIds),
    supabase.from('cert_levels').select(CERT_LADDER_COLUMNS).order('organization').order('rank'),
  ])
  if (eventError) throw new Error(eventError.message)
  if (ladderError) throw new Error(ladderError.message)

  const rows = (ladder ?? []) as CertLadderRow[]
  const nameById = new Map(rows.map(r => [r.id, r.name]))
  const byEvent = new Map<string, EventPrereqInfo>()
  for (const e of (events ?? []) as Array<EventPrereqs & { id: string }>) {
    byEvent.set(e.id, {
      prereq_cert_id: e.prereq_cert_id,
      req_dives: e.req_dives,
      nitrox_required: e.nitrox_required,
      certName: e.prereq_cert_id ? (nameById.get(e.prereq_cert_id) ?? null) : null,
    })
  }
  return { ladder: rows, byEvent }
}
