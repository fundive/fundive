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
import { cardKey, signCardPhotos, type CardToCheck } from '../lib/card-photos'

export interface CardPhotoUrls {
  /** URL by cardKey; a card with no entry has no photo, or one not readable. */
  urls: Map<string, string>
  /** Still signing: show a placeholder rather than "unavailable". */
  pending: boolean
}

const NONE = new Map<string, string>()

/**
 * Signs every photo in `cards` in one go (one request per bucket), again
 * whenever the set of photos changes. `enabled: false` signs nothing: the
 * offline board has no network to sign with and stores no paths.
 */
export function useCardPhotoUrls(cards: readonly CardToCheck[], enabled = true): CardPhotoUrls {
  const withPhoto = useMemo(() => {
    const seen = new Map<string, CardToCheck>()
    for (const c of cards) if (c.path) seen.set(cardKey(c), c)
    return [...seen.values()]
  }, [cards])
  const key = useMemo(() => withPhoto.map(cardKey).sort().join('|'), [withPhoto])
  const [signed, setSigned] = useState<{ key: string; urls: Map<string, string> } | null>(null)

  useEffect(() => {
    if (!enabled || key === '') return
    let canceled = false
    signCardPhotos(withPhoto).then(
      urls => { if (!canceled) setSigned({ key, urls }) },
      () => { if (!canceled) setSigned({ key, urls: NONE }) },
    )
    return () => { canceled = true }
    // withPhoto changes exactly when key does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  if (!enabled || key === '') return { urls: NONE, pending: false }
  if (signed?.key !== key) return { urls: signed?.urls ?? NONE, pending: true }
  return { urls: signed.urls, pending: false }
}
