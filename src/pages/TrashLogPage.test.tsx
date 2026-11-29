import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TrashLogPage } from './TrashLogPage'
import { mockQueryBuilder } from '../../tests/test-utils'
import { t } from '../i18n'
import { TRASH_AMOUNTS } from '../types/database'

const authState = { role: 'diver' as 'diver' | 'staff' }

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'diver-1' },
    profile: { id: 'diver-1', role: authState.role },
    loading: false,
  }),
}))

const sites = [
  { id: 'site-1', name: 'Bat Cave', kind: 'dive', region: 'Longdong', active: true },
  { id: 'site-2', name: 'Dragon Head', kind: 'dive', region: null, active: true },
  { id: 'site-3', name: 'Hehuanshan', kind: 'adventure', region: null, active: true },
]

vi.mock('../lib/dive-sites', async importOriginal => ({
  ...(await importOriginal<typeof import('../lib/dive-sites')>()),
  fetchDiveSites: vi.fn(async () => sites),
}))

const rpc = vi.fn()
const tables: Record<string, unknown[]> = {}
const from = vi.fn((table: string) => mockQueryBuilder({ data: tables[table] ?? [], error: null }))

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: (...args: unknown[]) => from(...args),
  },
}))

const approvedLog = {
  id: 'log-1',
  site_id: 'site-1',
  site_name: 'Bat Cave',
  site_kind: 'dive',
  created_at: '2026-08-02T00:00:00Z',
  obs_date: '2026-08-01',
  amount: 'noticeable',
  kinds: ['plastic', 'fishing_gear'],
  piece_count: null,
  notes: null,
  diver_display: 'Mei',
}

const ownLog = {
  id: 'own-1',
  created_at: '2026-08-02T00:00:00Z',
  updated_at: '2026-08-02T00:00:00Z',
  diver_id: 'diver-1',
  site_id: 'site-1',
  obs_date: '2026-08-01',
  amount: 'minimal',
  kinds: ['glass'],
  piece_count: null,
  notes: 'By the entry steps',
  status: 'pending',
  approved_by: null,
  approved_at: null,
  staff_notes: null,
}

function mockRpc(overrides: Record<string, unknown[]> = {}) {
  rpc.mockImplementation(async (name: string) => ({ data: overrides[name] ?? [], error: null }))
}

async function ready() {
  return screen.findByRole('button', { name: t.trash.submitRecord })
}

