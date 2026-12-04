// Fundive — tests for the money the admin dashboard shows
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
import { render, screen } from '@testing-library/react'
import { formatDashboardMoney } from './dashboard-money'
import { BarList } from '../components/admin/dashboard-charts'
import { siteConfig } from '../config/site'

const CUR = siteConfig.locale.currency

describe('formatDashboardMoney', () => {
  it("writes a whole amount in the shop's currency, currency first", () => {
    expect(formatDashboardMoney(12500)).toBe(`${CUR} 12,500`)
  })

  it('rounds to a whole amount', () => {
    expect(formatDashboardMoney(1234.56)).toBe(`${CUR} 1,235`)
  })

  it('puts the sign of a net loss before the currency', () => {
    expect(formatDashboardMoney(-800)).toBe(`−${CUR} 800`)
  })
})

describe('BarList', () => {
  it('writes money bars through the dashboard format and counts as plain numbers', () => {
    const { unmount } = render(<BarList kind="money" items={[{ label: 'June', value: 4200.4 }]} />)
    expect(screen.getByText(`${CUR} 4,200`)).toBeInTheDocument()
    unmount()
    render(<BarList items={[{ label: 'Dives', value: 1200 }]} />)
    expect(screen.getByText('1,200')).toBeInTheDocument()
  })
})
