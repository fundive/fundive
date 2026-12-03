// Fundive — the prices a booking is charged at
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

// The nitrox course's fee and deposit, and the daily price of each rental item.
// fundive.config.ts sets them; the shop overrides any of them from the app
// (Manage → Nitrox & gear prices, the `shop_pricing` row). This merges the two, and is read
// by create-registration (the authoritative money) and, through
// ShopPricingProvider, by the register forms (the preview), so they charge the
// same. No imports: the edge functions load it too.

export interface ShopPricing {
  nitroxCourseFee: number
  /** What taking the nitrox course adds to a booking's deposit (its eLearning). */
  nitroxCourseDeposit: number
  /** Rental item → daily price. Exactly the items the config rents. */
  gearPrices: Record<string, number>
}

/** The `shop_pricing` row: every field an override, null for none. */
export interface ShopPricingRow {
  nitrox_course_fee: number | null
  nitrox_course_deposit: number | null
  gear_prices: Record<string, unknown> | null
}

/** The config half: `business` in fundive.config.ts. */
export interface ConfigPricing {
  nitroxCourseFee: number
  /** Omitted: the course adds its whole fee to the deposit. */
  nitroxCourseDeposit?: number
  gearPrices: Record<string, number>
}

const price = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

/**
 * The shop's override where it set one, the config's value otherwise.
 *
 * Which items are rented comes from the config alone: an override for an item
 * the config doesn't rent is ignored, because the list of rentable items is part
 * of how the app is built (the packing list and profile checklist), not a price.
 * An unset deposit falls back to the config's, then to the whole fee, so a shop
 * that raises the fee in the app and never set a deposit still collects it all.
 */
export function resolveShopPricing(row: ShopPricingRow | null | undefined, config: ConfigPricing): ShopPricing {
  const nitroxCourseFee = price(row?.nitrox_course_fee) ?? config.nitroxCourseFee
  const nitroxCourseDeposit = price(row?.nitrox_course_deposit) ?? config.nitroxCourseDeposit ?? nitroxCourseFee
  const gearPrices: Record<string, number> = {}
  for (const [item, fallback] of Object.entries(config.gearPrices)) {
    gearPrices[item] = price(row?.gear_prices?.[item]) ?? fallback
  }
  return { nitroxCourseFee, nitroxCourseDeposit, gearPrices }
}
