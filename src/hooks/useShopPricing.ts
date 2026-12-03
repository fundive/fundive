// Fundive — the shop's prices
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

import { useContext } from 'react'
import { ShopPricingContext, type ShopPricingValue } from './shop-pricing-context'
import { CONFIG_PRICING } from '../lib/pricing-defaults'

/**
 * The prices the shop charges: the nitrox course's fee and deposit, and the
 * daily price of each rental item. Outside a provider, the config's prices,
 * as useShopProfile falls back to the config's profile.
 */
export function useShopPricing(): ShopPricingValue {
  const ctx = useContext(ShopPricingContext)
  if (ctx) return ctx
  return { pricing: CONFIG_PRICING, loading: false, failed: false, refresh: async () => {} }
}
