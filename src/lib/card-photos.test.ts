// Fundive — tests for which card photos to show, and signing them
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

import { describe, it, expect, vi, beforeEach } from 'vitest'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { storage: { from: (b: string) => from(b) } } }))

import { cardKey, cardsToCheck, signCardPhotos } from './card-photos'

const diver = (p: Partial<Parameters<typeof cardsToCheck>[0] & object> = {}) => ({
  cert_level: 'AOW' as string | null,
  cert_card_path: 'u1/card.jpg', nitrox_card_path: null, deep_card_path: null,
  ...p,
})
const plainDive = { nitrox_required: false }
const nitroxDive = { nitrox_required: true }

describe('cardsToCheck', () => {
  it("shows a diver's card, and flags it when they name a level with no photo", () => {
    expect(cardsToCheck(diver(), plainDive, null)).toEqual([{ kind: 'cert', path: 'u1/card.jpg' }])
    expect(cardsToCheck(diver({ cert_card_path: null }), plainDive, null)).toEqual([{ kind: 'cert', path: null }])
  })

  it('asks nothing of a diver who names no level, unless a card is on file', () => {
    expect(cardsToCheck(diver({ cert_level: null, cert_card_path: null }), plainDive, null)).toEqual([])
    expect(cardsToCheck(diver({ cert_level: '  ', cert_card_path: null }), plainDive, null)).toEqual([])
    expect(cardsToCheck(diver({ cert_level: null }), plainDive, null)).toEqual([{ kind: 'cert', path: 'u1/card.jpg' }])
  })

  it('wants the nitrox card on a nitrox event, unless the diver takes the course with this booking', () => {
    expect(cardsToCheck(diver({ nitrox_card_path: 'u1/nx.jpg' }), plainDive, null)).toEqual([{ kind: 'cert', path: 'u1/card.jpg' }])
    expect(cardsToCheck(diver(), nitroxDive, null)).toEqual([
      { kind: 'cert', path: 'u1/card.jpg' }, { kind: 'nitrox', path: null },
    ])
    expect(cardsToCheck(diver(), nitroxDive, { nitrox_course_addon: true })).toEqual([{ kind: 'cert', path: 'u1/card.jpg' }])
  })

  it('shows a deep card on file, and flags none missing', () => {
    expect(cardsToCheck(diver({ deep_card_path: 'u1/deep.jpg' }), plainDive, null))
      .toContainEqual({ kind: 'deep', path: 'u1/deep.jpg' })
    expect(cardsToCheck(diver(), plainDive, null).some(c => c.kind === 'deep')).toBe(false)
  })

  it('shows nothing without a profile', () => {
    expect(cardsToCheck(null, nitroxDive, null)).toEqual([])
  })
})

describe('signCardPhotos', () => {
  beforeEach(() => from.mockReset())

  it('signs each bucket once, each path once, and leaves out what it could not sign', async () => {
    const calls: Array<{ bucket: string; paths: string[] }> = []
    from.mockImplementation((bucket: string) => ({
      createSignedUrls: (paths: string[]) => {
        calls.push({ bucket, paths })
        return Promise.resolve({
          data: paths.map(p => p === 'u2/card.jpg'
            ? { path: p, signedUrl: null, error: 'not allowed' }
            : { path: p, signedUrl: `https://signed/${bucket}/${p}`, error: null }),
          error: null,
        })
      },
    }))
    const cards = [
      { kind: 'cert' as const, path: 'u1/card.jpg' },
      { kind: 'cert' as const, path: 'u1/card.jpg' },
      { kind: 'cert' as const, path: 'u2/card.jpg' },
      { kind: 'nitrox' as const, path: 'u1/nx.jpg' },
      { kind: 'nitrox' as const, path: null },
    ]
    const { urls, failed } = await signCardPhotos(cards)

    expect(calls).toEqual([
      { bucket: 'cert-cards', paths: ['u1/card.jpg', 'u2/card.jpg'] },
      { bucket: 'nitrox-cards', paths: ['u1/nx.jpg'] },
    ])
    expect(urls.get(cardKey(cards[0]))).toBe('https://signed/cert-cards/u1/card.jpg')
    expect(urls.get(cardKey(cards[3]))).toBe('https://signed/nitrox-cards/u1/nx.jpg')
    expect(urls.has(cardKey(cards[2]))).toBe(false)
    // A card it may not read is final, not a failure to retry.
    expect(failed).toBe(false)
  })

  it('says a bucket request failed, keeping what the others signed', async () => {
    from.mockImplementation((bucket: string) => ({
      createSignedUrls: (paths: string[]) => bucket === 'nitrox-cards'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ data: paths.map(p => ({ path: p, signedUrl: `https://signed/${p}`, error: null })), error: null }),
    }))
    const cert = { kind: 'cert' as const, path: 'u1/card.jpg' }
    const { urls, failed } = await signCardPhotos([cert, { kind: 'nitrox', path: 'u1/nx.jpg' }])
    expect(failed).toBe(true)
    expect(urls.get(cardKey(cert))).toBe('https://signed/u1/card.jpg')
  })

  it('signs nothing when no card has a photo', async () => {
    expect((await signCardPhotos([{ kind: 'cert', path: null }])).urls.size).toBe(0)
    expect(from).not.toHaveBeenCalled()
  })
})
