import { describe, it, expect } from 'vitest'
import { buildChargeLines, chargesTotal, type ChargeLabels } from './charge-lines'

const LABELS: ChargeLabels = {
  base: 'Base',
  nondiverBase: label => `Base (${label})`,
  transport: 'Transport',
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
