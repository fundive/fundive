// Fundive — which certification card photos to show beside a diver, and their URLs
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
import { supabase } from './supabase'
import { CERT_CARD_BUCKET } from './cert-card'
import { NITROX_CARD_BUCKET } from './nitrox-card'
import { DEEP_CARD_BUCKET } from './deep-card'
import type { AppEvent, BookingDetails, Profile } from '../types/database'

// A thumbnail of a diver's card beside their name, on the event page and the
// logistics board: a second check, by eye, on the certification the app read
// from what the diver typed (src/lib/cert-level.ts). That reading is the one
// the registration gate and the roster's Check badge trust; the photo is what
// a person at the counter or on the boat trusts.

export type CardKind = 'cert' | 'nitrox' | 'deep'

const BUCKETS: Record<CardKind, string> = {
  cert: CERT_CARD_BUCKET,
  nitrox: NITROX_CARD_BUCKET,
  deep: DEEP_CARD_BUCKET,
}

/** A card to show: its photo's storage path, or null when none is on file. */
export interface CardToCheck {
  kind: CardKind
  path: string | null
}

type DiverCards = Pick<Profile, 'cert_level' | 'cert_card_path' | 'nitrox_card_path' | 'deep_card_path'>

/**
 * The cards worth a look for one diver on one event, in the order shown.
 *
 * - The certification card when one is on file, or flagged as missing (path
 *   null) when the diver names a level with nothing to show for it: that is
 *   exactly what the check is for. A diver who names no level (a student on
 *   an Open Water course, say) has no card to miss; if the event needs one,
 *   the event page's Check badge already says so.
 * - The nitrox card on an event that requires nitrox, unless the diver takes
 *   the nitrox course with this booking.
 * - The deep card when one is on file. No event records a deep requirement,
 *   so its absence flags nothing.
 *
 * Only for someone diving: a snorkeler or a boat passenger carries no card.
 */
export function cardsToCheck(
  profile: DiverCards | null,
  event: Pick<AppEvent, 'nitrox_required'>,
  details: Pick<BookingDetails, 'nitrox_course_addon'> | null | undefined,
): CardToCheck[] {
  if (!profile) return []
  const cards: CardToCheck[] = []
  if (profile.cert_card_path || profile.cert_level?.trim()) {
    cards.push({ kind: 'cert', path: profile.cert_card_path ?? null })
  }
  if (event.nitrox_required && !details?.nitrox_course_addon) {
    cards.push({ kind: 'nitrox', path: profile.nitrox_card_path ?? null })
  }
  if (profile.deep_card_path) cards.push({ kind: 'deep', path: profile.deep_card_path })
  return cards
}

/** The key a card's URL is filed under in the map signCardPhotos returns. */
export const cardKey = (card: CardToCheck) => `${card.kind}:${card.path}`

/** How long a signed URL lasts. useCardPhotoUrls signs again before it runs out. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60 * 4

export interface SignedCards {
  /** URL by cardKey. A card this user may not read (storage RLS: staff and
   *  admins read every card) is absent, and that is final. */
  urls: Map<string, string>
  /** A bucket's request failed (no signal, say): its cards are absent for now,
   *  and worth asking again. */
  failed: boolean
}

/** Signed URLs for every card that has a photo, one request per bucket. */
export async function signCardPhotos(cards: readonly CardToCheck[]): Promise<SignedCards> {
  const urls = new Map<string, string>()
  let failed = false
  const byKind = new Map<CardKind, Set<string>>()
  for (const c of cards) {
    if (!c.path) continue
    const paths = byKind.get(c.kind) ?? new Set<string>()
    paths.add(c.path)
    byKind.set(c.kind, paths)
  }
  await Promise.all([...byKind].map(async ([kind, paths]) => {
    try {
      const { data, error } = await supabase.storage
        .from(BUCKETS[kind])
        .createSignedUrls([...paths], SIGNED_URL_TTL_SECONDS)
      if (error || !data) { failed = true; return }
      for (const d of data) {
        if (d.path && d.signedUrl && !d.error) urls.set(cardKey({ kind, path: d.path }), d.signedUrl)
      }
    } catch {
      failed = true
    }
  }))
  return { urls, failed }
}
