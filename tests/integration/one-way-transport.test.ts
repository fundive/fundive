// One-way rides (20261219100000). Runs against the live local stack.
//
// Contract:
//   - event_ride_seats counts each leg: claimed_out is the round trips and the
//     rides there only, claimed_back the round trips and the rides back only,
//     and claimed is the busier of the two
//   - so a ride there only and a ride back only share one seat
//   - the ride waitlist is decided per leg: a ride is waitlisted when a leg it
//     takes has no free seat
//   - a transport_leg is dropped on an event that offers no one-way rides, on a
//     booking with no ride, and when it is neither 'out' nor 'back'
//   - a leg the booking already had survives the event turning one-way rides
//     off; a new or changed one does not
//   - each leg is judged on its own worst day of a multi-day run
//   - a booking riding one way moves only to an event offering one-way rides
//   - events.one_way_transport is off by default
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  adminClient, userClient, createTestUser, deleteTestUser, createTestDive, deleteTestDive,
  type TestUser,
} from './helpers'

const admin = adminClient()

const divers: TestUser[] = []
let tripId: string
let plainId: string
let vehicleId: string
const cleanupBookings: string[] = []

async function diver(): Promise<TestUser> {
  const u = await createTestUser(admin, { role: 'diver' })
  divers.push(u)
  return u
}

async function book(
  userId: string, details: Record<string, unknown>, eventId = tripId,
): Promise<Record<string, unknown>> {
  const { data, error } = await admin.from('bookings')
    .insert({ user_id: userId, event_id: eventId, details, status: 'pending' } as never)
    .select('id, details').single()
  if (error) throw new Error(`book: ${error.message}`)
  const row = data as { id: string; details: Record<string, unknown> }
  cleanupBookings.push(row.id)
  return row.details
}

async function seats(eventId = tripId) {
  const { data, error } = await admin.rpc('event_ride_seats', { p_event_id: eventId })
  if (error) throw new Error(`seats: ${error.message}`)
  return (data as Array<{ capacity: number; claimed: number; claimed_out: number; claimed_back: number }>)[0]
}

beforeAll(async () => {
  tripId = await createTestDive(admin)
  plainId = await createTestDive(admin)
  const on = await admin.from('events').update({ one_way_transport: true } as never).eq('id', tripId)
  if (on.error) throw new Error(`one-way: ${on.error.message}`)
  const { data, error } = await admin.from('vehicles')
    .insert({ name: 'One-way test car', passenger_seats: 2 } as never).select('id').single()
  if (error) throw new Error(`vehicle: ${error.message}`)
  vehicleId = (data as { id: string }).id
  const alloc = await admin.from('event_vehicles')
    .insert({ vehicle_id: vehicleId, event_id: tripId } as never)
  if (alloc.error) throw new Error(`allocate: ${alloc.error.message}`)
})

afterAll(async () => {
  if (cleanupBookings.length) await admin.from('bookings').delete().in('id', cleanupBookings)
  for (const id of [tripId, plainId]) if (id) await deleteTestDive(admin, id)
  if (vehicleId) await admin.from('vehicles').delete().eq('id', vehicleId)
  for (const u of divers) await deleteTestUser(admin, u.id)
})

