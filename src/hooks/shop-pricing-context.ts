// Fundive — the shop's prices, shared through the tree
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

import { createContext } from 'react'
import type { ShopPricing } from '../lib/pricing'

// Split from ShopPricingProvider.tsx for react-refresh's "only export
// components" rule, as shop-profile-context.ts is.

export interface ShopPricingValue {
  pricing: ShopPricing
  /** True until the first read lands; the config's prices show meanwhile. */
  loading: boolean
  /** The last read failed: the prices shown are the config's, which the server
   *  may not bill. A form mustn't take a booking on them; refresh to retry. */
  failed: boolean
  /** Re-read after an admin edit at Manage → Nitrox & gear prices. */
  refresh: () => Promise<void>
}

export const ShopPricingContext = createContext<ShopPricingValue | null>(null)
