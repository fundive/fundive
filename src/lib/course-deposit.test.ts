// Fundive — tests for what a course add-on adds to the deposit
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
import { addonDeposit } from './course-deposit'

describe('addonDeposit', () => {
  it('adds a course add-on’s set deposit, or its full price when none is set', () => {
    expect(addonDeposit({ kind: 'course', price: 4000, deposit_amount: 2500 })).toBe(2500)
    expect(addonDeposit({ kind: 'course', price: 4000, deposit_amount: null })).toBe(4000)
    expect(addonDeposit({ kind: 'course', price: 4000, deposit_amount: 0 })).toBe(0)
    expect(addonDeposit({ kind: 'course', price: null, deposit_amount: null })).toBe(0)
  })

  it('adds nothing for gear or anything else, whatever deposit is filled in', () => {
    expect(addonDeposit({ kind: 'gear', price: 300, deposit_amount: 300 })).toBe(0)
    expect(addonDeposit({ kind: 'other', price: 300, deposit_amount: null })).toBe(0)
    expect(addonDeposit({ price: 300 })).toBe(0)
  })
})
