// Fundive — tests for the currency on payment reminders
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

// The daily reminder cron names the shop's currency on a payment reminder:
// Manage → Shop profile's if an admin set one, else fundive.config.ts's.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendNotification = vi.fn().mockResolvedValue(undefined)
vi.mock('web-push', () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...a: unknown[]) => sendNotification(...a) },
}))

const createClientMock = vi.fn()
vi.mock('@supabase/supabase-js', () => ({
  createClient: (...a: unknown[]) => createClientMock(...a),
}))

const { runDailyReminders } = await import('./index')
const { siteConfig } = await import('../../../src/config/site')

const env = {
  SUPABASE_URL: 'http://test',
  SUPABASE_SERVICE_ROLE_KEY: 'srk',
  VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:t@t',
} as const

/** A query builder that answers every chain on a table with the same rows. */
function table(rows: unknown, single: unknown = null) {
  const result = { data: rows, error: null }
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'is', 'overlaps', 'insert', 'upsert', 'delete']) {
    b[m] = () => b
  }
  b.maybeSingle = () => Promise.resolve({ data: single, error: null })
  b.then = (fn?: (r: typeof result) => unknown) => Promise.resolve(result).then(fn)
  return b
}

/** One pending dive booking seven days out, owing its whole 2,000 deposit,
 *  with one push subscription; the shop profile holds `shopCurrency`. */
function shop(shopCurrency: string | null) {
  const inSevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  let eventsCalls = 0
  createClientMock.mockReturnValue({
    from: (name: string) => {
      switch (name) {
        case 'events':
          // The first query is the dated events; the second, courses.
          return eventsCalls++ === 0
            ? table([{ id: 'e1', kind: 'dive', admin_title: 'Reef', display_title: 'Reef', start_date: inSevenDays, start_time: null }])
            : table([])
        case 'bookings':
          return table([{ id: 'b1', user_id: 'u1', status: 'pending', event_id: 'e1', details: { total: 5000, deposit: 2000 } }])
        case 'shop_profile':
          return table(null, { currency: shopCurrency })
        case 'push_subscriptions':
          return table([{ user_id: 'u1', endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a' }])
        default:
          return table([])
      }
    },
  })
}

/** The body of the push that sends the diver to their payments. */
function paymentReminderBody(): string {
  const pushes = sendNotification.mock.calls.map(c => JSON.parse(c[1] as string) as { body: string; url: string })
  const payment = pushes.find(p => p.url === '/records/payments')
  if (!payment) throw new Error(`no payment reminder among ${pushes.length} pushes`)
  return payment.body
}

beforeEach(() => {
  createClientMock.mockReset()
  sendNotification.mockClear()
})

describe('runDailyReminders currency', () => {
  it("names the shop profile's currency when an admin set one", async () => {
    shop('JPY')
    await runDailyReminders(env)
    expect(paymentReminderBody()).toMatch(/^JPY 2,000 · /)
  })

  it("falls back to fundive.config.ts's currency when the shop profile has none", async () => {
    shop(null)
    await runDailyReminders(env)
    expect(paymentReminderBody()).toMatch(new RegExp(`^${siteConfig.locale.currency} 2,000 · `))
  })

  it('treats a blank shop profile currency as unset', async () => {
    shop('   ')
    await runDailyReminders(env)
    expect(paymentReminderBody()).toMatch(new RegExp(`^${siteConfig.locale.currency} 2,000 · `))
  })
})
