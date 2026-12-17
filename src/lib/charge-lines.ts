// Fundive — the itemized charge lines of a booking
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

// The one builder of a booking's charge lines: their order, their labels, and
// which are dropped for being zero. create-registration builds the lines it
// freezes onto a booking with it, from catalog prices, so the breakdown always
// adds up to the total it bills; the register forms build their preview with
// it. No imports, so the edge functions load it: the labels that are
// translated come in as an argument, from whichever catalog the caller has.

/** The translated labels, as `chargeLines` in src/i18n/messages. */
export interface ChargeLabels {
  base: string
  nondiverBase: (label: string) => string
  transport: string
  /** A one-way ride: there only, or back only (issue #22). */
  transportOut: string
  transportBack: string
  nitroxCourse: string
}

export type ChargeKind =
  | 'base'
  | 'gear'
  | 'room'
  | 'addon'
  | 'transport'
  | 'nitrox_course'
  | 'surcharge'
  | 'adjustment'

/** One line of a booking's itemized charge breakdown. Snapshotted into
 *  bookings.details.charges at registration so later catalog price changes
 *  can't retroactively alter what a diver was charged. */
export interface ChargeLine {
  kind: ChargeKind
  label: string
  amount: number
}

export interface BuildChargesInput {
  base: number
  /** The non-diver option this person registered under, if any. Its name
   *  labels the base line, so the breakdown says what the fee was for. */
  nondiverLabel?: string | null
  /** Per-item gear lines; `amount` is the item's price already multiplied by
   *  the number of dive days. */
  gear?: Array<{ item: string; amount: number }>
  /** Dive-day count, only used to suffix gear labels (" (x3 days)"). */
  gearDays?: number
  /** `listed` is the price the shop lists the item at in another currency,
   *  "USD 30" (listedPrice in src/lib/money): the line names it, and is still
   *  charged `amount`, in the shop's currency. */
  room?: { label: string; amount: number; listed?: string | null } | null
  addons?: Array<{ label: string; amount: number; listed?: string | null }>
  transport?: number
  /** The ride's leg when it is one way, for its label: 'out' (there only) or
   *  'back' (back only). Null or absent is the round trip. */
  transportLeg?: 'out' | 'back' | null
  nitroxCourse?: number
  surcharge?: { label: string; amount: number } | null
}

/**
 * Assemble the ordered charge lines from already-resolved amounts. Fed by
 * create-registration (the lines frozen onto the booking), the register forms
 * (their preview) and resolveCharges (old bookings with no frozen lines).
 * Base is always shown; every other line is dropped when it's zero/empty.
 */
export function buildChargeLines(input: BuildChargesInput, labels: ChargeLabels): ChargeLine[] {
  const baseLabel = input.nondiverLabel ? labels.nondiverBase(input.nondiverLabel) : labels.base
  const lines: ChargeLine[] = [{ kind: 'base', label: baseLabel, amount: input.base }]
  const daySuffix = input.gearDays && input.gearDays > 1 ? ` (x${input.gearDays} days)` : ''
  for (const g of input.gear ?? []) {
    if (g.amount > 0) lines.push({ kind: 'gear', label: `Gear: ${g.item}${daySuffix}`, amount: g.amount })
  }
  if (input.room && input.room.amount > 0) {
    lines.push({ kind: 'room', label: `Room: ${input.room.label}${listedSuffix(input.room.listed)}`, amount: input.room.amount })
  }
  for (const a of input.addons ?? []) {
    if (a.amount > 0) lines.push({ kind: 'addon', label: `Add-on: ${a.label}${listedSuffix(a.listed)}`, amount: a.amount })
  }
  if (input.transport && input.transport > 0) {
    const label = input.transportLeg === 'out' ? labels.transportOut
      : input.transportLeg === 'back' ? labels.transportBack
      : labels.transport
    lines.push({ kind: 'transport', label, amount: input.transport })
  }
  if (input.nitroxCourse && input.nitroxCourse > 0) {
    lines.push({ kind: 'nitrox_course', label: labels.nitroxCourse, amount: input.nitroxCourse })
  }
  if (input.surcharge && input.surcharge.amount > 0) {
    lines.push({ kind: 'surcharge', label: input.surcharge.label, amount: input.surcharge.amount })
  }
  return lines
}

/** " (USD 30)" after a line's label, beside the amount it is charged in the
 *  shop's currency; nothing for an item listed in the shop's own. */
function listedSuffix(listed: string | null | undefined): string {
  return listed ? ` (${listed})` : ''
}

export function chargesTotal(lines: ChargeLine[]): number {
  return lines.reduce((s, l) => s + l.amount, 0)
}
