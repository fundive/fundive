// Fundive — tests for writing an amount of money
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
import { formatMoney, listedPrice, priceWithListed } from './money'

describe('formatMoney', () => {
  it('writes the currency first, then the grouped amount', () => {
    expect(formatMoney(12500, 'NTD')).toBe('NTD 12,500')
  })

  it('keeps cents to two decimals at most', () => {
    expect(formatMoney(12.5, 'USD')).toBe('USD 12.5')
    expect(formatMoney(12.3456, 'USD')).toBe('USD 12.35')
  })

  it('puts the sign of a negative amount before the currency', () => {
    expect(formatMoney(-300, 'NTD')).toBe('−NTD 300')
  })

  it('writes zero plainly', () => {
    expect(formatMoney(0, 'JPY')).toBe('JPY 0')
  })
})

describe('listedPrice', () => {
  it('names the price an item is listed at in another currency', () => {
    expect(listedPrice({ currency: 'USD', listed_price: 30 }, 'TWD')).toBe('USD 30')
  })

  it('says nothing for an item listed in the shop currency, or with no listed price', () => {
    expect(listedPrice({ currency: null, listed_price: null }, 'TWD')).toBeNull()
    expect(listedPrice({ currency: 'TWD', listed_price: 950 }, 'TWD')).toBeNull()
    expect(listedPrice({ currency: 'USD', listed_price: null }, 'TWD')).toBeNull()
    expect(listedPrice({}, 'TWD')).toBeNull()
  })
})

describe('priceWithListed', () => {
  it('puts the listed price first and the amount charged after it', () => {
    expect(priceWithListed(950, { currency: 'USD', listed_price: 30 }, 'TWD')).toBe('USD 30 (TWD 950)')
  })

  it('is the amount charged alone for an item in the shop currency', () => {
    expect(priceWithListed(950, { currency: null, listed_price: null }, 'TWD')).toBe('TWD 950')
  })
})
