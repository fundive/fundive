import { describe, it, expect } from 'vitest'
import { eligibilityError } from './registration-eligibility'

// The rule itself (ranks, dives, nitrox) is pinned in
// src/lib/prerequisites.test.ts; this pins what the server does with it.

const LADDER = [
  { id: 'cl-ow',  code: 'open_water',          name: 'OW',  rank: 1, padi_equivalent_id: 'cl-ow' },
  { id: 'cl-aow', code: 'advanced_open_water', name: 'AOW', rank: 2, padi_equivalent_id: 'cl-aow' },
]
const ow = { uncertified: false, cert_level: 'OW', logged_dives: 30, nitrox_certified: false }
const aowNitroxDive = { prereq_cert_id: 'cl-aow', req_dives: null, nitrox_required: true }
const ACK = '2026-07-05T00:00:00Z'

describe('eligibilityError', () => {
  it('has nothing to say when the event asks for nothing', () => {
    expect(eligibilityError(ow, { prereq_cert_id: null, req_dives: null, nitrox_required: false }, LADDER, null)).toBeNull()
    expect(eligibilityError(null, null, LADDER, null)).toBeNull()
  })

  it('refuses an Open Water diver on an AOW + nitrox dive until the shortfall is acknowledged', () => {
    expect(eligibilityError(ow, aowNitroxDive, LADDER, {})).toMatch(/prerequisite/i)
    expect(eligibilityError(ow, aowNitroxDive, LADDER, { prereq_acked_at: ACK })).toBeNull()
  })

  it('counts the nitrox course taken with the booking as meeting the nitrox requirement', () => {
    const aow = { ...ow, cert_level: 'AOW' }
    expect(eligibilityError(aow, aowNitroxDive, LADDER, {})).toMatch(/prerequisite/i)
    expect(eligibilityError(aow, aowNitroxDive, LADDER, { nitrox_course_addon: true })).toBeNull()
  })

  it('holds a non-diver to no diving prerequisite', () => {
    expect(eligibilityError(ow, aowNitroxDive, LADDER, { nondiver_option: { id: 'snorkel', label: 'Snorkeler' } })).toBeNull()
  })

  it('treats a blank acknowledgment as none', () => {
    expect(eligibilityError(ow, aowNitroxDive, LADDER, { prereq_acked_at: '' })).not.toBeNull()
  })
})
