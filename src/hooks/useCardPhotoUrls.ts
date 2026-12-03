// Fundive — signed URLs for the card photos shown beside divers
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
import { useEffect, useMemo, useState } from 'react'
import { cardKey, signCardPhotos, SIGNED_URL_TTL_SECONDS, type CardToCheck } from '../lib/card-photos'

export interface CardPhotoUrls {
  /** URL by cardKey; a card with no entry has no photo, or one not readable. */
  urls: Map<string, string>
  /** Still signing: show a placeholder rather than "unavailable". */
  pending: boolean
}

const NONE = new Map<string, string>()
/** Sign again this long before the URLs run out, so a board left open all
 *  day never shows an expired one. */
const REFRESH_MS = (SIGNED_URL_TTL_SECONDS - 15 * 60) * 1000
/** After a failed request (a boat out of signal), ask again this often. */
export const RETRY_MS = 30 * 1000

/**
 * Signs every photo in `cards` in one go (one request per bucket), and again:
 * whenever the set of photos changes, shortly before the URLs expire, every
 * RETRY_MS while a request is failing, and whenever `reloadKey` changes (the
 * board's reconnect count). A failed request keeps whatever URLs it already
 * had. `enabled: false` signs nothing: the offline board has no network to sign
 * with and stores no paths.
 */
export function useCardPhotoUrls(cards: readonly CardToCheck[], enabled = true, reloadKey: unknown = 0): CardPhotoUrls {
  const withPhoto = useMemo(() => {
    const seen = new Map<string, CardToCheck>()
    for (const c of cards) if (c.path) seen.set(cardKey(c), c)
    return [...seen.values()]
  }, [cards])
  const key = useMemo(() => withPhoto.map(cardKey).sort().join('|'), [withPhoto])
  const [signed, setSigned] = useState<{ key: string; urls: Map<string, string> } | null>(null)
  // Bumped by the timers below to sign again.
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!enabled || key === '') return
    let canceled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    signCardPhotos(withPhoto)
      .catch(() => ({ urls: NONE, failed: true }))
      .then(({ urls, failed }) => {
        if (canceled) return
        setSigned(prev => ({
          key,
          urls: failed && prev?.key === key ? new Map([...prev.urls, ...urls]) : urls,
        }))
        timer = setTimeout(() => setRound(n => n + 1), failed ? RETRY_MS : REFRESH_MS)
      })
    return () => { canceled = true; clearTimeout(timer) }
    // withPhoto changes exactly when key does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, round, reloadKey])

  if (!enabled || key === '') return { urls: NONE, pending: false }
  if (signed?.key !== key) return { urls: signed?.urls ?? NONE, pending: true }
  return { urls: signed.urls, pending: false }
}
