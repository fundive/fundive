import { siteConfig } from '../config/site'
import { diveIsTripOrBoat } from './event-colors'
import type { AppEvent } from '../types/database'

/** What a share link needs to know about an event. */
export type ShareableEvent = Pick<
  AppEvent,
  'id' | 'type' | 'title' | 'start_time' | 'first_day' | 'is_trip' | 'is_boat_dive' | 'dive_outing'
>

/** The word a share link uses for what an event is: `course`, `adventure`,
 *  `trip` for a dive that is a boat dive or an outing away (the dives the
 *  calendar colors as trips), else `dive`. */
export function eventLinkKind(event: ShareableEvent): string {
  if (event.type !== 'dive') return event.type
  return event.is_trip || event.is_boat_dive || diveIsTripOrBoat(event) ? 'trip' : 'dive'
}

/** The event's first day in the shop's timezone, 'YYYY-MM-DD'. A course's
 *  calendar entries each start on their own run of days, so a course carries
 *  its first day separately and every entry shares one link. */
export function eventLinkDate(event: ShareableEvent): string {
  return event.first_day
    ?? new Date(event.start_time).toLocaleDateString('en-CA', { timeZone: siteConfig.locale.timezone })
}

/** The first eight characters of the event's id: with the date and kind beside
 *  it, enough for the shop's site to find the event. */
export function eventShortId(id: string): string {
  return id.slice(0, 8).toLowerCase()
}

// Share-link target for an event. By default the app's own registration page:
// /register/:id sits outside the auth gate (App.tsx), so a diver forwarding the
// link to a friend without an account sends them somewhere that renders the
// event and lets them sign up on the spot, rather than to a login wall. A shop
// with its own public event pages sets urls.eventPage, and the link goes there,
// with {id}, {shortId}, {date} and {kind} filled in.
export function eventShareUrl(event: ShareableEvent): string {
  const template = siteConfig.urls.eventPage
  if (!template) return `${siteConfig.urls.app}/register/${encodeURIComponent(event.id)}`
  const values: Record<string, string> = {
    id: event.id,
    shortId: eventShortId(event.id),
    date: eventLinkDate(event),
    kind: eventLinkKind(event),
  }
  return template.replace(/\{(id|shortId|date|kind)\}/g, (_, key: string) => encodeURIComponent(values[key]))
}
