import { describe, it, expect } from 'vitest'
import { buildChargeLines, chargesTotal, type ChargeLabels } from './charge-lines'

const LABELS: ChargeLabels = {
  base: 'Base',
  nondiverBase: label => `Base (${label})`,
  transport: 'Transport',
  transportOut: 'Transport (there only)',
  transportBack: 'Transport (back only)',
  nitroxCourse: 'Nitrox course',
}

describe('buildChargeLines: items listed in another currency', () => {
  it('names the listed price on the room and add-on lines, and charges the shop amount', () => {
    const lines = buildChargeLines({
      base: 3000,
      room: { label: 'Sea view', amount: 1600, listed: 'USD 50' },
      addons: [
        { label: 'Park fee', amount: 950, listed: 'USD 30' },
        { label: 'SMB', amount: 200, listed: null },
      ],
    }, LABELS)
    expect(lines).toEqual([
      { kind: 'base', label: 'Base', amount: 3000 },
      { kind: 'room', label: 'Room: Sea view (USD 50)', amount: 1600 },
      { kind: 'addon', label: 'Add-on: Park fee (USD 30)', amount: 950 },
      { kind: 'addon', label: 'Add-on: SMB', amount: 200 },
    ])
    // The listed prices are named, never summed.
    expect(chargesTotal(lines)).toBe(5750)
  })
})

describe('buildChargeLines: one-way rides', () => {
  it('names the leg on the transport line', () => {
    const out = buildChargeLines({ base: 3000, transport: 500, transportLeg: 'out' }, LABELS)
    expect(out.find(l => l.kind === 'transport')).toEqual({ kind: 'transport', label: 'Transport (there only)', amount: 500 })
    const back = buildChargeLines({ base: 3000, transport: 500, transportLeg: 'back' }, LABELS)
    expect(back.find(l => l.kind === 'transport')?.label).toBe('Transport (back only)')
  })

  it('keeps the plain label for the round trip', () => {
    const lines = buildChargeLines({ base: 3000, transport: 800, transportLeg: null }, LABELS)
    expect(lines.find(l => l.kind === 'transport')?.label).toBe('Transport')
  })
})
