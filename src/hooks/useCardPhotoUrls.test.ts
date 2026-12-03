// Fundive — tests for signing card photos, and signing them again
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

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const { signCardPhotos } = vi.hoisted(() => ({ signCardPhotos: vi.fn() }))
vi.mock('../lib/card-photos', async (importOriginal) => ({
  ...await importOriginal<typeof import('../lib/card-photos')>(),
  signCardPhotos: (...a: unknown[]) => signCardPhotos(...a),
}))

import { useCardPhotoUrls, RETRY_MS } from './useCardPhotoUrls'
import { cardKey, SIGNED_URL_TTL_SECONDS } from '../lib/card-photos'

const cert = { kind: 'cert' as const, path: 'u1/card.jpg' }
const CARDS = [cert]
const signed = (url: string, failed = false) => ({ urls: new Map(url ? [[cardKey(cert), url]] : []), failed })
// Let the hook's promise chain settle.
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

beforeEach(() => {
  vi.useFakeTimers()
  signCardPhotos.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('useCardPhotoUrls', () => {
  it('signs again before the URLs expire, so a board left open never shows a dead one', async () => {
    signCardPhotos.mockResolvedValueOnce(signed('https://a')).mockResolvedValueOnce(signed('https://b'))
    const { result } = renderHook(() => useCardPhotoUrls(CARDS))
    await flush()
    expect(result.current).toEqual({ urls: new Map([[cardKey(cert), 'https://a']]), pending: false })

    await act(async () => { vi.advanceTimersByTime(SIGNED_URL_TTL_SECONDS * 1000 - 60_000) })
    await flush()
    expect(signCardPhotos).toHaveBeenCalledTimes(2)
    expect(result.current.urls.get(cardKey(cert))).toBe('https://b')
  })

  it('retries a failed request, keeping the URLs it already had meanwhile', async () => {
    signCardPhotos
      .mockResolvedValueOnce(signed('', true))
      .mockResolvedValueOnce(signed('https://a'))
    const { result } = renderHook(() => useCardPhotoUrls(CARDS))
    await flush()
    expect(result.current.urls.size).toBe(0)
    expect(result.current.pending).toBe(false)

    await act(async () => { vi.advanceTimersByTime(RETRY_MS) })
    await flush()
    expect(result.current.urls.get(cardKey(cert))).toBe('https://a')
  })

  it('signs again when the board reconnects', async () => {
    signCardPhotos.mockResolvedValue(signed('https://a'))
    const { rerender } = renderHook(({ reload }) => useCardPhotoUrls(CARDS, true, reload), { initialProps: { reload: 0 } })
    await flush()
    rerender({ reload: 1 })
    await flush()
    expect(signCardPhotos).toHaveBeenCalledTimes(2)
  })

  it('signs nothing while disabled', async () => {
    renderHook(() => useCardPhotoUrls(CARDS, false))
    await flush()
    expect(signCardPhotos).not.toHaveBeenCalled()
  })
})
