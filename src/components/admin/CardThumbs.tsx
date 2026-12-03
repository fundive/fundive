// Fundive — thumbnails of a diver's certification cards, for a second check by eye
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
import { cardKey, type CardToCheck } from '../../lib/card-photos'
import { pick } from '../../styles/tokens'
import { t } from '../../i18n'

const cp = t.admin.cardPhotos

const SIZES = {
  sm: 'h-6 w-9',
  md: 'h-8 w-12',
} as const

const MISSING = `text-xs font-semibold px-1.5 py-0.5 rounded whitespace-nowrap ${pick(
  'bg-amber-100 text-amber-900',
  'bg-amber-500/20 text-amber-100',
)}`
const UNAVAILABLE = `text-xs font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${pick(
  'bg-surface-100 text-brand-950',
  'bg-white/10 text-brand-100',
)}`

/**
 * A small photo of each card, opening full size in a new tab, so whoever reads
 * the roster can see the card rather than trust the level the diver typed. A
 * card the diver should have but never uploaded reads "No card photo" in amber.
 * Clicks don't reach the row underneath (the event page's card toggles open).
 */
export function CardThumbs({ cards, urls, pending, diverName, size = 'sm' }: {
  cards: readonly CardToCheck[]
  urls: Map<string, string>
  pending: boolean
  diverName: string
  size?: keyof typeof SIZES
}) {
  if (cards.length === 0) return null
  return (
    <span className="inline-flex items-center gap-1 align-middle" onClick={e => e.stopPropagation()}>
      {cards.map(card => {
        const label = cp.kind[card.kind]
        if (!card.path) {
          return <span key={card.kind} className={MISSING} title={label}>{cp.missing[card.kind]}</span>
        }
        const url = urls.get(cardKey(card))
        if (!url) {
          return pending
            ? <span key={card.kind} aria-hidden="true" className={`${SIZES[size]} inline-block rounded bg-surface-200 animate-pulse`} />
            : <span key={card.kind} className={UNAVAILABLE} title={label}>{cp.unavailable}</span>
        }
        return (
          <a key={card.kind} href={url} target="_blank" rel="noopener noreferrer"
            title={cp.open(label, diverName)} className="inline-flex items-center gap-0.5 shrink-0">
            {/* Eager, not lazy: signed in one batch at the dock, a photo
                further down must already be there when the boat loses signal. */}
            <img src={url} alt={cp.alt(label, diverName)}
              className={`${SIZES[size]} object-cover rounded border border-surface-300 bg-white`} />
            {card.kind !== 'cert' && <span className="text-[10px] font-semibold uppercase tracking-wide">{cp.short[card.kind]}</span>}
          </a>
        )
      })}
    </span>
  )
}
