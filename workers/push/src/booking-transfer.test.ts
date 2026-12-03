// Fundive — tests for the booking-moved push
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

import { describe, it, expect, vi, beforeEach } from 'vitest'

// web-push pulls in node:crypto; mock it before importing the worker.
const sendNotification = vi.fn().mockResolvedValue(undefined)
vi.mock('web-push', () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...a: unknown[]) => sendNotification(...a) },
}))

const createClientMock = vi.fn()
vi.mock('@supabase/supabase-js', () => ({
  createClient: (...a: unknown[]) => createClientMock(...a),
}))

const { handleAdminBookingTransfer } = await import('./index')

const env = {
  SUPABASE_URL: 'http://test',
  SUPABASE_SERVICE_ROLE_KEY: 'srk',
  SUPABASE_ANON_KEY: 'anon',
  VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:t@t',
} as const

// A chainable query stub resolving to `data`, recording inserts.
function query(data: unknown, inserts: unknown[] = []) {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'delete']) q[m] = () => q
  q.insert = (row: unknown) => { inserts.push(row); return Promise.resolve({ data: null, error: null }) }
  q.maybeSingle = () => Promise.resolve({ data, error: null })
  q.then = (fn: (r: unknown) => unknown) => Promise.resolve({ data, error: null }).then(fn)
  return q
}

function request(body: unknown, auth = 'Bearer jwt') {
  return new Request('http://worker/admin-booking-transfer', {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// The first createClient is the caller's (admin gate), the second the service client.
function clients(role: string, inserts: unknown[]) {
  const user = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'admin-1' } }, error: null }) },
    from: () => query({ role }),
  }
  const tables: Record<string, unknown> = {
    bookings: { user_id: 'diver-1', event_id: 'to', status: 'waitlisted' },
  }
  const service = {
    from: (table: string) => {
      if (table === 'notifications') return query(null, inserts)
      if (table === 'push_subscriptions') return query([{ user_id: 'diver-1', endpoint: 'https://push/1', p256dh: 'k', auth: 'a' }])
      if (table === 'events') {
        let id = ''
        const q = query(null)
        q.eq = (_c: string, v: string) => { id = v; return q }
        q.maybeSingle = () => Promise.resolve({
          data: id === 'to'
            ? { kind: 'dive', start_date: '2026-05-18', course_days: null, display_title: 'Sunday boat dive', admin_title: null }
            : { display_title: 'Saturday boat dive', admin_title: null },
          error: null,
        })
        return q
      }
      return query(tables[table])
    },
  }
  createClientMock.mockReturnValueOnce(user).mockReturnValueOnce(service)
}

beforeEach(() => {
  createClientMock.mockReset()
  sendNotification.mockClear()
})

describe('handleAdminBookingTransfer', () => {
  it('tells the diver where their booking moved, in the inbox and by push', async () => {
    const inserts: unknown[] = []
    clients('admin', inserts)

    const res = await handleAdminBookingTransfer(request({ booking_id: 'b1', from_event_id: 'from' }), env as never)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sent: 1, skipped: 0 })

    expect(inserts).toEqual([{
      user_id:  'diver-1',
      title:    'Booking moved',
      body:     'Your booking moved from Saturday boat dive to Sunday boat dive on Mon, May 18. '
              + 'That event is full, so you are on its waitlist. Contact the shop if you have any questions.',
      url:      '/records/bookings',
      kind:     'booking_transfer',
      event_id: 'to',
    }])
    expect(sendNotification).toHaveBeenCalledTimes(1)
  })

  it('refuses a caller who is not an admin', async () => {
    const inserts: unknown[] = []
    clients('diver', inserts)

    const res = await handleAdminBookingTransfer(request({ booking_id: 'b1', from_event_id: 'from' }), env as never)
    expect(res.status).toBe(403)
    expect(inserts).toEqual([])
    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('asks for a booking id', async () => {
    const res = await handleAdminBookingTransfer(request({}), env as never)
    expect(res.status).toBe(400)
  })
})
