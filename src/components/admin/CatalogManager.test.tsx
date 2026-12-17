import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CatalogManager, type CatalogField } from './CatalogManager'
import { hasListedCurrency, listedPriceFields } from './listed-price-fields'
import { mockQueryBuilder } from '../../../tests/test-utils'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabase: { from: (...a: unknown[]) => from(...a) },
}))

beforeEach(() => {
  from.mockReset()
})

interface Row {
  id: string
  title: string | null
  price: number | null
}

const FIELDS: CatalogField<Row>[] = [
  { key: 'title', label: 'Display name', type: 'text', required: true },
  { key: 'price',        label: 'Price', type: 'number' },
]

function renderManager(seed: Row[]) {
  // Single shared builder lets us spy on whichever mutating call the test
  // exercises while still serving the initial select() with seed data.
  const inserts: unknown[] = []
  const updates: { payload: unknown; eq: [string, unknown] }[] = []
  const deletes: [string, unknown][] = []

  from.mockImplementation(() => {
    const builder = mockQueryBuilder({ data: seed }) as Record<string, unknown>
    builder.insert = (payload: unknown) => {
      inserts.push(payload)
      return Promise.resolve({ error: null })
    }
    builder.update = (payload: unknown) => ({
      eq: (col: string, val: unknown) => {
        updates.push({ payload, eq: [col, val] })
        return Promise.resolve({ error: null })
      },
    })
    builder.delete = () => ({
      eq: (col: string, val: unknown) => {
        deletes.push([col, val])
        return Promise.resolve({ error: null })
      },
    })
    return builder
  })

  render(
    <CatalogManager<Row>
      title="Test catalog"
      table={'things' as never}
      noun="thing"
      fields={FIELDS}
      rowLabel={r => r.title ?? r.id}
      rowDetail={r => r.price != null ? `${r.price}` : null}
    />
  )

  return { inserts, updates, deletes }
}

describe('CatalogManager', () => {
  it('lists existing rows with display name + detail', async () => {
    renderManager([
      { id: 'a', title: 'Twin', price: 1000 },
      { id: 'b', title: 'Single', price: 500 },
    ])

    expect(await screen.findByText('Twin')).toBeInTheDocument()
    expect(screen.getByText('Single')).toBeInTheDocument()
    expect(screen.getByText('1000')).toBeInTheDocument()
  })

  it('opens the create form, validates required fields, and inserts a new row with auto id', async () => {
    const { inserts } = renderManager([])
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /new thing/i }))

    // Required validation kicks in before we hit the network.
    await user.click(screen.getByRole('button', { name: /create thing/i }))
    expect(await screen.findByText(/Display name is required/i)).toBeInTheDocument()
    expect(inserts).toHaveLength(0)

    // Fill in and submit.
    await user.type(screen.getByLabelText(/display name/i), 'Suite')
    await user.type(screen.getByLabelText(/price/i), '7500')
    await user.click(screen.getByRole('button', { name: /create thing/i }))

    await waitFor(() => expect(inserts).toHaveLength(1))
    const payload = inserts[0] as Record<string, unknown>
    expect(typeof payload.id).toBe('string')
    expect(payload.id).toMatch(/[0-9a-f-]{36}/)
    expect(payload.title).toBe('Suite')
    expect(payload.price).toBe(7500)
    // List grew by one optimistically without a refetch.
    expect(screen.getByText('Suite')).toBeInTheDocument()
  })

  it('opens the edit form prefilled and updates by id without sending id in the payload', async () => {
    const { updates } = renderManager([{ id: 'r-1', title: 'Twin', price: 1000 }])
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /edit/i }))
    const nameInput = screen.getByLabelText(/display name/i) as HTMLInputElement
    expect(nameInput.value).toBe('Twin')

    await user.clear(nameInput)
    await user.type(nameInput, 'Twin Ocean View')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => expect(updates).toHaveLength(1))
    const { payload, eq } = updates[0]
    expect(eq).toEqual(['id', 'r-1'])
    expect((payload as Record<string, unknown>).title).toBe('Twin Ocean View')
    expect((payload as Record<string, unknown>).id).toBeUndefined()
  })

  it('deletes after confirmation and removes the row from the list', async () => {
    const { deletes } = renderManager([{ id: 'r-1', title: 'Twin', price: 1000 }])
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /^delete$/i }))
    // Confirm modal — second Delete button inside the dialog.
    const confirmButtons = await screen.findAllByRole('button', { name: /^delete$/i })
    await user.click(confirmButtons[confirmButtons.length - 1])

    await waitFor(() => expect(deletes).toHaveLength(1))
    expect(deletes[0]).toEqual(['id', 'r-1'])
    await waitFor(() => expect(screen.queryByText('Twin')).not.toBeInTheDocument())
  })
})