describe('one-way rides', () => {
  it('is off on a new event', async () => {
    const { data } = await admin.from('events').select('one_way_transport').eq('id', plainId).single()
    expect((data as { one_way_transport: boolean }).one_way_transport).toBe(false)
  })

  it('counts a round trip on both legs', async () => {
    const d = await book((await diver()).id, { transportation: true })
    expect(d.ride_waitlisted).toBe(false)
    expect(await seats()).toMatchObject({ capacity: 2, claimed: 1, claimed_out: 1, claimed_back: 1 })
  })

  it('lets a ride there only and a ride back only share the last seat', async () => {
    const out = await book((await diver()).id, { transportation: true, transport_leg: 'out' })
    expect(out.transport_leg).toBe('out')
    expect(out.ride_waitlisted).toBe(false)
    const back = await book((await diver()).id, { transportation: true, transport_leg: 'back' })
    expect(back.transport_leg).toBe('back')
    expect(back.ride_waitlisted).toBe(false)
    expect(await seats()).toMatchObject({ claimed: 2, claimed_out: 2, claimed_back: 2 })
  })

  it('waitlists a ride whose leg is full', async () => {
    const late = await book((await diver()).id, { transportation: true, transport_leg: 'back', ride_waitlisted: false })
    expect(late.ride_waitlisted).toBe(true)
  })

  it('waitlists a round trip when either leg is full', async () => {
    const late = await book((await diver()).id, { transportation: true })
    expect(late.ride_waitlisted).toBe(true)
  })

  it('drops a leg on an event that offers no one-way rides', async () => {
    const d = await book((await diver()).id, { transportation: true, transport_leg: 'out' }, plainId)
    expect(d).not.toHaveProperty('transport_leg')
    expect(d.transportation).toBe(true)
  })

  it('drops a leg with no ride, or one that is neither way', async () => {
    const none = await book((await diver()).id, { transportation: false, transport_leg: 'out' })
    expect(none).not.toHaveProperty('transport_leg')
    const odd = await book((await diver()).id, { transportation: true, transport_leg: 'sideways' })
    expect(odd).not.toHaveProperty('transport_leg')
  })

  it('keeps a booked leg when the event stops offering one-way rides, and takes no new one', async () => {
    const event = await createTestDive(admin)
    await admin.from('events').update({ one_way_transport: true } as never).eq('id', event)
    const who = await diver()
    const { data } = await admin.from('bookings')
      .insert({ user_id: who.id, event_id: event, status: 'pending', details: { transportation: true, transport_leg: 'out' } } as never)
      .select('id').single()
    const id = (data as { id: string }).id
    cleanupBookings.push(id)

    await admin.from('events').update({ one_way_transport: false } as never).eq('id', event)
    const edit = async (details: Record<string, unknown>) => {
      const { data: row, error } = await admin.from('bookings')
        .update({ details } as never).eq('id', id).select('details').single()
      if (error) throw new Error(error.message)
      return (row as { details: Record<string, unknown> }).details
    }
    // An edit that leaves the ride alone (a room change, say) keeps the leg.
    expect((await edit({ transportation: true, transport_leg: 'out', notes: 'sea view' })).transport_leg).toBe('out')
    // Switching to the other leg is a new one-way ride, which is no longer offered.
    expect(await edit({ transportation: true, transport_leg: 'back' })).not.toHaveProperty('transport_leg')
    // And once it is a round trip, it cannot go back to one way.
    expect(await edit({ transportation: true, transport_leg: 'out' })).not.toHaveProperty('transport_leg')
    await deleteTestDive(admin, event)
  })

  it('judges each leg on its own worst day of a multi-day run', async () => {
    // A two-day trip shares its van with a day-one dive and a day-two dive.
    // Day one is full on the way back, day two on the way out; a new ride
    // there only must see the way out as full, whichever day is picked as the
    // tightest overall.
    const day1 = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
    const day2 = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10)
    const ev = async (start: string, end: string) => {
      const id = await createTestDive(admin)
      await admin.from('events').update({ start_date: start, end_date: end, one_way_transport: true } as never).eq('id', id)
      return id
    }
    const trip = await ev(day1, day2)
    const first = await ev(day1, day1)
    const second = await ev(day2, day2)
    const g1 = crypto.randomUUID(), g2 = crypto.randomUUID()
    const groups = await admin.from('event_ride_groups').insert([
      { ride_day: day1, event_id: trip, group_id: g1 }, { ride_day: day1, event_id: first, group_id: g1 },
      { ride_day: day2, event_id: trip, group_id: g2 }, { ride_day: day2, event_id: second, group_id: g2 },
    ] as never)
    if (groups.error) throw new Error(groups.error.message)
    const alloc = await admin.from('event_vehicles').insert({ vehicle_id: vehicleId, event_id: trip } as never)
    if (alloc.error) throw new Error(alloc.error.message)

    await book((await diver()).id, { transportation: true, transport_leg: 'back' }, trip)    // both days, back
    await book((await diver()).id, { transportation: true, transport_leg: 'back' }, first)   // day 1, back
    await book((await diver()).id, { transportation: true, transport_leg: 'out' }, second)   // day 2, out
    await book((await diver()).id, { transportation: true, transport_leg: 'out' }, second)   // day 2, out
    // Day 1: out 0, back 2. Day 2: out 2, back 1. Two seats: both legs full somewhere.
    expect(await seats(trip)).toMatchObject({ capacity: 2, claimed_out: 2, claimed_back: 2 })

    const late = await book((await diver()).id, { transportation: true, transport_leg: 'out' }, trip)
    expect(late.ride_waitlisted).toBe(true)

    await admin.from('event_ride_groups').delete().in('group_id', [g1, g2])
    await admin.from('event_vehicles').delete().eq('event_id', trip)
    await admin.from('bookings').delete().in('event_id', [trip, first, second])
    for (const id of [trip, first, second]) await deleteTestDive(admin, id)
  })

  it('moves a booking riding one way only to an event that offers one-way rides', async () => {
    const boss = await createTestUser(admin, { role: 'admin' })
    divers.push(boss)
    const api = await userClient(boss.email, boss.password)
    const from = await createTestDive(admin)
    const oneWay = await createTestDive(admin)
    const roundOnly = await createTestDive(admin)
    await admin.from('events').update({ one_way_transport: true } as never).in('id', [from, oneWay])

    const rider = (await diver()).id
    const { data } = await admin.from('bookings')
      .insert({ user_id: rider, event_id: from, status: 'pending', details: { transportation: true, transport_leg: 'out' } } as never)
      .select('id').single()
    const id = (data as { id: string }).id
    cleanupBookings.push(id)

    const targets = await api.rpc('booking_transfer_targets' as never, { p_booking: id } as never)
    const ids = ((targets.data ?? []) as Array<{ id: string }>).map(t => t.id)
    expect(ids).toContain(oneWay)
    expect(ids).not.toContain(roundOnly)

    const refused = await api.rpc('transfer_booking' as never, { p_booking: id, p_event_id: roundOnly } as never)
    expect(refused.error?.message).toMatch(/rides one way/)

    const moved = await api.rpc('transfer_booking' as never, { p_booking: id, p_event_id: oneWay } as never)
    expect(moved.error).toBeNull()
    const { data: row } = await admin.from('bookings').select('event_id, details').eq('id', id).single()
    expect(row).toMatchObject({ event_id: oneWay, details: { transport_leg: 'out' } })

    // A round trip still moves either way.
    const { data: round } = await admin.from('bookings')
      .insert({ user_id: (await diver()).id, event_id: from, status: 'pending', details: { transportation: true } } as never)
      .select('id').single()
    cleanupBookings.push((round as { id: string }).id)
    const ok = await api.rpc('transfer_booking' as never, { p_booking: (round as { id: string }).id, p_event_id: roundOnly } as never)
    expect(ok.error).toBeNull()

    await admin.from('bookings').delete().in('event_id', [from, oneWay, roundOnly])
    for (const e of [from, oneWay, roundOnly]) await deleteTestDive(admin, e)
  })

  it('takes a one-way price on a price tier, and refuses a negative one', async () => {
    const id = crypto.randomUUID()
    const ok = await admin.from('prices')
      .insert({ id, admin_title: 'One-way test tier', transport: 800, transport_one_way: 500 } as never)
    expect(ok.error).toBeNull()
    const bad = await admin.from('prices').update({ transport_one_way: -1 } as never).eq('id', id)
    expect(bad.error).not.toBeNull()
    await admin.from('prices').delete().eq('id', id)
  })
})
