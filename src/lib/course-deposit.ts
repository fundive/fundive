// Fundive — what a course add-on adds to a booking's deposit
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

// A course taken alongside a booking (a Deep specialty on a dive, the nitrox
// course) comes with its own PADI eLearning, which the shop buys before the
// diver arrives. So a course raises the booking's deposit: by the deposit the
// shop set for it (the eLearning cost), or by its full price when none is set.
// The nitrox course's deposit is a shop price (ShopPricing in ./pricing.ts);
// a course add-on's is on its catalog row, read here.
// Only a booking that takes a deposit at all is affected; one paid in full has
// already paid for the course.
//
// Read by create-registration (the authoritative money) and the register
// forms (the preview), so it has no imports: the edge functions load it too.

export const ADDON_KINDS = ['gear', 'course', 'other'] as const
export type AddonKind = typeof ADDON_KINDS[number]

/** What one add-on adds to the deposit: nothing unless it is a course. */
export function addonDeposit(addon: {
  kind?: string | null
  price: number | null
  deposit_amount?: number | null
}): number {
  if (addon.kind !== 'course') return 0
  return Math.max(0, addon.deposit_amount ?? addon.price ?? 0)
}