describe('CatalogManager — boolean fields', () => {
  interface FlagRow { id: string; name: string | null; active: boolean | null }
  const FLAG_FIELDS: CatalogField<FlagRow>[] = [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'active', label: 'Active', type: 'boolean' },
  ]

  function renderFlags(seed: FlagRow[]) {
    const inserts: unknown[] = []
    const updates: { payload: unknown }[] = []
    from.mockImplementation(() => {
      const builder = mockQueryBuilder({ data: seed }) as Record<string, unknown>
      builder.insert = (payload: unknown) => { inserts.push(payload); return Promise.resolve({ error: null }) }
      builder.update = (payload: unknown) => ({
        eq: () => { updates.push({ payload }); return Promise.resolve({ error: null }) },
      })
      return builder
    })
    render(
      <CatalogManager<FlagRow>
        title="Flags" table={'things' as never} noun="flag"
        fields={FLAG_FIELDS} rowLabel={r => r.name ?? r.id}
      />
    )
    return { inserts, updates }
  }

  it('serializes an unchecked box as false and a ticked one as true', async () => {
    const { inserts } = renderFlags([])
    const user = userEvent.setup()

    // First row: leave Active unchecked → false.
    await user.click(await screen.findByRole('button', { name: /new flag/i }))
    await user.type(screen.getByLabelText(/name/i), 'One')
    await user.click(screen.getByRole('button', { name: /create flag/i }))
    await waitFor(() => expect(inserts).toHaveLength(1))
    expect((inserts[0] as Record<string, unknown>).active).toBe(false)

    // Second row: tick Active → true.
    await user.click(screen.getByRole('button', { name: /new flag/i }))
    await user.type(screen.getByLabelText(/name/i), 'Two')
    await user.click(screen.getByLabelText('Active'))
    await user.click(screen.getByRole('button', { name: /create flag/i }))
    await waitFor(() => expect(inserts).toHaveLength(2))
    expect((inserts[1] as Record<string, unknown>).active).toBe(true)
  })

  it('prefills the checkbox state from an existing row on edit', async () => {
    renderFlags([{ id: 'r1', name: 'On', active: true }])
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /edit/i }))
    expect((screen.getByLabelText('Active') as HTMLInputElement).checked).toBe(true)
  })
})

describe('CatalogManager — select fields', () => {
  interface KindRow { id: string; name: string | null; kind: string }
  const KIND_FIELDS: CatalogField<KindRow>[] = [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'kind', label: 'Kind', type: 'select', hint: 'A course raises the deposit.', options: [
      { value: 'other', label: 'Other' },
      { value: 'course', label: 'Course' },
    ] },
  ]

  function renderKinds(seed: KindRow[]) {
    const inserts: unknown[] = []
    from.mockImplementation(() => {
      const builder = mockQueryBuilder({ data: seed }) as Record<string, unknown>
      builder.insert = (payload: unknown) => { inserts.push(payload); return Promise.resolve({ error: null }) }
      return builder
    })
    render(
      <CatalogManager<KindRow>
        title="Kinds" table={'things' as never} noun="kind row"
        fields={KIND_FIELDS} rowLabel={r => r.name ?? r.id}
      />
    )
    return { inserts }
  }

  it('starts a new row on the first option and saves the one picked', async () => {
    const { inserts } = renderKinds([])
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: /new kind row/i }))
    expect(screen.getByLabelText(/^kind/i)).toHaveValue('other')
    expect(screen.getByText('A course raises the deposit.')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/name/i), 'Deep')
    await user.selectOptions(screen.getByLabelText(/^kind/i), 'course')
    await user.click(screen.getByRole('button', { name: /create kind row/i }))

    await waitFor(() => expect(inserts).toHaveLength(1))
    expect((inserts[0] as Record<string, unknown>).kind).toBe('course')
  })
})

