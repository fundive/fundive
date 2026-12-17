/**
 * An add-on or room the shop lists in another currency carries that currency
 * and its price in it, both or neither (20261217100000). It is still charged
 * its price in the shop's currency; these pin what the database accepts.
 */
import { describe, it, expect, afterAll } from 'vitest'
import { adminClient } from './helpers'

const admin = adminClient()
const created: Array<{ table: 'addons' | 'rooms'; id: string }> = []

afterAll(async () => {
  for (const { table, id } of created) await admin.from(table as never).delete().eq('id', id)
})

const TABLES = [
  { table: 'addons' as const, charged: 'price' },
  { table: 'rooms'  as const, charged: 'added_price' },
]

describe.each(TABLES)('$table listed in another currency', ({ table, charged }) => {
  async function insert(fields: Record<string, unknown>) {
    const id = crypto.randomUUID()
    created.push({ table, id })
    return admin.from(table as never).insert({ id, display_title: 'Listed', [charged]: 950, ...fields } as never)
  }

  it('keeps a currency with the price listed in it', async () => {
    const { error } = await insert({ currency: 'USD', listed_price: 30 })
    expect(error).toBeNull()
  })

  it('keeps an item in the shop currency, with neither', async () => {
    const { error } = await insert({ currency: null, listed_price: null })
    expect(error).toBeNull()
  })

  it('refuses a currency with no listed price, and a listed price with no currency', async () => {
    expect((await insert({ currency: 'USD', listed_price: null })).error?.message).toMatch(/listed_price_with_currency/)
    expect((await insert({ currency: null, listed_price: 30 })).error?.message).toMatch(/listed_price_with_currency/)
  })

  it('refuses an item listed in another currency with no charged price', async () => {
    expect((await insert({ [charged]: null, currency: 'USD', listed_price: 30 })).error?.message).toMatch(/listed_has_price/)
    expect((await insert({ [charged]: null, currency: null, listed_price: null })).error).toBeNull()
  })

  it('refuses a currency that is not an ISO 4217 code', async () => {
    expect((await insert({ currency: 'usd', listed_price: 30 })).error?.message).toMatch(/currency_code/)
    expect((await insert({ currency: 'US$', listed_price: 30 })).error?.message).toMatch(/currency_code/)
  })

  it('refuses a negative listed price', async () => {
    expect((await insert({ currency: 'USD', listed_price: -1 })).error?.message).toMatch(/listed_price_nonnegative/)
  })
})
