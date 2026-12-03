import { parseISO, isSameDay, format } from 'date-fns'
import { shopZoned } from './dates'
import { supabase } from './supabase'
import { postToPushWorker } from './push-worker'
import { usesCourseDays } from './event-kinds'
import type { AppEvent } from '../types/database'

// Admin calendar drag-to-reschedule. Moves a SINGLE day of an event to a
// new date — courses swap one entry of their course_days list; single-day
// dives move their start/end. Multi-day dives have no discrete-day model
// (an interior day can't move without splitting the range), so they're
// not reschedulable. See MonthCalendar's onRescheduleDay drag flow.

/**
 * Whether an event supports the one-day drag-to-reschedule gesture.
 * Courses always do (every calendar cell is one course_days entry).
 * Dives only when single-day — no end date, or an end on the same
 * calendar day as the start. "Same day" is judged in the shop's timezone
 * (like the calendar cells), so an admin abroad still sees a one-day Taipei
 * dive that straddles midnight in their own zone as single-day.
 */
export function isReschedulable(ev: Pick<AppEvent, 'type' | 'start_time' | 'end_time'>): boolean {
  if (usesCourseDays(ev.type)) return true
  if (!ev.end_time) return true
  return isSameDay(shopZoned(parseISO(ev.start_time)), shopZoned(parseISO(ev.end_time)))
}

/** YYYY-MM-DD date keys → simple comparable form. */
function toDateKey(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = String(raw).trim()
  return s ? s.slice(0, 10) : null
}

/**
 * Replace `from` with `to` in a day list, then dedupe + sort. Pure.
 * If `from` isn't present the list is returned unchanged (deduped/sorted).
 */
export function replaceDayInList(days: string[], from: string, to: string): string[] {
  const next = days.map(d => (d === from ? to : d))
  return [...new Set(next.filter(Boolean))].sort()
}

/**
 * Persist a one-day move. `fromKey`/`toKey` are 'YYYY-MM-DD'. No-op when
 * the day didn't actually move. Throws on a DB error so the caller can
 * surface it (the admin RLS is_admin() policy gates the write).
 */
export async function rescheduleEventDay(ev: AppEvent, fromKey: string, toKey: string): Promise<void> {
  if (!fromKey || !toKey || fromKey === toKey) return

  if (usesCourseDays(ev.type)) {
    const { data, error } = await supabase
      .from('events')
      .select('course_days')
      .eq('id', ev.id)
      .single()
    if (error) throw error
    const current = ((data as { course_days: string[] | null } | null)?.course_days ?? [])
      .map(toDateKey)
      .filter((k): k is string => !!k)
    if (!current.includes(fromKey)) return
    const days = replaceDayInList(current, fromKey, toKey)
    const { error: updErr } = await supabase
      .from('events')
      .update({ course_days: days } as never)
      .eq('id', ev.id)
    if (updErr) throw updErr
    return
  }

  // Single-day dive: move start_date, and end_date too when it mirrors the
  // start (so a one-day dive stays one day). time is left untouched.
  // start_time/end_time are UTC ISO; derive the SHOP day key so it lines up
  // with the calendar cell's date (the calendar buckets events by shop day)
  // rather than slicing the UTC string, which shifts a day on UTC+8.
  const startKey = format(shopZoned(parseISO(ev.start_time)), 'yyyy-MM-dd')
  if (startKey !== fromKey) return
  const endKey = ev.end_time ? format(shopZoned(parseISO(ev.end_time)), 'yyyy-MM-dd') : null
  const patch: Record<string, string> = { start_date: toKey }
  if (endKey === null || endKey === startKey) patch.end_date = toKey
  const { error } = await supabase
    .from('events')
    .update(patch as never)
    .eq('id', ev.id)
  if (error) throw error
}

// The push worker notifies every non-cancelled registrant (push + in-app
// inbox row). Best-effort, so a push failure never blocks the date change.
async function postScheduleChange(
  eventId: string, eventType: AppEvent['type'], fromKey?: string, toKey?: string,
): Promise<void> {
  const payload: Record<string, string> = { event_id: eventId, event_type: eventType }
  if (fromKey && toKey) { payload.from_date = fromKey; payload.to_date = toKey }
  await postToPushWorker('/admin-event-reschedule', payload)
}

/**
 * Notify registrants that one specific day of an event moved (the calendar
 * drag-to-reschedule flow). Produces the "a day moved from X to Y" message.
 */
export async function notifyEventRescheduled(
  eventId: string, eventType: AppEvent['type'], fromKey: string, toKey: string,
): Promise<void> {
  if (fromKey === toKey) return
  await postScheduleChange(eventId, eventType, fromKey, toKey)
}

/**
 * Notify registrants that an event's dates changed in a way that isn't a
 * single-day move (the admin edit form). Produces the generic "the schedule
 * has changed" message.
 */
export async function notifyEventScheduleChanged(eventId: string, eventType: AppEvent['type']): Promise<void> {
  await postScheduleChange(eventId, eventType)
}
