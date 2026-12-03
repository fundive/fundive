// Fundive — tests for Manage → Nitrox & gear prices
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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AdminPricingPage } from './AdminPricingPage'
import { CONFIG_PRICING } from '../../lib/pricing-defaults'
import { siteConfig } from '../../config/site'
import { t } from '../../i18n'

const pp = t.admin.pricing
const cur = siteConfig.locale.currency

const { fetchShopPricingRow, saveShopPricing, refresh, toastError } = vi.hoisted(() => ({
  fetchShopPricingRow: vi.fn(),
  saveShopPricing: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('../../lib/shop-pricing', () => ({
  fetchShopPricingRow: (...a: unknown[]) => fetchShopPricingRow(...a),
  saveShopPricing: (...a: unknown[]) => saveShopPricing(...a),
}))
vi.mock('../../hooks/useToast', () => ({
  useToast: () => ({ success: vi.fn(), error: toastError, info: vi.fn() }),
}))
vi.mock('../../hooks/useShopPricing', () => ({
  useShopPricing: () => ({ pricing: CONFIG_PRICING, loading: false, refresh }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  saveShopPricing.mockResolvedValue(undefined)
})

describe('AdminPricingPage', () => {
  it("shows the config's prices as placeholders when the shop has set none", async () => {
    fetchShopPricingRow.mockResolvedValue(null)
    render(<AdminPricingPage />)
    const fee = await screen.findByLabelText(pp.nitroxFee(cur))
    expect(fee).toHaveValue(null)
    expect(fee).toHaveAttribute('placeholder', String(CONFIG_PRICING.nitroxCourseFee))
    expect(screen.getByLabelText('BCD')).toHaveAttribute('placeholder', String(CONFIG_PRICING.gearPrices.BCD))
  })

  it('saves what the admin typed, blanks as no override, and refreshes the prices in force', async () => {
    fetchShopPricingRow.mockResolvedValue({ nitrox_course_fee: 5000, nitrox_course_deposit: null, gear_prices: { Fins: 8 } })
    const user = userEvent.setup()
    render(<AdminPricingPage />)

    expect(await screen.findByLabelText(pp.nitroxFee(cur))).toHaveValue(5000)
    await user.type(screen.getByLabelText(pp.nitroxDeposit(cur)), '1200')
    await user.type(screen.getByLabelText('BCD'), '40')
    await user.clear(screen.getByLabelText('Fins'))
    await user.click(screen.getByRole('button', { name: pp.save }))

    await waitFor(() => expect(saveShopPricing).toHaveBeenCalledWith({
      nitrox_course_fee: 5000, nitrox_course_deposit: 1200, gear_prices: { BCD: 40 },
    }))
    expect(refresh).toHaveBeenCalled()
  })

  // A blank form saved after a failed read would erase every price the shop set.
  it('shows no form when the read fails, and retries on request', async () => {
    fetchShopPricingRow.mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ nitrox_course_fee: 5000, nitrox_course_deposit: null, gear_prices: {} })
    const user = userEvent.setup()
    render(<AdminPricingPage />)

    expect(await screen.findByRole('alert')).toHaveTextContent(pp.loadFailed)
    expect(screen.queryByRole('button', { name: pp.save })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: pp.retry }))
    expect(await screen.findByLabelText(pp.nitroxFee(cur))).toHaveValue(5000)
  })

  it('refuses a negative price without saving', async () => {
    fetchShopPricingRow.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<AdminPricingPage />)
    await user.type(await screen.findByLabelText('BCD'), '-5')
    await user.click(screen.getByRole('button', { name: pp.save }))
    expect(toastError).toHaveBeenCalledWith(pp.notAPrice)
    expect(saveShopPricing).not.toHaveBeenCalled()
  })
})
