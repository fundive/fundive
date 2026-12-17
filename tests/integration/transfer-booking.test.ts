// Fundive — integration tests for moving a booking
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

// Integration tests for moving a booking to a like-for-like event
// (20261203100000). What we lock in:
//   1. The booking keeps its id, money and details; only its event changes, and
//      attend_days (days of the old course) is cleared.
//   2. Onto a full event it joins the waitlist; a waitlisted booking moving onto
//      an event with room becomes pending.
//   3. What leaving an event sets off: the old event's seat goes to its
//      waitlist, a pending offer the booking held expires (and its seat passes
//      on), packing ticks for the old days are cleared, both events' titles
//      recount, and the ride seat is re-judged on the new event.
//   4. booking_transfer_targets lists only like-for-like, upcoming, live events
//      the diver isn't already on, and flags the full ones.
//   5. Every rule is enforced in the database, not just the SPA.
import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import {
  adminClient, userClient, createTestUser, deleteTestUser,
  type TestUser,
} from './helpers'

const admin = adminClient()
let adminUser: TestUser
let diver: TestUser
let other: TestUser
let third: TestUser
const cleanupEvents: string[] = []
const cleanupVehicles: string[] = []

// Days ahead of today, so every event is upcoming whatever day the suite runs.
const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10)

async function makeEvent(fields: Record<string, unknown> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const { error } = await admin.from('events' as never).insert({
    id, kind: 'dive', admin_title: 'Transfer test dive', display_title: 'Transfer test dive',
    start_date: day(10), end_date: day(10), start_time: '09:00:00',
    ...fields,
  } as never)
  if (error) throw new Error(`makeEvent failed: ${error.message}`)
  cleanupEvents.push(id)
  return id
}

async function makeBooking(
  userId: string, eventId: string, status = 'confirmed', details: Record<string, unknown> = { total: 3000 },
): Promise<string> {
  const { data, error } = await admin.from('bookings').insert({
    user_id: userId, event_id: eventId, status, details,
  } as never).select('id').single()
  if (error) throw new Error(`makeBooking failed: ${error.message}`)
  return (data as { id: string }).id
}

async function bookingRow(id: string) {
  const { data } = await admin.from('bookings').select('*').eq('id', id).single()
  return data as unknown as Record<string, unknown> & { details: Record<string, unknown> }
}

async function asAdmin() {
  return userClient(adminUser.email, adminUser.password)
}

beforeAll(async () => {
  adminUser = await createTestUser(admin, { role: 'admin' })
  diver = await createTestUser(admin, { role: 'diver' })
  other = await createTestUser(admin, { role: 'diver' })
  third = await createTestUser(admin, { role: 'diver' })
})

afterAll(async () => {
  for (const id of cleanupEvents) await admin.from('events' as never).delete().eq('id', id)
  for (const id of cleanupVehicles) await admin.from('vehicles').delete().eq('id', id)
  for (const u of [adminUser, diver, other, third]) if (u) await deleteTestUser(admin, u.id)
})

