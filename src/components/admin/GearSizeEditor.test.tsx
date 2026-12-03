import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GearSizeEditor } from './GearSizeEditor'
import { stockedSizes, type GearModelWithSizes } from '../../lib/gear-sizing'
import type { Profile } from '../../types/database'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

const profile = {
  id: 'u1', name: 'Ada Lovelace', fin_size: 'M', bcd_size: null, wetsuit_size: 'L',
} as unknown as Profile

beforeEach(() => rpc.mockReset())

describe('GearSizeEditor', () => {
  it('saves only once a size has changed, and hands the new sizes back', async () => {
    rpc.mockResolvedValue({ error: null })
    const onProfilePatched = vi.fn()
    const user = userEvent.setup()
    render(<GearSizeEditor profile={profile} packItems={['BCD']} onProfilePatched={onProfilePatched} />)

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await user.type(screen.getByLabelText('BCD'), 'S')
    await user.click(save)

    expect(rpc).toHaveBeenCalledWith('update_diver_gear_sizes', {
      diver_id: 'u1', fin_size: 'M', bcd_size: 'S', wetsuit_size: 'L',
    })
    expect(onProfilePatched).toHaveBeenCalledWith('u1', { fin_size: 'M', bcd_size: 'S', wetsuit_size: 'L' })
  })

  it('says why a save failed and keeps the edit', async () => {
    rpc.mockResolvedValue({ error: { message: 'not allowed' } })
    const onProfilePatched = vi.fn()
    const user = userEvent.setup()
    render(<GearSizeEditor profile={profile} packItems={[]} onProfilePatched={onProfilePatched} />)

    await user.type(screen.getByLabelText('BCD'), 'S')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('not allowed')).toBeInTheDocument()
    expect(onProfilePatched).not.toHaveBeenCalled()
    expect(screen.getByLabelText('BCD')).toHaveValue('S')
  })

  it('offers the shop\'s stocked BCD sizes as a dropdown instead of free text', async () => {
    rpc.mockResolvedValue({ error: null })
    const onProfilePatched = vi.fn()
    const user = userEvent.setup()
    render(<GearSizeEditor profile={profile} packItems={[]} gearModels={models} onProfilePatched={onProfilePatched} />)

    const bcd = screen.getByLabelText('BCD')
    expect(bcd.tagName).toBe('SELECT')
    expect([...(bcd as HTMLSelectElement).options].map(o => o.value)).toEqual(['', 'S', 'M', 'L', 'XL'])
    await user.selectOptions(bcd, 'M')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(rpc).toHaveBeenCalledWith('update_diver_gear_sizes', {
      diver_id: 'u1', fin_size: 'M', bcd_size: 'M', wetsuit_size: 'L',
    })
  })

  it('keeps a saved BCD size that is no longer in the chart', () => {
    const p = { ...profile, bcd_size: 'XXL' } as Profile
    render(<GearSizeEditor profile={p} packItems={[]} gearModels={models} onProfilePatched={vi.fn()} />)
    const bcd = screen.getByLabelText('BCD') as HTMLSelectElement
    expect(bcd).toHaveValue('XXL')
    expect([...bcd.options].map(o => o.value)).toContain('XXL')
  })
})

const size = (label: string) => ({ label }) as GearModelWithSizes['sizes'][number]
const model = (gear_type: string, labels: string[], active = true) =>
  ({ id: gear_type + labels.join(), gear_type, active, sizes: labels.map(size) }) as unknown as GearModelWithSizes
const models = [
  model('bcd', ['L', 'S', 'M']),
  model('bcd', ['M', 'XL']),
  model('bcd', ['XS'], false),
  model('wetsuit', ['XXS']),
]

describe('stockedSizes', () => {
  it('lists each active model\'s sizes once, in rack order', () => {
    expect(stockedSizes(models, 'bcd')).toEqual(['S', 'M', 'L', 'XL'])
  })
  it('is empty when the shop has no chart for the type', () => {
    expect(stockedSizes(models, 'fins')).toEqual([])
    expect(stockedSizes(undefined, 'bcd')).toEqual([])
  })
})
