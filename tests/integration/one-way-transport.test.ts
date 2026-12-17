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
//   - events.one_way_transport is off by default
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  adminClient, createTestUser, deleteTestUser, createTestDive, deleteTestDive,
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
