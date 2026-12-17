import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mockQueryBuilder } from '../../tests/test-utils'
import type { BookingDetails } from '../types/database'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))

vi.mock('./supabase', () => ({
  supabase: { from: (...a: unknown[]) => from(...a) },
}))

beforeEach(() => {
  from.mockReset()
})

function tableMock(rows: Record<string, { data?: unknown; error?: unknown }>) {
  // The shop's prices: none set unless a test says so.
  rows = { shop_pricing: { data: null }, ...rows }
  from.mockImplementation((table: string) => {
    if (!(table in rows)) throw new Error(`unexpected table: ${table}`)
    return mockQueryBuilder(rows[table])
  })
}

const details = (d: Partial<BookingDetails>): BookingDetails => d as BookingDetails

// Room and add-on ids are uuids: the catalog drops any other value (see ./uuid).
const R1 = '00000000-0000-4000-8000-00000000000a'
const R2 = '00000000-0000-4000-8000-00000000000b'
const A1 = '00000000-0000-4000-8000-00000000001a'
const A2 = '00000000-0000-4000-8000-00000000001b'

describe('fetchChargeCatalog', () => {
  it('resolves known room and add-on ids to their label + amount', async () => {
    tableMock({
      rooms: { data: [{ id: R1, display_title: 'Deluxe', admin_title: 'deluxe-admin', added_price: 1500 }] },
      addons: { data: [{ id: A1, display_title: 'Camera', admin_title: 'cam-admin', price: 300 }] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([
      details({ room: { option_id: R1 }, add_ons: [A1] }),
    ])

    expect(catalog.roomPrices.get(R1)).toEqual({ label: 'Deluxe', amount: 1500 })
    expect(catalog.addonPrices.get(A1)).toEqual({ label: 'Camera', amount: 300 })
  })

  it('falls back to admin_title then id when display_title is null/empty', async () => {
    tableMock({
      rooms: {
        data: [
          { id: R1, display_title: null, admin_title: 'Admin Room', added_price: 100 },
          { id: R2, display_title: '', admin_title: null, added_price: 200 },
        ],
      },
      addons: { data: [] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ room: { option_id: R1 } }), details({ room: { option_id: R2 } })])

    expect(catalog.roomPrices.get(R1)?.label).toBe('Admin Room')
    expect(catalog.roomPrices.get(R2)?.label).toBe(R2)
  })

  it('treats a null price/added_price as amount 0', async () => {
    tableMock({
      rooms: { data: [{ id: R1, display_title: 'Free Room', admin_title: null, added_price: null }] },
      addons: { data: [{ id: A1, display_title: 'Free Addon', admin_title: null, price: null }] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ room: { option_id: R1 }, add_ons: [A1] })])

    expect(catalog.roomPrices.get(R1)).toEqual({ label: 'Free Room', amount: 0 })
    expect(catalog.addonPrices.get(A1)).toEqual({ label: 'Free Addon', amount: 0 })
  })

  it('drops ids that are referenced but absent from the fetched rows (no fallback entry)', async () => {
    tableMock({
      rooms: { data: [] },
      addons: { data: [] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ room: { option_id: 'missing' }, add_ons: ['gone'] })])

    expect(catalog.roomPrices.has('missing')).toBe(false)
    expect(catalog.addonPrices.has('gone')).toBe(false)
    expect(catalog.roomPrices.size).toBe(0)
    expect(catalog.addonPrices.size).toBe(0)
  })

  it('de-duplicates repeated room and add-on ids before querying', async () => {
    const inSpies: Record<string, ReturnType<typeof vi.fn>> = {}
    from.mockImplementation((table: string) => {
      const inSpy = vi.fn(() => Promise.resolve({ data: [], error: null }))
      inSpies[table] = inSpy
      return { select: () => ({ in: inSpy, maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    await fetchChargeCatalog([
      details({ room: { option_id: R1 }, add_ons: [A1, A2] }),
      details({ room: { option_id: R1 }, add_ons: [A1] }),
    ])

    expect(inSpies.rooms).toHaveBeenCalledWith('id', [R1])
    expect(inSpies.addons).toHaveBeenCalledWith('id', [A1, A2])
  })

  it('does not query a table when no ids of that kind are referenced', async () => {
    tableMock({
      addons: { data: [{ id: A1, display_title: 'Camera', admin_title: null, price: 300 }] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ add_ons: [A1] })])

    expect(from).toHaveBeenCalledWith('addons')
    expect(from).not.toHaveBeenCalledWith('rooms')
    expect(from).not.toHaveBeenCalledWith('payment_methods')
    expect(catalog.roomPrices.size).toBe(0)
    expect(catalog.addonPrices.get(A1)).toEqual({ label: 'Camera', amount: 300 })
  })

  it('returns empty maps and issues no query when nothing is referenced', async () => {
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([])

    expect(from).not.toHaveBeenCalled()
    expect(catalog.roomPrices.size).toBe(0)
    expect(catalog.addonPrices.size).toBe(0)
  })

  it('ignores null/undefined details and falsy ids when collecting', async () => {
    tableMock({
      rooms: { data: [{ id: R1, display_title: 'Deluxe', admin_title: null, added_price: 1500 }] },
      addons: { data: [{ id: A1, display_title: 'Camera', admin_title: null, price: 300 }] },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([
      null,
      undefined,
      details({ room: { option_id: null }, add_ons: ['', A1] }),
      details({ room: { option_id: R1 } }),
    ])

    expect(catalog.roomPrices.size).toBe(1)
    expect(catalog.roomPrices.get(R1)?.amount).toBe(1500)
    expect(catalog.addonPrices.size).toBe(1)
    expect(catalog.addonPrices.get(A1)?.amount).toBe(300)
  })

  // A malformed id would fail the whole .in() query and blank every name and price.
  it('leaves out an id that is not a uuid, rather than querying with it', async () => {
    tableMock({
      rooms: { data: [{ id: R1, display_title: 'Deluxe', admin_title: null, added_price: 1500 }] },
      addons: { data: [{ id: A1, display_title: 'Camera', admin_title: null, price: 300 }] },
    })
    const inArgs: unknown[] = []
    const real = from.getMockImplementation()!
    from.mockImplementation((table: string) => {
      const b = real(table) as Record<string, unknown>
      const inner = b.in as (...a: unknown[]) => unknown
      b.in = (...a: unknown[]) => { inArgs.push(a[1]); return inner(...a) }
      return b
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ room: { option_id: 'legacy-room' }, add_ons: ['nitrox', A1] }), details({ room: { option_id: R1 } })])

    expect(inArgs).toEqual(expect.arrayContaining([[R1], [A1]]))
    expect(catalog.roomPrices.get(R1)?.label).toBe('Deluxe')
    expect(catalog.addonPrices.get(A1)?.label).toBe('Camera')
  })

  it('yields empty maps when supabase returns null data (e.g. an error response)', async () => {
    tableMock({
      rooms: { data: null, error: { message: 'boom' } },
      addons: { data: null, error: { message: 'boom' } },
    })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')

    const catalog = await fetchChargeCatalog([details({ room: { option_id: R1 }, add_ons: [A1] })])

    expect(catalog.roomPrices.size).toBe(0)
    expect(catalog.addonPrices.size).toBe(0)
  })

  it("prices an old booking's gear and nitrox course at the shop's current prices", async () => {
    tableMock({ shop_pricing: { data: { nitrox_course_fee: 5000, nitrox_course_deposit: null, gear_prices: { BCD: 40 } } } })
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')
    const catalog = await fetchChargeCatalog([details({ nitrox_course_addon: true })])
    expect(catalog.pricing.nitroxCourseFee).toBe(5000)
    expect(catalog.pricing.gearPrices.BCD).toBe(40)
  })

  it('reads no prices when every booking carries its own frozen lines', async () => {
    tableMock({})
    const { fetchChargeCatalog } = await import('./booking-charge-catalog')
    await fetchChargeCatalog([details({ charges: [{ kind: 'base', label: 'Base', amount: 1 }] })])
    expect(from).not.toHaveBeenCalledWith('shop_pricing')
  })
})