describe('transfer_booking', () => {
  it('moves the booking itself: same id, same money, new event', async () => {
    const from = await makeEvent()
    const to = await makeEvent({ start_date: day(11), end_date: day(11) })
    const id = await makeBooking(diver.id, from, 'confirmed', { total: 3000, deposit: 1000, gear: { rent: true, items: ['BCD'] } })

    const api = await asAdmin()
    const { data, error } = await api.rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)
    expect(error).toBeNull()
    expect(data).toBe('confirmed')

    const row = await bookingRow(id)
    expect(row.event_id).toBe(to)
    expect(row.status).toBe('confirmed')
    expect(row.details).toMatchObject({ total: 3000, deposit: 1000, gear: { rent: true, items: ['BCD'] } })
  })

  it('clears attend_days, which listed days of the old course', async () => {
    const from = await makeEvent({ kind: 'course', admin_title: 'Open Water', start_date: null, end_date: null, course_days: [day(10), day(11)] })
    const to = await makeEvent({ kind: 'course', admin_title: 'Open Water', start_date: null, end_date: null, course_days: [day(20), day(21)] })
    const id = await makeBooking(diver.id, from)
    await admin.from('bookings').update({ attend_days: [day(10)] } as never).eq('id', id)

    const { error } = await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)
    expect(error).toBeNull()
    expect((await bookingRow(id)).attend_days).toBeNull()
  })

  it('puts the booking on the waitlist when the event it moves to is full', async () => {
    const from = await makeEvent()
    const to = await makeEvent({ start_date: day(12), end_date: day(12), capacity: 1 })
    await makeBooking(other.id, to, 'confirmed')
    const id = await makeBooking(diver.id, from, 'confirmed')

    const { data } = await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)
    expect(data).toBe('waitlisted')
    expect((await bookingRow(id)).status).toBe('waitlisted')
  })

  it('makes a waitlisted booking pending when it moves to an event with room', async () => {
    const from = await makeEvent({ fully_booked: true })
    const to = await makeEvent({ start_date: day(12), end_date: day(12) })
    const id = await makeBooking(diver.id, from, 'waitlisted')

    const { data } = await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)
    expect(data).toBe('pending')
  })

  it('offers the seat it leaves to the old event\'s waitlist', async () => {
    const from = await makeEvent({ capacity: 1 })
    const to = await makeEvent({ start_date: day(12), end_date: day(12) })
    const id = await makeBooking(diver.id, from, 'confirmed')
    const waiting = await makeBooking(other.id, from, 'waitlisted')

    await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)

    const { data: offers } = await admin.from('waitlist_offers').select('status').eq('booking_id', waiting)
    expect(offers).toEqual([{ status: 'pending' }])
  })

  it('voids a pending offer the booking held, and passes that seat to the next in line', async () => {
    const from = await makeEvent({ capacity: 1 })
    const to = await makeEvent({ start_date: day(12), end_date: day(12) })
    const seated = await makeBooking(third.id, from, 'confirmed')
    const id = await makeBooking(diver.id, from, 'waitlisted')
    await new Promise(r => setTimeout(r, 20))
    const next = await makeBooking(other.id, from, 'waitlisted')
    // The seated diver cancels: the diver being moved is first in line and gets the offer.
    await admin.from('bookings').update({ status: 'cancelled' } as never).eq('id', seated)

    await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)

    const { data: held } = await admin.from('waitlist_offers').select('status').eq('booking_id', id)
    expect(held).toEqual([{ status: 'expired' }])
    const { data: passed } = await admin.from('waitlist_offers').select('status').eq('booking_id', next)
    expect(passed).toEqual([{ status: 'pending' }])
  })

  it('clears packing ticks, which were for the old event\'s days', async () => {
    const from = await makeEvent()
    const to = await makeEvent({ start_date: day(12), end_date: day(12) })
    const id = await makeBooking(diver.id, from)
    await admin.from('packed_pieces').insert({ pack_day: day(9), booking_id: id, item: 'BCD' } as never)

    await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)

    const { data } = await admin.from('packed_pieces').select('item').eq('booking_id', id)
    expect(data).toEqual([])
  })

  it('recounts both events\' capacity titles', async () => {
    const from = await makeEvent({ capacity: 1 })
    const to = await makeEvent({ start_date: day(12), end_date: day(12), capacity: 2 })
    const id = await makeBooking(diver.id, from, 'confirmed')
    const title = async (eventId: string) =>
      ((await admin.from('events' as never).select('display_title').eq('id', eventId).single()).data as unknown as { display_title: string }).display_title
    const fromBefore = await title(from)
    const toBefore = await title(to)

    await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)

    expect(await title(from)).not.toBe(fromBefore)
    expect(await title(to)).not.toBe(toBefore)
  })

  it('re-judges the ride seat against the new event\'s van', async () => {
    const from = await makeEvent()
    const to = await makeEvent({ start_date: day(13), end_date: day(13) })
    const { data: car } = await admin.from('vehicles')
      .insert({ name: 'Transfer test car', passenger_seats: 1 } as never).select('id').single()
    const carId = (car as { id: string }).id
    cleanupVehicles.push(carId)
    await admin.from('event_vehicles').insert({ vehicle_id: carId, event_id: to } as never)
    await makeBooking(other.id, to, 'confirmed', { transportation: true })
    const id = await makeBooking(diver.id, from, 'confirmed', { transportation: true })
    expect((await bookingRow(id)).details.ride_waitlisted).toBe(false)

    await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)

    expect((await bookingRow(id)).details.ride_waitlisted).toBe(true)
  })

  describe('refuses', () => {
    async function refused(bookingId: string, eventId: string, message: RegExp) {
      const { error } = await (await asAdmin()).rpc('transfer_booking' as never, { p_booking: bookingId, p_event_id: eventId } as never)
      expect(error?.message).toMatch(message)
    }

    it('a different kind of event', async () => {
      const id = await makeBooking(diver.id, await makeEvent())
      await refused(id, await makeEvent({ kind: 'adventure', start_date: day(12), end_date: day(12) }), /same kind of event/)
    })

    it('a different price tier', async () => {
      const { data: tiers } = await admin.from('prices' as never).select('id').limit(1)
      const tier = (tiers as Array<{ id: string }> | null)?.[0]?.id
      expect(tier).toBeTruthy()
      const id = await makeBooking(diver.id, await makeEvent())
      await refused(id, await makeEvent({ price: tier, start_date: day(12), end_date: day(12) }), /same price/)
    })

    it('a different course', async () => {
      const course = (title: string, d: number) => makeEvent({ kind: 'course', admin_title: title, start_date: null, end_date: null, course_days: [day(d)] })
      const id = await makeBooking(diver.id, await course('Open Water', 10))
      await refused(id, await course('Advanced', 20), /same kind of event/)
    })

    it('a different number of dive days, gear setting or ride offer', async () => {
      const id = await makeBooking(diver.id, await makeEvent({ dive_days: 1 }))
      await refused(id, await makeEvent({ dive_days: 2, start_date: day(12), end_date: day(12) }), /same price/)
      await refused(id, await makeEvent({ dive_days: 1, gear_included: true, start_date: day(12), end_date: day(12) }), /same price/)
      await refused(id, await makeEvent({ dive_days: 1, has_transport: false, start_date: day(12), end_date: day(12) }), /same price/)
    })

    it('an event that has started, or is cancelled', async () => {
      const id = await makeBooking(diver.id, await makeEvent())
      await refused(id, await makeEvent({ start_date: day(-1), end_date: day(-1) }), /already started/)
      await refused(id, await makeEvent({ start_date: day(12), end_date: day(12), cancelled_at: new Date().toISOString() }), /cancelled/)
    })

    it('an event the diver is already booked on', async () => {
      const to = await makeEvent({ start_date: day(12), end_date: day(12) })
      await makeBooking(diver.id, to)
      const id = await makeBooking(diver.id, await makeEvent())
      await refused(id, to, /already booked/)
    })

    it('a cancelled booking', async () => {
      const id = await makeBooking(diver.id, await makeEvent(), 'cancelled')
      await refused(id, await makeEvent({ start_date: day(12), end_date: day(12) }), /cancelled booking/)
    })

    it('a booking in a course-continuation pair', async () => {
      const course = (d: number) => makeEvent({ kind: 'course', admin_title: 'Open Water', start_date: null, end_date: null, course_days: [day(d)] })
      const first = await course(10)
      const second = await course(20)
      const id = await makeBooking(diver.id, first)
      const api = await asAdmin()
      await api.rpc('create_course_continuation', { p_source_booking: id, p_event_id: second, p_days: [day(20)] })
      await refused(id, await course(30), /course continued/)
    })

    it('a non-admin caller', async () => {
      const id = await makeBooking(diver.id, await makeEvent())
      const to = await makeEvent({ start_date: day(12), end_date: day(12) })
      const api = await userClient(diver.email, diver.password)
      const { error } = await api.rpc('transfer_booking' as never, { p_booking: id, p_event_id: to } as never)
      expect(error?.message).toMatch(/only an admin/)
      expect((await bookingRow(id)).event_id).not.toBe(to)
    })
  })
})

