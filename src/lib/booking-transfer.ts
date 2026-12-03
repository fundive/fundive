// Fundive — moving a booking to a like-for-like event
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

import { format } from 'date-fns'
import { supabase } from './supabase'
import { parseIsoDate } from './dates'
import { postToPushWorker } from './push-worker'
import type { Database } from '../types/database'

// Moving a booking to a like-for-like event (20261203100000).
//
// The booking row itself moves, so its payments, credits, amendments,
// discounts and notes come with it. Which events qualify, and every rule the
// move must meet, live in the database (events_like_for_like, transfer_booking);
// this is the thin client over the two RPCs plus the diver's notification.

export type TransferTarget = Database['public']['Functions']['booking_transfer_targets']['Returns'][number]
export type TransferStatus = Database['public']['Functions']['transfer_booking']['Returns']

/** The events this booking can move to, soonest first. */
export async function fetchTransferTargets(bookingId: string): Promise<TransferTarget[]> {
  const { data, error } = await supabase.rpc('booking_transfer_targets', { p_booking: bookingId })
  if (error) throw new Error(error.message)
  return (data ?? []) as TransferTarget[]
}

/**
 * Move the booking, then tell the diver (best-effort: the move has already
 * happened, so a failed notification is swallowed). Returns the status the
 * booking landed in — 'waitlisted' when the event it moved to was full.
 */
export async function transferBooking(
  bookingId: string, fromEventId: string, toEventId: string,
): Promise<TransferStatus> {
  const { data, error } = await supabase.rpc('transfer_booking', { p_booking: bookingId, p_event_id: toEventId })
  if (error) throw new Error(error.message)
  void postToPushWorker('/admin-booking-transfer', { booking_id: bookingId, from_event_id: fromEventId })
    .catch(() => { /* best-effort */ })
  return data as TransferStatus
}

/** "Sat, Dec 13" for a one-day event, "Sat, Dec 13 → Dec 15" for longer, with
 *  the start time when the event has one. */
export function transferTargetWhen(target: Pick<TransferTarget, 'first_day' | 'last_day' | 'start_time'>): string {
  const first = format(parseIsoDate(target.first_day), 'EEE, MMM d')
  const time = target.start_time ? ` · ${target.start_time.slice(0, 5)}` : ''
  const last = target.last_day && target.last_day !== target.first_day
    ? ` → ${format(parseIsoDate(target.last_day), 'MMM d')}`
    : ''
  return `${first}${time}${last}`
}
