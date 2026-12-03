// Fundive — reading and saving the prices the shop sets in the app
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

import { supabase } from './supabase'
import { siteConfig } from '../config/site'
import { resolveShopPricing, type ShopPricing, type ShopPricingRow } from './pricing'

/**
 * The prices the shop charges: its overrides over the config's. Throws when
 * the read fails, so a form never quotes the config's prices while
 * create-registration bills the shop's.
 */
export async function loadShopPricing(): Promise<ShopPricing> {
  return resolveShopPricing(await fetchShopPricingRow(), siteConfig.business)
}

/**
 * As loadShopPricing, but a failed read gives the config's prices. Only for
 * reconstructing an old booking's breakdown on display, where an approximate
 * line is better than none and nothing is billed from it.
 */
export async function fetchShopPricing(): Promise<ShopPricing> {
  try {
    return await loadShopPricing()
  } catch {
    return resolveShopPricing(null, siteConfig.business)
  }
}

/**
 * The row as stored: what the shop overrode, null where it didn't, or null
 * when there is no row. Throws when the read fails: a failure must not look
 * like a shop that set nothing, or saving the blank form would erase its prices.
 */
export async function fetchShopPricingRow(): Promise<ShopPricingRow | null> {
  const { data, error } = await supabase
    .from('shop_pricing')
    .select('nitrox_course_fee, nitrox_course_deposit, gear_prices')
    .maybeSingle()
  if (error) throw error
  return (data as ShopPricingRow | null) ?? null
}

export async function saveShopPricing(row: ShopPricingRow): Promise<void> {
  const { error } = await supabase
    .from('shop_pricing')
    .update({
      nitrox_course_fee: row.nitrox_course_fee,
      nitrox_course_deposit: row.nitrox_course_deposit,
      gear_prices: (row.gear_prices ?? {}) as Record<string, number>,
    })
    .eq('singleton', true)
  if (error) throw error
}
