import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AdminDiverCategoriesPage } from './AdminDiverCategoriesPage'
import { mockQueryBuilder } from '../../../tests/test-utils'
import { t } from '../../i18n'

const { from } = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: { from: (...a: unknown[]) => from(...a) } }))
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }))

const dc = t.admin.catalog.diverCategories
const c = t.admin.catalog

let inserts: unknown[]
beforeEach(() => {
  inserts = []
  from.mockReset()
  from.mockImplementation((table: string) => {
    expect(table).toBe('diver_categories')
    const builder = mockQueryBuilder({ data: [
      { id: 'c1', label: 'Freediver', description: 'Breath-hold only', retired: false },
      { id: 'c2', label: 'Old club', description: null, retired: true },
    ] }) as Record<string, unknown>
    builder.insert = (payload: unknown) => { inserts.push(payload); return Promise.resolve({ error: null }) }
    return builder
  })
})

describe('AdminDiverCategoriesPage', () => {
  it('lists the categories, marking a retired one', async () => {
    render(<AdminDiverCategoriesPage />)
    expect(await screen.findByText('Freediver')).toBeInTheDocument()
    expect(screen.getByText('Breath-hold only')).toBeInTheDocument()
    expect(screen.getByText(dc.retiredTag)).toBeInTheDocument()
  })

  it('creates a category with a name, and not retired', async () => {
    const user = userEvent.setup()
    render(<AdminDiverCategoriesPage />)
    await user.click(await screen.findByRole('button', { name: c.newItem(dc.noun) }))
    await user.type(screen.getByPlaceholderText(dc.labelPh), 'Snorkeler')
    await user.click(screen.getByRole('button', { name: c.createItem(dc.noun) }))
    await waitFor(() => expect(inserts).toHaveLength(1))
    expect(inserts[0]).toMatchObject({ label: 'Snorkeler', description: null, retired: false })
  })

  it('says what deleting does to the people in it', async () => {
    const user = userEvent.setup()
    render(<AdminDiverCategoriesPage />)
    await screen.findByText('Freediver')
    await user.click(screen.getAllByRole('button', { name: c.delete })[0])
    expect(await screen.findByText(dc.deleteBody('Freediver'))).toBeInTheDocument()
  })
})
