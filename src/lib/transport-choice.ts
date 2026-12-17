// Fundive — the ride question: round trip, one way, or none, and what each costs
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
import type { AppEvent, BookingDetails, TransportLeg } from '../types/database'
import { canRequestRide, type RideSeats } from './event-vehicles'

// The ride question's answers, and what each costs and needs, for both
// registration forms. A diver rides the round trip, there only, back only, or
// not at all; the one-way answers exist only on an event with
// one_way_transport (issue #22). The edge function create-registration prices
// the same way from the same columns, so the preview and the bill agree.

/**
 * The rides the question offers: null is the round trip. An event offering
 * one-way rides offers all three. An event that has stopped offering them
 * still offers a booking being edited the one-way ride it was booked on, so
 * the edit keeps that ride and its price; the database keeps that leg too.
 */
export function offeredRides(
  event: Pick<AppEvent, 'one_way_transport'>,
  booked?: BookingDetails | null,
): Array<TransportLeg | null> {
  if (event.one_way_transport) return [null, 'out', 'back']
  const kept = booked?.transportation === true ? booked.transport_leg : undefined
  return kept === 'out' || kept === 'back' ? [null, kept] : [null]
}

/** The legs a ride takes: the round trip takes both. */
function legsOf(leg: TransportLeg | null): TransportLeg[] {
  return leg ? [leg] : ['out', 'back']
}

/** What the ride costs on top of the event: the tier's one-way price for a
 *  one-way ride (the round-trip price when the tier sets none), the
 *  round-trip price otherwise. 0 means included. */
export function transportPriceFor(
  event: Pick<AppEvent, 'transport_price' | 'transport_one_way_price'>,
  leg: TransportLeg | null,
): number {
  const price = leg ? event.transport_one_way_price ?? event.transport_price : event.transport_price
  return Math.max(0, price ?? 0)
}

/** Riders already holding a seat on the legs this ride takes: the busier of
 *  the two for a round trip. */
export function seatsClaimedOn(seats: RideSeats, leg: TransportLeg | null): number {
  return Math.max(...legsOf(leg).map(l => (l === 'out' ? seats.claimedOut : seats.claimedBack)))
}

/** Free seats on the legs this ride takes. */
export function seatsLeftOn(seats: RideSeats, leg: TransportLeg | null): number {
  return Math.max(0, seats.capacity - seatsClaimedOn(seats, leg))
}

/** The legs a stored booking already rides: what a diver editing it keeps
 *  without needing a free seat. */
export function heldLegs(details: BookingDetails | null | undefined): Set<TransportLeg> {
  if (details?.transportation !== true) return new Set()
  return new Set(legsOf(details.transport_leg ?? null))
}

/** Whether the form offers this ride without the waitlist: see
 *  canRequestRide. Seats not loaded yet fail open. */
export function rideOpenFor(
  seats: RideSeats | null | undefined,
  leg: TransportLeg | null,
  held: Set<TransportLeg> = new Set(),
): boolean {
  if (!seats) return true
  return canRequestRide({
    capacity: seats.capacity,
    claimed: seatsClaimedOn(seats, leg),
    alreadyHasRide: legsOf(leg).every(l => held.has(l)),
  })
}

/** The booking details for an answer. A leg is only sent with a ride, and
 *  only one of the rides offered (offeredRides); the database drops any
 *  other too. */
export function transportDetails(
  needsTransport: boolean | null,
  leg: TransportLeg | null,
  offered: Array<TransportLeg | null>,
): Pick<BookingDetails, 'transportation' | 'transport_leg'> {
  const transportation = needsTransport === true
  return transportation && leg && offered.includes(leg)
    ? { transportation, transport_leg: leg }
    : { transportation }
}
