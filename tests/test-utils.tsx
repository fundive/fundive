import type { ReactElement } from 'react'
import { render, screen, type Matcher, type RenderOptions } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { AppEvent, Profile } from '../src/types/database'

// A DateField renders two inputs: the typeable YYYY-MM-DD text field, and a
// transparent native <input type="date"> overlaying the calendar icon that
// opens the OS picker. Both carry the same value and both answer to the
// field's label, so plain getByLabelText / getByDisplayValue find two
// elements. These pick the typeable one, which is what a test driving the
// field means.
function typeable(els: HTMLElement[], what: string): HTMLInputElement {
  const hit = els.find(el => (el as HTMLInputElement).type === 'text')
  if (!hit) throw new Error(`no typeable date input among ${els.length} matches for ${what}`)
  return hit as HTMLInputElement
}

export function getDateInputByLabel(label: Matcher): HTMLInputElement {
  return typeable(screen.getAllByLabelText(label), String(label))
}

export async function findDateInputByValue(value: string): Promise<HTMLInputElement> {
  return typeable(await screen.findAllByDisplayValue(value), value)
}

export function renderWithRouter(
  ui: ReactElement,
  { route = '/', ...options }: { route?: string } & RenderOptions = {}
) {
  return render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>, options)
}

/**
 * Pages use a Field-style layout where labels are siblings of inputs without
 * for/id associations, so `getByLabelText` doesn't work. Look up form controls
 * by their `name` attribute (set by react-hook-form `register`).
 */
export function byName<T extends HTMLElement = HTMLInputElement>(name: string): T {
  const el = document.querySelector(`[name="${name}"]`)
  if (!el) throw new Error(`no form control with name=${name}`)
  return el as T
}

/**
 * Returns a chainable stub that mimics the subset of supabase-js's PostgrestBuilder
 * used throughout this app. Any chained method returns the same builder; awaiting
 * it (or calling `.then(...)` / `.single()`) resolves to `{ data, error }`.
 */
type QueryResult<T> = { data?: T | null; error?: unknown }
export function mockQueryBuilder<T = unknown>(result: QueryResult<T> = { data: null, error: null }) {
  const resolved = { data: result.data ?? null, error: result.error ?? null }
  const builder: Record<string, unknown> = {}
  const chainable = ['select', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is', 'not', 'or', 'order', 'limit', 'filter', 'match']
  const mutating = ['insert', 'update', 'upsert', 'delete']
  for (const m of [...chainable, ...mutating]) {
    builder[m] = () => builder
  }
  builder.single = () => Promise.resolve(resolved)
  builder.maybeSingle = () => Promise.resolve(resolved)
  builder.then = (onFulfilled?: (r: typeof resolved) => unknown) =>
    Promise.resolve(resolved).then(onFulfilled)
  return builder
}

/** Whether `el` sits inside a `truncate` element. A diver's name and the
 *  Profile button beside it wrap rather than truncate: in a truncated line on a
 *  phone the button is the first thing cut off, and on the event roster the
 *  name went too. happy-dom lays nothing out, so tests check for the cause. */
export function insideTruncate(el: HTMLElement): boolean {
  return el.closest('.truncate') !== null
}

/**
 * A complete profiles row for a test, with every field at a neutral default:
 * an active, uncategorized diver with nothing filled in. Name only what the
 * test is about; a column added to profiles is then one edit here, not one in
 * every test that builds a profile by hand.
 */
export function profileFixture(over: Partial<Profile> = {}): Profile {
  return {
    id: 'profile-1', created_at: '', updated_at: '',
    email: null, name: null, date_of_birth: null, nationality: null, id_number: null,
    emergency_contact_name: null, emergency_contact_phone: null,
    cert_agency: null, cert_level: null,
    cert_card_path: null, nitrox_card_path: null, deep_card_path: null,
    medical_notes: null, avatar_url: null, role: 'diver',
    height_cm: null, weight_kg: null, shoe_size: null,
    fin_size: null, bcd_size: null, wetsuit_size: null, gender: null,
    contact_method: null, contact_id: null,
    nitrox_certified: false, deep_certified: false, uncertified: false,
    logged_dives: 0, last_dive_date: null, gear_owned: [],
    agreed_to_terms_at: null, agreed_to_terms_version: null,
    application_submitted_at: null, status: 'active',
    parent_account: null, diver_category_id: null,
    ...over,
  }
}

/**
 * A complete AppEvent for a test: a one-day fun dive with no price, extras or
 * deadlines. As with profileFixture, name only what the test is about.
 */
export function eventFixture(over: Partial<AppEvent> = {}): AppEvent {
  return {
    id: 'event-1', type: 'dive', title: 'Fun dive', calendar_title: null,
    start_time: '2030-06-12T00:00:00.000Z', end_time: null, start_time_hhmm: null,
    featured: false, fully_booked: false, capacity: null, confirmed_count: null,
    price: null, deposit_amount: null, transport_price: null, transport_one_way_price: null, currency: 'TWD',
    has_rooms: false, room_type_ids: [], has_addons: false, addon_ids: [],
    gear_rental_info: null, gear_included: false, nitrox_required: false, dive_days: null,
    cancelled_at: null, is_private: false, has_transport: true, one_way_transport: false, involves_scuba: true,
    full_payment_deadline: null, cancel_policy: null, cancel_date: null,
    ...over,
  }
}
