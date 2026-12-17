import { describe, it, expect } from 'vitest'
import {
  heldLegs, offeredRides, rideOpenFor, seatsClaimedOn, seatsLeftOn, transportDetails, transportPriceFor,
} from './transport-choice'
import type { RideSeats } from './event-vehicles'

const seats = (over: Partial<RideSeats> = {}): RideSeats => ({
  seats: 6, staff: 1, capacity: 5, claimed: 4, claimedOut: 4, claimedBack: 2, available: 1, ...over,
})

describe('transportPriceFor', () => {
  it('charges the round-trip price for the round trip', () => {
    expect(transportPriceFor({ transport_price: 800, transport_one_way_price: 500 }, null)).toBe(800)
  })

  it('charges the one-way price either way', () => {
    const ev = { transport_price: 800, transport_one_way_price: 500 }
    expect(transportPriceFor(ev, 'out')).toBe(500)
    expect(transportPriceFor(ev, 'back')).toBe(500)
  })

  it('falls back to the round-trip price when the tier sets no one-way price', () => {
    expect(transportPriceFor({ transport_price: 800, transport_one_way_price: null }, 'out')).toBe(800)
  })

  it('reads no price at all as included', () => {
    expect(transportPriceFor({ transport_price: null, transport_one_way_price: null }, 'back')).toBe(0)
    expect(transportPriceFor({ transport_price: null, transport_one_way_price: null }, null)).toBe(0)
  })

  it('lets a one-way ride be included while the round trip costs extra', () => {
    expect(transportPriceFor({ transport_price: 800, transport_one_way_price: 0 }, 'out')).toBe(0)
  })
})

describe('seats per leg', () => {
  it('counts the round trip against the busier leg', () => {
    expect(seatsClaimedOn(seats(), null)).toBe(4)
    expect(seatsLeftOn(seats(), null)).toBe(1)
  })

  it('counts a one-way ride against its own leg only', () => {
    expect(seatsClaimedOn(seats(), 'out')).toBe(4)
    expect(seatsClaimedOn(seats(), 'back')).toBe(2)
    expect(seatsLeftOn(seats(), 'back')).toBe(3)
  })

  it('never reports fewer than no seats left', () => {
    expect(seatsLeftOn(seats({ claimedOut: 9 }), 'out')).toBe(0)
  })
})

describe('rideOpenFor', () => {
  const fullOut = seats({ claimed: 5, claimedOut: 5, claimedBack: 2 })

  it('offers every ride while the seats are still loading', () => {
    expect(rideOpenFor(null, 'out')).toBe(true)
    expect(rideOpenFor(undefined, null)).toBe(true)
  })

  it('closes a ride whose leg is full, and only that one', () => {
    expect(rideOpenFor(fullOut, 'out')).toBe(false)
    expect(rideOpenFor(fullOut, null)).toBe(false)
    expect(rideOpenFor(fullOut, 'back')).toBe(true)
  })

  it('keeps a full leg open to a diver whose booking already rides it', () => {
    expect(rideOpenFor(fullOut, 'out', new Set(['out', 'back']))).toBe(true)
    expect(rideOpenFor(fullOut, null, new Set(['out', 'back']))).toBe(true)
  })

  it('does not let a back-only booking claim a full way out by switching', () => {
    expect(rideOpenFor(fullOut, null, new Set(['back']))).toBe(false)
  })

  it('offers every ride before any car is assigned', () => {
    expect(rideOpenFor(seats({ capacity: 0, claimedOut: 3 }), 'out')).toBe(true)
  })
})

describe('heldLegs', () => {
  it('holds both legs for a round trip', () => {
    expect(heldLegs({ transportation: true })).toEqual(new Set(['out', 'back']))
  })

  it('holds one leg for a one-way ride', () => {
    expect(heldLegs({ transportation: true, transport_leg: 'back' })).toEqual(new Set(['back']))
  })

  it('holds nothing without a ride', () => {
    expect(heldLegs({ transportation: false, transport_leg: 'out' })).toEqual(new Set())
    expect(heldLegs(null)).toEqual(new Set())
  })
})

describe('offeredRides', () => {
  it('offers all three rides on an event offering one-way rides', () => {
    expect(offeredRides({ one_way_transport: true })).toEqual([null, 'out', 'back'])
  })

  it('offers only the round trip on an event that does not', () => {
    expect(offeredRides({ one_way_transport: false })).toEqual([null])
  })

  it('keeps the one-way ride a booking was made on after the event stops offering them', () => {
    expect(offeredRides({ one_way_transport: false }, { transportation: true, transport_leg: 'back' })).toEqual([null, 'back'])
    // Without the ride, there is no leg to keep.
    expect(offeredRides({ one_way_transport: false }, { transportation: false, transport_leg: 'back' })).toEqual([null])
  })
})

describe('transportDetails', () => {
  const all = [null, 'out', 'back'] as const
  it('sends a leg with a one-way ride that is offered', () => {
    expect(transportDetails(true, 'out', [...all])).toEqual({ transportation: true, transport_leg: 'out' })
  })

  it('sends no leg for the round trip', () => {
    expect(transportDetails(true, null, [...all])).toEqual({ transportation: true })
  })

  it('sends no leg for a one-way ride that is not offered', () => {
    expect(transportDetails(true, 'back', [null])).toEqual({ transportation: true })
    expect(transportDetails(true, 'back', [null, 'out'])).toEqual({ transportation: true })
  })

  it('sends no leg, and no ride, when the diver gets there themselves or has not answered', () => {
    expect(transportDetails(false, 'out', [...all])).toEqual({ transportation: false })
    expect(transportDetails(null, null, [...all])).toEqual({ transportation: false })
  })
})
