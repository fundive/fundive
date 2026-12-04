// Fundive — tests for recording money in the shop's own currency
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

// 20261205100000_shop_currency: the money columns lost their 'TWD' default,
// and record_group_payment takes the currency of a booking's first payment
// from the app (`p_currency`), then from Manage → Shop profile.

import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import {
  adminClient, userClient,
  createTestUser, deleteTestUser, createTestDive, deleteTestDive,
  type TestUser, TEST_CURRENCY,
} from './helpers'

const admin = adminClient()
let adminUser: TestUser
let diver: TestUser
let savedShopCurrency: string | null = null
const dives: string[] = []

beforeAll(async () => {
  adminUser = await createTestUser(admin, { role: 'admin' })
  diver     = await createTestUser(admin, { role: 'diver' })
  const { data } = await admin.from('shop_profile').select('currency').single()
  savedShopCurrency = (data as { currency: string | null } | null)?.currency ?? null
})

afterAll(async () => {
  await admin.from('shop_profile').update({ currency: savedShopCurrency } as never).eq('singleton', true)
  for (const id of dives) await deleteTestDive(admin, id)
  await deleteTestUser(admin, diver.id)
  await deleteTestUser(admin, adminUser.id)
})

async function setShopCurrency(currency: string | null) {
  const { error } = await admin.from('shop_profile').update({ currency } as never).eq('singleton', true)
  if (error) throw error
}

/** A pending booking with a deposit to pay, paid for by the diver, in a group
 *  of its own so a group payment cannot land on another test's booking. */
async function freshBooking(): Promise<string> {
  const dive = await createTestDive(admin)
  dives.push(dive)
  const { data, error } = await admin.from('bookings').insert({
    user_id: diver.id, event_id: dive, status: 'pending', payer_id: diver.id, group_id: crypto.randomUUID(),
    details: { total: 3000, deposit: 1000, payment_method: 'cash' },
  } as never).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

async function groupPay(bookingId: string, currency?: string) {
  const asAdmin = await userClient(adminUser.email, adminUser.password)
  const { data: b } = await admin.from('bookings').select('group_id').eq('id', bookingId).single()
  return asAdmin.rpc('record_group_payment', {
    p_lead: diver.id, p_amount: 1000, p_reference: 'CUR-1',
    p_group_id: (b as { group_id: string | null } | null)?.group_id ?? null,
    ...(currency ? { p_currency: currency } : {}),
  })
}

async function paymentCurrencies(bookingId: string): Promise<string[]> {
  const { data } = await admin.from('payments').select('currency').eq('booking_id', bookingId)
  return ((data ?? []) as { currency: string }[]).map(p => p.currency)
}

describe('money columns have no currency default', () => {
  it('refuses a payment that names no currency, instead of recording it as TWD', async () => {
    const booking = await freshBooking()
    const { error } = await admin.from('payments').insert({
      user_id: diver.id, booking_id: booking, amount: 100, status: 'paid', method: 'cash', reference: 'CUR-0',
    } as never)
    expect(error?.message).toMatch(/currency/)
  })
})

describe('record_group_payment currency', () => {
  it("records a booking's first payment in the currency the app passes", async () => {
    await setShopCurrency(null)
    const booking = await freshBooking()
    const { error } = await groupPay(booking, 'EUR')
    expect(error).toBeNull()
    expect(await paymentCurrencies(booking)).toEqual(['EUR'])
  })

  it("keeps a later payment in the booking's existing currency", async () => {
    const booking = await freshBooking()
    const { error: first } = await admin.from('payments').insert({
      user_id: diver.id, booking_id: booking, amount: 200, currency: 'JPY',
      status: 'paid', method: 'cash', reference: 'CUR-2',
    } as never)
    expect(first).toBeNull()
    const { error } = await groupPay(booking, 'EUR')
    expect(error).toBeNull()
    expect((await paymentCurrencies(booking)).sort()).toEqual(['JPY', 'JPY'])
  })

  it("falls back to the shop profile's currency when the app passes none", async () => {
    await setShopCurrency(TEST_CURRENCY)
    const booking = await freshBooking()
    const { error } = await groupPay(booking)
    expect(error).toBeNull()
    expect(await paymentCurrencies(booking)).toEqual([TEST_CURRENCY])
  })

  it('refuses, and records nothing, when no currency is known at all', async () => {
    await setShopCurrency(null)
    const booking = await freshBooking()
    const { error } = await groupPay(booking)
    expect(error?.message).toMatch(/no currency/)
    expect(await paymentCurrencies(booking)).toEqual([])
  })
})
