// Fundive — the ride question on the registration forms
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
import type { ReactNode } from 'react'
import { t } from '../../i18n'
import { formatMoney } from '../../lib/money'
import type { RideSeats } from '../../lib/event-vehicles'
import { rideOpenFor, seatsLeftOn, transportPriceFor } from '../../lib/transport-choice'
import type { AppEvent, TransportLeg } from '../../types/database'

type RideEvent = Pick<AppEvent, 'transport_price' | 'transport_one_way_price' | 'currency'>

interface Props {
  /** The radio group's name: one per event on a form. */
  name: string
  event: RideEvent
  needsTransport: boolean | null
  leg: TransportLeg | null
  /** The rides on offer, from offeredRides: null is the round trip. */
  rides: Array<TransportLeg | null>
  onChange: (needsTransport: boolean, leg: TransportLeg | null) => void
  /** The run's seat tally; null or undefined while loading, which offers
   *  every ride. */
  seats: RideSeats | null | undefined
  /** The legs the booking being edited already rides. */
  held?: Set<TransportLeg>
  /** The single form's wording, or the multi-event form's tighter one. */
  variant: 'solo' | 'multi'
}

/**
 * "Do you need a ride?" On an event offering one-way rides the diver may also
 * ride there only or back only; each ride shows its price and its seats, and a
 * full one can still be picked, onto the ride waitlist. The form owns the
 * answer and the booking details it makes (src/lib/transport-choice.ts).
 */
export function TransportQuestion({ name, event, needsTransport, leg, rides: offered, onChange, seats, held, variant }: Props) {
  const tr = t.register.transport
  const solo = variant === 'solo'
  const label = (l: TransportLeg | null): string =>
    l === 'out' ? tr.outOnly
      : l === 'back' ? tr.backOnly
        : offered.length > 1 ? (solo ? tr.roundTripSolo : t.register.multi.transportRoundTrip)
          : (solo ? tr.yesSolo : t.register.multi.transportYes)
  const rides = offered.map(l => ({ leg: l, label: label(l) }))

  const rideOption = (ride: { leg: TransportLeg | null; label: string }): ReactNode => {
    const price = transportPriceFor(event, ride.leg)
    const open = rideOpenFor(seats, ride.leg, held)
    const picked = needsTransport === true && leg === ride.leg
    const waitlisted = picked && !open
    return (
      <label key={ride.leg ?? 'round'} className="flex gap-2 text-sm font-medium items-start text-brand-950">
        <input
          type="radio" name={name} checked={picked}
          onChange={() => onChange(true, ride.leg)}
          className="accent-brand-900 mt-1"
        />
        <span className="flex-1">
          <span className="block">{ride.label}</span>
          {price > 0 && (
            <span className="block text-xs text-brand-950 font-medium">{tr.surcharge(formatMoney(price, event.currency))}</span>
          )}
          {price <= 0 && open && (
            <span className="block text-xs text-brand-950 font-medium">{tr.included}</span>
          )}
          {open && seats != null && seats.capacity > 0 && (
            <span className="block text-xs text-brand-950/70 font-medium">{tr.seatsLeft(seatsLeftOn(seats, ride.leg))}</span>
          )}
          {!open && (
            <span className={`block text-xs font-semibold ${waitlisted ? 'text-amber-700' : 'text-brand-950/70'}`}>
              {seats != null && seats.capacity > 0
                ? (solo ? tr.rideFullSolo : t.register.multi.rideFull)
                : tr.rideNotSetup}{' '}
              {waitlisted
                ? (solo ? tr.waitlistedSolo : t.register.multi.rideWaitlisted)
                : tr.selectToWaitlist}
            </span>
          )}
        </span>
      </label>
    )
  }

  return (
    <fieldset className={solo ? 'space-y-2' : 'space-y-1'}>
      <legend className={`${solo ? 'text-sm' : 'text-xs'} font-semibold text-brand-900`}>{tr.legend}</legend>
      {rides.map(rideOption)}
      <label className="flex gap-2 text-sm text-brand-950 font-medium items-start">
        <input
          type="radio" name={name} checked={needsTransport === false}
          onChange={() => onChange(false, null)}
          className="accent-brand-900 mt-1"
        />
        <span className="flex-1">
          {solo ? (
            <>
              <span className="block">{tr.noSolo}</span>
              <span className="block text-xs text-brand-950 font-medium">{tr.noSoloDetail}</span>
            </>
          ) : t.register.multi.transportNo}
        </span>
      </label>
    </fieldset>
  )
}