// An add-on or room listed in another currency: the listed price field shows
// once a currency other than the shop's is picked, and is required then.
describe('CatalogManager — listed price', () => {
  interface PricedRow { id: string; name: string | null; price: number | null; currency: string | null; listed_price: number | null }
  const PRICED_FIELDS: CatalogField<PricedRow>[] = [
    { key: 'name', label: 'Name', type: 'text', required: true },
    { key: 'price', label: 'Price (TWD)', type: 'number', required: hasListedCurrency },
    ...listedPriceFields<PricedRow>('TWD'),
  ]

  function renderPriced(seed: PricedRow[]) {
    const inserts: unknown[] = []
    const updates: unknown[] = []
    from.mockImplementation(() => {
      const builder = mockQueryBuilder({ data: seed }) as Record<string, unknown>
      builder.insert = (payload: unknown) => { inserts.push(payload); return Promise.resolve({ error: null }) }
      builder.update = (payload: unknown) => ({
        eq: () => { updates.push(payload); return Promise.resolve({ error: null }) },
      })
      return builder
    })
    render(
      <CatalogManager<PricedRow>
        title="Add-ons" table="addons" noun="add-on"
        fields={PRICED_FIELDS} rowLabel={r => r.name ?? r.id}
      />
    )
    return { inserts, updates }
  }

  it('starts on the shop currency, with no listed price to fill in', async () => {
    const { inserts } = renderPriced([])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /new add-on/i }))
    expect(screen.getByLabelText(/^listed in/i)).toHaveValue('')
    expect(screen.getByRole('option', { name: 'TWD (shop currency)' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/listed price/i)).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/^name/i), 'SMB')
    await user.type(screen.getByLabelText(/^price/i), '200')
    await user.click(screen.getByRole('button', { name: /create add-on/i }))
    await waitFor(() => expect(inserts).toHaveLength(1))
    expect(inserts[0]).toMatchObject({ price: 200, currency: null, listed_price: null })
  })

  it('asks for the listed price once another currency is picked, and saves both prices', async () => {
    const { inserts } = renderPriced([])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /new add-on/i }))
    await user.type(screen.getByLabelText(/^name/i), 'Park fee')
    await user.type(screen.getByLabelText(/^price/i), '950')
    await user.selectOptions(screen.getByLabelText(/^listed in/i), 'USD')

    // Required while shown: no save without it.
    await user.click(screen.getByRole('button', { name: /create add-on/i }))
    expect(screen.getByText(/listed price, in that currency is required/i)).toBeInTheDocument()
    expect(inserts).toHaveLength(0)

    await user.type(screen.getByLabelText(/listed price/i), '30')
    await user.click(screen.getByRole('button', { name: /create add-on/i }))
    await waitFor(() => expect(inserts).toHaveLength(1))
    expect(inserts[0]).toMatchObject({ price: 950, currency: 'USD', listed_price: 30 })
  })

  // Listed at "USD 30" with no charged price, divers would see that and pay nothing.
  it('requires the charged price once a listed currency is picked, and only then', async () => {
    const { inserts } = renderPriced([])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /new add-on/i }))
    expect(screen.getByText('Price (TWD)')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/^name/i), 'Park fee')
    await user.selectOptions(screen.getByLabelText(/^listed in/i), 'USD')
    expect(screen.getByText('Price (TWD) *')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/listed price/i), '30')
    await user.click(screen.getByRole('button', { name: /create add-on/i }))
    expect(screen.getByText(/price \(TWD\) is required/i)).toBeInTheDocument()
    expect(inserts).toHaveLength(0)

    await user.type(screen.getByLabelText(/^price/i), '950')
    await user.click(screen.getByRole('button', { name: /create add-on/i }))
    await waitFor(() => expect(inserts).toHaveLength(1))
    expect(inserts[0]).toMatchObject({ price: 950, currency: 'USD', listed_price: 30 })
  })

  it('shows a stored currency that is not among the choices as itself, rather than the first choice', async () => {
    // Listed in TWD before the shop made TWD its own currency: TWD is no longer
    // offered as another currency, but the row still holds it.
    renderPriced([{ id: 'a1', name: 'Park fee', price: 950, currency: 'TWD', listed_price: 950 }])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^edit$/i }))
    expect(screen.getByLabelText(/^listed in/i)).toHaveValue('TWD')
    expect(screen.getByRole('option', { name: 'TWD' })).toBeInTheDocument()
  })

  it('clears the listed price when an item goes back to the shop currency', async () => {
    const { updates } = renderPriced([{ id: 'a1', name: 'Park fee', price: 950, currency: 'USD', listed_price: 30 }])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^edit$/i }))
    expect(screen.getByLabelText(/listed price/i)).toHaveValue(30)
    await user.selectOptions(screen.getByLabelText(/^listed in/i), '')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(updates).toHaveLength(1))
    expect(updates[0]).toMatchObject({ currency: null, listed_price: null })
  })
})
