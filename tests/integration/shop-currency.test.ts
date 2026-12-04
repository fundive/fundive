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

// 20261205100000_shop_currency: the money columns lost their 'TWD' default.
// money_row_currency keeps a booking's money in one currency: a payment or
// credit tied to a booking takes the currency of its first money row; a first
// row takes the currency its writer named, then Manage → Shop profile's.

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
const extraUsers: string[] = []

beforeAll(async () => {
  adminUser = await createTestUser(admin, { role: 'admin' })
  diver     = await createTestUser(admin, { role: 'diver' })
  const { data } = await admin.from('shop_profile').select('currency').single()
  savedShopCurrency = (data as { currency: string | null } | null)?.currency ?? null
})

afterAll(async () => {
  await admin.from('shop_profile').update({ currency: savedShopCurrency } as never).eq('singleton', true)
  for (const id of dives) await deleteTestDive(admin, id)
  for (const id of extraUsers) await deleteTestUser(admin, id)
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

describe('money_row_currency', () => {
  it('refuses a payment that names no currency, instead of recording it as TWD', async () => {
    await setShopCurrency(null)
    const booking = await freshBooking()
    const { error } = await admin.from('payments').insert({
      user_id: diver.id, booking_id: booking, amount: 100, status: 'paid', method: 'cash', reference: 'CUR-0',
    } as never)
    expect(error?.message).toMatch(/no currency/)
  })

  it("keeps a payment that names another currency in the booking's", async () => {
    const booking = await freshBooking()
    for (const [currency, reference] of [['JPY', 'CUR-3'], ['EUR', 'CUR-4']]) {
      const { error } = await admin.from('payments').insert({
        user_id: diver.id, booking_id: booking, amount: 100, currency,
        status: 'paid', method: 'cash', reference,
      } as never)
      expect(error).toBeNull()
    }
    expect(await paymentCurrencies(booking)).toEqual(['JPY', 'JPY'])
  })

  it("issues a credit tied to a booking in the booking's currency", async () => {
    const booking = await freshBooking()
    await admin.from('payments').insert({
      user_id: diver.id, booking_id: booking, amount: 100, currency: 'JPY',
      status: 'paid', method: 'cash', reference: 'CUR-5',
    } as never)
    const { data, error } = await admin.from('credits').insert({
      user_id: diver.id, booking_id: booking, amount: 100, currency: 'EUR', reason: 'test', status: 'open',
    } as never).select('currency').single()
    expect(error).toBeNull()
    expect((data as { currency: string }).currency).toBe('JPY')
  })

  it('keeps the named currency of a credit tied to no booking', async () => {
    await setShopCurrency(TEST_CURRENCY)
    const { data, error } = await admin.from('credits').insert({
      user_id: diver.id, amount: 100, currency: 'EUR', reason: 'test', status: 'open',
    } as never).select('currency').single()
    expect(error).toBeNull()
    expect((data as { currency: string }).currency).toBe('EUR')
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

describe('restoring a booking whose returned credit was spent', () => {
  it("records the refund in the booking's currency when it was paid in cash and the shop sets none", async () => {
    await setShopCurrency(null)
    // A diver of its own, so no other test's open credit is spent first.
    const diver = await createTestUser(admin, { role: 'diver' })
    extraUsers.push(diver.id)
    const dive = await createTestDive(admin)
    const other = await createTestDive(admin)
    dives.push(dive, other)
    const cancelBy = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10)
    await admin.from('events').update({ cancel_date: cancelBy } as never).eq('id', dive)

    // Paid in cash and cancelled in time: the whole 3,000 comes back as credit.
    const { data: a } = await admin.from('bookings').insert({
      user_id: diver.id, event_id: dive, status: 'confirmed', details: { total: 3000 },
      refund_requested_at: new Date().toISOString(),
    } as never).select('id').single()
    const bookingA = (a as { id: string }).id
    await admin.from('payments').insert({
      user_id: diver.id, booking_id: bookingA, amount: 3000, currency: 'JPY',
      status: 'paid', method: 'cash', reference: 'CUR-6',
    } as never)
    await admin.from('bookings').update({ status: 'cancelled' } as never).eq('id', bookingA)

    // The diver spends 1,200 of it on another booking before the restore.
    const { data: b } = await admin.from('bookings').insert({
      user_id: diver.id, event_id: other, status: 'pending', details: { total: 1200 },
    } as never).select('id').single()
    const asDiver = await userClient(diver.email, diver.password)
    const { data: applied, error: applyError } = await asDiver.rpc('apply_credit_to_booking', {
      p_booking_id: (b as { id: string }).id, p_amount: 1200,
    })
    expect(applyError).toBeNull()
    expect(Number(applied)).toBe(1200)

    const { error } = await admin.from('bookings').update({ status: 'confirmed' } as never).eq('id', bookingA)
    expect(error).toBeNull()
    const { data: refunds } = await admin.from('payments').select('amount, currency')
      .eq('booking_id', bookingA).eq('status', 'refunded')
    expect(refunds).toEqual([{ amount: 1200, currency: 'JPY' }])
  })
})