describe('TrashLogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.role = 'diver'
    tables.trash_logs = []
    mockRpc()
  })

  it('files the amount, the materials, a count and a note', async () => {
    const user = userEvent.setup()
    render(<TrashLogPage />)
    await ready()

    await user.selectOptions(screen.getByLabelText(t.trash.site), 'site-1')
    await user.selectOptions(screen.getByLabelText(t.trash.amount), 'noticeable')
    await user.click(screen.getByLabelText(t.trash.kinds.plastic))
    await user.click(screen.getByLabelText(t.trash.kinds.fishing_gear))
    await user.type(screen.getByLabelText(t.trash.pieceCount), '23')
    await user.type(screen.getByLabelText(t.trash.notes), 'Ghost net at 15 m')
    await user.click(screen.getByRole('button', { name: t.trash.submitRecord }))

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('submit_trash_log', expect.objectContaining({
      p_site_id: 'site-1',
      p_amount: 'noticeable',
      p_kinds: ['plastic', 'fishing_gear'],
      p_piece_count: 23,
      p_notes: 'Ghost net at 15 m',
    })))
    expect(await screen.findByText(t.trash.submitted)).toBeInTheDocument()
  })

  // "None" is "looked, saw none" — the reading a clean site produces.
  it('files "none" as an answer and stops asking what kind', async () => {
    const user = userEvent.setup()
    render(<TrashLogPage />)
    await ready()

    await user.selectOptions(screen.getByLabelText(t.trash.site), 'site-1')
    await user.selectOptions(screen.getByLabelText(t.trash.amount), 'none')
    expect(screen.getByLabelText(t.trash.kinds.plastic)).toBeDisabled()
    expect(screen.getByLabelText(t.trash.pieceCount)).toBeDisabled()
    await user.click(screen.getByRole('button', { name: t.trash.submitRecord }))

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('submit_trash_log',
      expect.objectContaining({ p_amount: 'none', p_kinds: [] })))
  })

  it('offers every amount band', async () => {
    render(<TrashLogPage />)
    await ready()

    const field = screen.getByLabelText(t.trash.amount)
    for (const amount of TRASH_AMOUNTS) {
      expect(within(field).getByRole('option', { name: t.trash.amounts[amount] })).toBeInTheDocument()
    }
  })

  // A note alone is a comment, not a reading, and the table refuses one; the
  // form says so before the round trip.
  it('asks for an amount or a kind before filing', async () => {
    const user = userEvent.setup()
    render(<TrashLogPage />)
    await ready()

    await user.selectOptions(screen.getByLabelText(t.trash.site), 'site-1')
    await user.type(screen.getByLabelText(t.trash.notes), 'Saw a tire')
    await user.click(screen.getByRole('button', { name: t.trash.submitRecord }))

    expect(screen.getByText(t.trash.readingRequired)).toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalledWith('submit_trash_log', expect.anything())
  })

  it('offers only the places of the toggled kind', async () => {
    const user = userEvent.setup()
    render(<TrashLogPage />)
    await ready()

    const picker = screen.getByLabelText(t.trash.site)
    expect(within(picker).queryByText('Hehuanshan')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /adventure/i }))
    expect(within(screen.getByLabelText(t.trash.site)).getByText('Hehuanshan')).toBeInTheDocument()
  })

  it('reads the approved record by site, tallied', async () => {
    const user = userEvent.setup()
    mockRpc({
      trash_logs_in_range: [
        approvedLog,
        { ...approvedLog, id: 'log-2', diver_display: 'Jun', kinds: ['plastic'] },
        { ...approvedLog, id: 'log-3', site_id: 'site-2', site_name: 'Dragon Head', amount: 'none', kinds: [] },
      ],
    })
    render(<TrashLogPage />)
    await user.click(await screen.findByRole('tab', { name: t.trash.tabView }))

    const batCave = screen.getByRole('heading', { name: 'Bat Cave' }).closest('section')!
    expect(within(batCave).getByText(t.trash.logCount(2))).toBeInTheDocument()
    const kinds = within(batCave).getByText(t.trash.kindsLabel, { selector: 'h5, span, p, div' }).closest('div')!
    expect(within(kinds).getByText(t.trash.kinds.plastic).parentElement).toHaveTextContent('2')
    expect(screen.getByRole('heading', { name: 'Dragon Head' })).toBeInTheDocument()
  })

  it('opens a pending log of the diver’s own in the form, as it was filed', async () => {
    const user = userEvent.setup()
    tables.trash_logs = [ownLog]
    render(<TrashLogPage />)
    await user.click(await screen.findByRole('tab', { name: t.trash.tabMine }))

    expect(screen.getByText('By the entry steps')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: t.trash.editEntry }))

    expect(screen.getByText(t.trash.editHeading)).toBeInTheDocument()
    expect((screen.getByLabelText(t.trash.amount) as HTMLSelectElement).value).toBe('minimal')
    expect(screen.getByLabelText(t.trash.kinds.glass)).toBeChecked()
    expect(screen.getByLabelText(t.trash.site)).toBeDisabled()
    expect(screen.getByLabelText(t.trash.obsDate)).toBeDisabled()
  })

  it('locks a log staff have already ruled on', async () => {
    const user = userEvent.setup()
    tables.trash_logs = [{ ...ownLog, status: 'approved' }]
    render(<TrashLogPage />)
    await user.click(await screen.findByRole('tab', { name: t.trash.tabMine }))

    expect(screen.getByText(t.trash.reviewedLocked)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.trash.editEntry })).not.toBeInTheDocument()
  })

  it('withdraws a pending log after asking', async () => {
    const user = userEvent.setup()
    tables.trash_logs = [ownLog]
    render(<TrashLogPage />)
    await user.click(await screen.findByRole('tab', { name: t.trash.tabMine }))

    await user.click(screen.getByRole('button', { name: t.trash.withdrawEntry }))
    await user.click(screen.getByRole('button', { name: t.trash.withdrawYes }))

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('withdraw_trash_log', { p_log_id: 'own-1' }))
  })

  it('shows staff the review queue and files their ruling', async () => {
    const user = userEvent.setup()
    authState.role = 'staff'
    mockRpc({ trash_pending_logs: [approvedLog] })
    render(<TrashLogPage />)

    expect(await screen.findByText(`${t.trash.moderation} (1)`)).toBeInTheDocument()
    await user.type(screen.getByLabelText(t.trash.staffNotes), 'Thanks')
    await user.click(screen.getByRole('button', { name: t.trash.approve }))

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('moderate_trash_log', {
      p_log_id: 'log-1', p_status: 'approved', p_staff_notes: 'Thanks',
    }))
  })

  it('keeps the review queue from a diver', async () => {
    render(<TrashLogPage />)
    await ready()
    expect(screen.queryByText(new RegExp(t.trash.moderation))).not.toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalledWith('trash_pending_logs')
  })
})
