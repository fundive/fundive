// Fundive — tests for the prices a booking is charged at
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
import { resolveShopPricing } from './pricing'

const CONFIG = { nitroxCourseFee: 6000, gearPrices: { BCD: 15, Regulator: 15 } }

describe('resolveShopPricing', () => {
  it("is the config's prices when the shop has set none", () => {
    expect(resolveShopPricing(null, CONFIG)).toEqual({
      nitroxCourseFee: 6000, nitroxCourseDeposit: 6000, gearPrices: { BCD: 15, Regulator: 15 },
    })
    expect(resolveShopPricing({ nitrox_course_fee: null, nitrox_course_deposit: null, gear_prices: {} }, CONFIG))
      .toEqual(resolveShopPricing(null, CONFIG))
  })

  it("takes the shop's price wherever it set one", () => {
    const p = resolveShopPricing({ nitrox_course_fee: 5000, nitrox_course_deposit: 1200, gear_prices: { BCD: 20 } }, CONFIG)
    expect(p).toEqual({ nitroxCourseFee: 5000, nitroxCourseDeposit: 1200, gearPrices: { BCD: 20, Regulator: 15 } })
  })

  it("falls back for the deposit to the config's, then to the whole fee in force", () => {
    expect(resolveShopPricing(null, { ...CONFIG, nitroxCourseDeposit: 0 }).nitroxCourseDeposit).toBe(0)
    expect(resolveShopPricing({ nitrox_course_fee: 5000, nitrox_course_deposit: null, gear_prices: {} }, CONFIG).nitroxCourseDeposit).toBe(5000)
  })

  it('rents only what the config rents, and ignores anything that is not a price', () => {
    const p = resolveShopPricing({ nitrox_course_fee: -1, nitrox_course_deposit: null, gear_prices: { Torch: 10, BCD: 'cheap', Regulator: -5 } }, CONFIG)
    expect(p.gearPrices).toEqual({ BCD: 15, Regulator: 15 })
    expect(p.nitroxCourseFee).toBe(6000)
  })
})
