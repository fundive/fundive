import { supabase } from './supabase'
import type { BookingDetails } from '../types/database'

// Flip a booking's transport choice (needs ride / self) from the admin event
// page. This is a LOGISTICS-only edit: it sets details.transportation (and
// drops a one-way leg, unless the ride stays on) and nothing else — the frozen charge snapshot (details.charges / details.total)
// is deliberately untouched, so what the diver was billed never changes here.
// Admins may edit details freely; the diver-only detail lock
// (bookings_block_diver_detail_edits) doesn't apply to them.
export async function setBookingTransportation(
  bookingId: string,
  currentDetails: BookingDetails | null | undefined,
  value: boolean,
): Promise<BookingDetails> {
  const next: BookingDetails = { ...(currentDetails ?? {}), transportation: value }
  // Turning the ride off ends a one-way ride too, and turning it on books the
  // round trip: the database drops a leg on a booking without a ride anyway.
  if (!(value && currentDetails?.transportation === true)) delete next.transport_leg
  const { error } = await supabase.from('bookings').update({ details: next }).eq('id', bookingId)
  if (error) throw error
  return next
}