describe('booking_transfer_targets', () => {
  it('lists like-for-like, upcoming, live events the diver is not already on, soonest first', async () => {
    const title = `Targets ${crypto.randomUUID()}`
    const from = await makeEvent({ admin_title: title })
    const later = await makeEvent({ admin_title: title, start_date: day(30), end_date: day(30) })
    const sooner = await makeEvent({ admin_title: title, start_date: day(15), end_date: day(15) })
    const full = await makeEvent({ admin_title: title, start_date: day(20), end_date: day(20), fully_booked: true })
    const alreadyOn = await makeEvent({ admin_title: title, start_date: day(25), end_date: day(25) })
    const past = await makeEvent({ admin_title: title, start_date: day(-2), end_date: day(-2) })
    const cancelled = await makeEvent({ admin_title: title, start_date: day(16), end_date: day(16), cancelled_at: new Date().toISOString() })
    const otherKind = await makeEvent({ admin_title: title, kind: 'adventure', start_date: day(17), end_date: day(17) })
    await makeBooking(third.id, alreadyOn)
    const id = await makeBooking(third.id, from)

    const { data, error } = await (await asAdmin()).rpc('booking_transfer_targets' as never, { p_booking: id } as never)
    expect(error).toBeNull()
    const rows = (data as unknown as Array<{ id: string; full: boolean }>)
    const ids = rows.map(r => r.id)
    // Other suites' dives may also match; only the order and membership of ours matter.
    const ours = ids.filter(i => [later, sooner, full, alreadyOn, past, cancelled, otherKind, from].includes(i))
    expect(ours).toEqual([sooner, full, later])
    expect(rows.find(r => r.id === full)!.full).toBe(true)
    expect(rows.find(r => r.id === sooner)!.full).toBe(false)
  })

  it('refuses a non-admin caller', async () => {
    const id = await makeBooking(other.id, await makeEvent({ start_date: day(40), end_date: day(40) }))
    const api = await userClient(other.email, other.password)
    const { error } = await api.rpc('booking_transfer_targets' as never, { p_booking: id } as never)
    expect(error?.message).toMatch(/only an admin/)
  })
})
