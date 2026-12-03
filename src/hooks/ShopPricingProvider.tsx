// Fundive — the shop's prices, read once for the whole tree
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

import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { loadShopPricing } from '../lib/shop-pricing'
import { CONFIG_PRICING } from '../lib/pricing-defaults'
import type { ShopPricing } from '../lib/pricing'
import { ShopPricingContext } from './shop-pricing-context'

// One read at the top, as ShopProfileProvider does, and not gating the app on
// it: until the row lands every form shows the config's prices, but holds
// Confirm (loading), and a failed read holds it until a retry succeeds (failed),
// since create-registration bills the shop's prices, not these.

export function ShopPricingProvider({ children }: { children: ReactNode }) {
  const [pricing, setPricing] = useState(CONFIG_PRICING)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const apply = useCallback((p: ShopPricing) => { setPricing(p); setFailed(false); setLoading(false) }, [])
  const fail = useCallback(() => { setFailed(true); setLoading(false) }, [])

  // A refresh after an admin save, or a retry from a form.
  const refresh = useCallback(() => loadShopPricing().then(apply, fail), [apply, fail])

  useEffect(() => {
    let canceled = false
    loadShopPricing().then(
      p => { if (!canceled) apply(p) },
      () => { if (!canceled) fail() },
    )
    return () => { canceled = true }
  }, [apply, fail])

  return (
    <ShopPricingContext.Provider value={{ pricing, loading, failed, refresh }}>
      {children}
    </ShopPricingContext.Provider>
  )
}
