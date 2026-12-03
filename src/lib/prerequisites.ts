// Fundive — the registration prerequisite rule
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

// What an event asks of a diver, and where the diver's own profile falls short.
//
// One rule, read by the registration forms (to warn), by create-registration
// (to refuse a booking whose shortfall nobody acknowledged) and by the event
// roster (to flag who to check at the counter). It lives here rather than in
// each of them because the forms and the server drifting apart is how a diver
// with Open Water got onto an AOW + nitrox boat dive: the server compared
// nothing but "declared uncertified", and nitrox_required was checked nowhere.
//
// Imported by the edge functions too, so it has no imports but cert-level.ts,
// written with the extension Deno needs.

import { buildPadiRanker, type CertLadderRow } from './cert-level.ts'

/** What an event requires. Columns of `events`. */
export interface EventPrereqs {
  prereq_cert_id: string | null
  /** Free text on course rows ("20 dives"), a number elsewhere. */
  req_dives: number | string | null
  nitrox_required: boolean | null
}

/** What the diver says about themselves. Columns of `profiles`. */
export interface DiverQualifications {
  uncertified: boolean | null
  cert_level: string | null
  logged_dives: number | null
  nitrox_certified: boolean | null
}

/** Each requirement the diver's profile does not show they meet. */
export interface PrereqShortfall {
  /** A certification is required and the profile doesn't show it or higher:
   *  a lower level, none declared, or a level the ladder can't place. */
  cert: boolean
  dives: boolean
  /** Nitrox is required, the diver isn't nitrox-certified, and they aren't
   *  taking the nitrox course with this booking. */
  nitrox: boolean
}

/** Nothing short: the event asks nothing, or the person isn't diving. */
export const NO_SHORTFALL: PrereqShortfall = Object.freeze({ cert: false, dives: false, nitrox: false })

export function parseReqDives(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  // Course rows store req_dives as free text ("20", "20 dives"); pull the
  // digits out.
  if (typeof v === 'string') {
    const digits = v.replace(/\D/g, '')
    if (!digits) return null
    const n = Number(digits)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/**
 * Where this diver falls short of this event.
 *
 * Certification compares PADI ranks through the shop's `cert_levels` ladder, so
 * any agency's level counts for its PADI equivalent. Only a level the ladder can
 * place, at or above the requirement, meets it: an unknown or blank level is a
 * shortfall to acknowledge, not a pass, because "we can't tell" is exactly the
 * case the shop needs to check at the counter. A requirement whose own rank
 * can't be read (a deleted ladder row) is still a shortfall, never a pass.
 */
export function prereqShortfall(
  diver: DiverQualifications | null,
  event: EventPrereqs | null,
  ladder: readonly CertLadderRow[],
  opts: { nitroxCourse?: boolean } = {},
): PrereqShortfall {
  if (!event) return NO_SHORTFALL

  let cert = false
  if (event.prereq_cert_id) {
    const ranker = buildPadiRanker(ladder)
    const required = ranker.ofId(event.prereq_cert_id)
    const held = diver?.uncertified ? null : ranker.ofLevel(diver?.cert_level)
    cert = required == null || held == null || held < required
  }

  const reqDives = parseReqDives(event.req_dives)
  const dives = reqDives != null && (diver?.logged_dives ?? 0) < reqDives

  const nitrox = !!event.nitrox_required && !diver?.nitrox_certified && !opts.nitroxCourse

  return { cert, dives, nitrox }
}

export function hasShortfall(s: PrereqShortfall): boolean {
  return s.cert || s.dives || s.nitrox
}

/** The `cert_levels` columns prereqShortfall needs. */
export const CERT_LADDER_COLUMNS = 'id, code, name, rank, padi_equivalent_id'
