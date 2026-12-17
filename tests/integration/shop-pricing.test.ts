// Fundive — integration tests for the shop's own prices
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

import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import {
  adminClient, anonClient, userClient,
  createTestUser, deleteTestUser, type TestUser,
} from './helpers'

// shop_pricing is world-readable, because a guest registering before sign-in
// is quoted these prices, and admin-writable from Manage → Nitrox & gear prices.

const admin = adminClient()
let adminUser: TestUser
let diver: TestUser

const RESET = { nitrox_course_fee: null, nitrox_course_deposit: null, gear_prices: {} }

beforeAll(async () => {
  adminUser = await createTestUser(admin, { role: 'admin' })
  diver = await createTestUser(admin, { role: 'diver' })
})

afterAll(async () => {
  await admin.from('shop_pricing').update(RESET).eq('singleton', true)
  await deleteTestUser(admin, adminUser.id)
  await deleteTestUser(admin, diver.id)
})

describe('shop_pricing', () => {
  it('is one row, readable with no session at all', async () => {
    const { data, error } = await anonClient().from('shop_pricing').select('nitrox_course_fee, gear_prices')
    expect(error).toBeNull()
    expect(data).toHaveLength(1)
  })

  it('lets an admin set prices, stamping who did', async () => {
    const asAdmin = await userClient(adminUser.email, adminUser.password)
    const { error } = await asAdmin.from('shop_pricing')
      .update({ nitrox_course_fee: 5000, nitrox_course_deposit: 1200, gear_prices: { BCD: 40 } })
      .eq('singleton', true)
    expect(error).toBeNull()

    const { data } = await admin.from('shop_pricing').select('*').maybeSingle()
    expect(data).toMatchObject({ nitrox_course_fee: 5000, nitrox_course_deposit: 1200, gear_prices: { BCD: 40 } })
    expect(data!.updated_by).toBe(adminUser.id)
  })

  it('refuses a diver’s write', async () => {
    const asDiver = await userClient(diver.email, diver.password)
    await asDiver.from('shop_pricing').update({ nitrox_course_fee: 1 }).eq('singleton', true)

    const { data } = await admin.from('shop_pricing').select('nitrox_course_fee').maybeSingle()
    expect(data!.nitrox_course_fee).not.toBe(1)
  })

  it('refuses a negative or non-numeric gear price', async () => {
    for (const gear_prices of [{ BCD: -1 }, { BCD: 'cheap' }]) {
      const { error } = await admin.from('shop_pricing').update({ gear_prices } as never).eq('singleton', true)
      expect(error).not.toBeNull()
    }
  })

  it('refuses a negative nitrox fee', async () => {
    const { error } = await admin.from('shop_pricing').update({ nitrox_course_fee: -1 }).eq('singleton', true)
    expect(error).not.toBeNull()
  })

  it('cannot be given a second row', async () => {
    const { error } = await admin.from('shop_pricing').insert({ singleton: false })
    expect(error).not.toBeNull()
  })
})
