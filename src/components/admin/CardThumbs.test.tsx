// Fundive — tests for the card photo thumbnails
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

import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CardThumbs } from './CardThumbs'
import { cardKey } from '../../lib/card-photos'
import { t } from '../../i18n'

const cp = t.admin.cardPhotos
const cert = { kind: 'cert' as const, path: 'u1/card.jpg' }
const nitrox = { kind: 'nitrox' as const, path: 'u1/nx.jpg' }

describe('CardThumbs', () => {
  it('shows each photo, linked to the full-size image in a new tab', () => {
    const urls = new Map([[cardKey(cert), 'https://signed/cert'], [cardKey(nitrox), 'https://signed/nx']])
    render(<CardThumbs cards={[cert, nitrox]} urls={urls} pending={false} diverName="Ana" />)
    const img = screen.getByRole('img', { name: cp.alt(cp.kind.cert, 'Ana') })
    expect(img).toHaveAttribute('src', 'https://signed/cert')
    expect(img.closest('a')).toHaveAttribute('href', 'https://signed/cert')
    expect(img.closest('a')).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('img', { name: cp.alt(cp.kind.nitrox, 'Ana') })).toBeInTheDocument()
    expect(screen.getByText(cp.short.nitrox)).toBeInTheDocument()
  })

  it('flags a card the diver never uploaded', () => {
    render(<CardThumbs cards={[{ kind: 'cert', path: null }, { kind: 'nitrox', path: null }]} urls={new Map()} pending={false} diverName="Ana" />)
    expect(screen.getByText(cp.missing.cert)).toBeInTheDocument()
    expect(screen.getByText(cp.missing.nitrox)).toBeInTheDocument()
  })

  it('tells a photo still loading from one that could not be shown', () => {
    const { rerender } = render(<CardThumbs cards={[cert]} urls={new Map()} pending diverName="Ana" />)
    expect(screen.queryByText(cp.unavailable)).not.toBeInTheDocument()
    expect(screen.queryByText(cp.missing.cert)).not.toBeInTheDocument()
    rerender(<CardThumbs cards={[cert]} urls={new Map()} pending={false} diverName="Ana" />)
    expect(screen.getByText(cp.unavailable)).toBeInTheDocument()
  })

  it('renders nothing when there is no card to check', () => {
    const { container } = render(<CardThumbs cards={[]} urls={new Map()} pending={false} diverName="Ana" />)
    expect(container).toBeEmptyDOMElement()
  })
})
