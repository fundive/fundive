// Fundive — tests for moving a booking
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

const { rpc, postToPushWorker } = vi.hoisted(() => ({ rpc: vi.fn(), postToPushWorker: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))
vi.mock('./push-worker', () => ({ postToPushWorker: (...a: unknown[]) => postToPushWorker(...a) }))

const { fetchTransferTargets, transferBooking, transferTargetWhen } = await import('./booking-transfer')

beforeEach(() => {
  rpc.mockReset(); postToPushWorker.mockReset()
  postToPushWorker.mockResolvedValue(undefined)
})

describe('transferBooking', () => {
  it('moves the booking, then tells the diver which event it came from', async () => {
    rpc.mockResolvedValue({ data: 'waitlisted', error: null })
    expect(await transferBooking('b1', 'sat', 'sun')).toBe('waitlisted')
    expect(rpc).toHaveBeenCalledWith('transfer_booking', { p_booking: 'b1', p_event_id: 'sun' })
    expect(postToPushWorker).toHaveBeenCalledWith('/admin-booking-transfer', { booking_id: 'b1', from_event_id: 'sat' })
  })

  it('surfaces a refusal and notifies nobody', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'that event is cancelled' } })
    await expect(transferBooking('b1', 'sat', 'sun')).rejects.toThrow('that event is cancelled')
    expect(postToPushWorker).not.toHaveBeenCalled()
  })

  it('still reports the move when the notification fails', async () => {
    rpc.mockResolvedValue({ data: 'confirmed', error: null })
    postToPushWorker.mockRejectedValue(new Error('offline'))
    expect(await transferBooking('b1', 'sat', 'sun')).toBe('confirmed')
  })
})

describe('fetchTransferTargets', () => {
  it('returns the rows the database offers', async () => {
    rpc.mockResolvedValue({ data: [{ id: 'sun' }], error: null })
    expect(await fetchTransferTargets('b1')).toEqual([{ id: 'sun' }])
    expect(rpc).toHaveBeenCalledWith('booking_transfer_targets', { p_booking: 'b1' })
  })
})

describe('transferTargetWhen', () => {
  it('reads one day with its start time', () => {
    expect(transferTargetWhen({ first_day: '2026-05-17', last_day: '2026-05-17', start_time: '08:00:00' })).toBe('Sun, May 17 · 08:00')
  })
  it('reads a span without a time', () => {
    expect(transferTargetWhen({ first_day: '2026-06-06', last_day: '2026-06-14', start_time: null })).toBe('Sat, Jun 6 → Jun 14')
  })
})
