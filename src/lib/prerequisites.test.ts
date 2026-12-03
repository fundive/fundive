// Fundive — tests for the registration prerequisite rule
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

import { describe, it, expect } from 'vitest'
import { prereqShortfall, hasShortfall, parseReqDives, type DiverQualifications, type EventPrereqs } from './prerequisites'

// A slice of the real ladder: PADI rungs ranked, other agencies pointing at
// their PADI equivalent.
const LADDER = [
  { id: 'p-ow',     code: 'open_water',              name: 'OW',                        rank: 1, padi_equivalent_id: 'p-ow' },
  { id: 'p-aow',    code: 'advanced_open_water',     name: 'AOW',                       rank: 2, padi_equivalent_id: 'p-aow' },
  { id: 'p-rescue', code: 'rescue',                  name: 'Rescue',                    rank: 3, padi_equivalent_id: 'p-rescue' },
  { id: 's-ow',     code: 'ssi_open_water',          name: 'Open Water Diver',          rank: 1, padi_equivalent_id: 'p-ow' },
  { id: 's-aow',    code: 'ssi_advanced_open_water', name: 'Advanced Open Water Diver', rank: 2, padi_equivalent_id: 'p-aow' },
  { id: 'n-asd',    code: 'naui_advanced_scuba_diver', name: 'Advanced Scuba Diver',    rank: 2, padi_equivalent_id: 'p-aow' },
]

const diver = (over: Partial<DiverQualifications> = {}): DiverQualifications => ({
  uncertified: false, cert_level: 'AOW', logged_dives: 30, nitrox_certified: true, ...over,
})
const event = (over: Partial<EventPrereqs> = {}): EventPrereqs => ({
  prereq_cert_id: null, req_dives: null, nitrox_required: false, ...over,
})

describe('prereqShortfall — certification', () => {
  const aowDive = event({ prereq_cert_id: 'p-aow' })

  it('catches an Open Water diver on an AOW dive (the incident)', () => {
    expect(prereqShortfall(diver({ cert_level: 'Open Water Diver' }), aowDive, LADDER).cert).toBe(true)
    expect(prereqShortfall(diver({ cert_level: 'OW' }), aowDive, LADDER).cert).toBe(true)
    expect(prereqShortfall(diver({ cert_level: 'owd' }), aowDive, LADDER).cert).toBe(true)
  })

  it('accepts the required level or higher, from any agency', () => {
    for (const level of ['AOW', 'Advanced Open Water Diver', 'Advanced Scuba Diver', 'Rescue', 'AOW & nitrox']) {
      expect(prereqShortfall(diver({ cert_level: level }), aowDive, LADDER).cert).toBe(false)
    }
  })

  it('reads a non-PADI requirement through its PADI equivalent', () => {
    expect(prereqShortfall(diver({ cert_level: 'AOW' }), event({ prereq_cert_id: 's-aow' }), LADDER).cert).toBe(false)
    expect(prereqShortfall(diver({ cert_level: 'OW' }), event({ prereq_cert_id: 's-aow' }), LADDER).cert).toBe(true)
  })

  it('counts no level, an unplaceable level, or a declared uncertified as not meeting it', () => {
    expect(prereqShortfall(diver({ cert_level: null }), aowDive, LADDER).cert).toBe(true)
    expect(prereqShortfall(diver({ cert_level: 'PE40' }), aowDive, LADDER).cert).toBe(true)
    expect(prereqShortfall(diver({ uncertified: true, cert_level: 'AOW' }), aowDive, LADDER).cert).toBe(true)
  })

  it('never passes a requirement it cannot rank', () => {
    expect(prereqShortfall(diver(), event({ prereq_cert_id: 'deleted-row' }), LADDER).cert).toBe(true)
    expect(prereqShortfall(diver(), aowDive, []).cert).toBe(true)
  })

  it('has nothing to say when no certification is required', () => {
    expect(prereqShortfall(diver({ cert_level: null }), event(), LADDER).cert).toBe(false)
  })
})

describe('prereqShortfall — logged dives', () => {
  it('flags fewer logged dives than required, reading free-text counts', () => {
    expect(prereqShortfall(diver({ logged_dives: 5 }), event({ req_dives: '20 dives' }), LADDER).dives).toBe(true)
    expect(prereqShortfall(diver({ logged_dives: 20 }), event({ req_dives: 20 }), LADDER).dives).toBe(false)
  })
})

describe('prereqShortfall — nitrox', () => {
  const nitroxDive = event({ nitrox_required: true })

  it('flags a diver without nitrox on a nitrox dive (the incident)', () => {
    expect(prereqShortfall(diver({ nitrox_certified: false }), nitroxDive, LADDER).nitrox).toBe(true)
  })

  it('is met by the certification or by taking the course with the booking', () => {
    expect(prereqShortfall(diver({ nitrox_certified: true }), nitroxDive, LADDER).nitrox).toBe(false)
    expect(prereqShortfall(diver({ nitrox_certified: false }), nitroxDive, LADDER, { nitroxCourse: true }).nitrox).toBe(false)
  })
})

describe('hasShortfall / parseReqDives', () => {
  it('is true when any requirement falls short', () => {
    expect(hasShortfall({ cert: false, dives: false, nitrox: false })).toBe(false)
    expect(hasShortfall({ cert: false, dives: false, nitrox: true })).toBe(true)
  })
  it('parses numbers and free text, and nothing else', () => {
    expect(parseReqDives(20)).toBe(20)
    expect(parseReqDives('20 dives')).toBe(20)
    expect(parseReqDives('none')).toBeNull()
    expect(parseReqDives(null)).toBeNull()
  })
})
