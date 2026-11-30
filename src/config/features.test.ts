import { describe, it, expect } from 'vitest'
import { moduleEnabled, OCEAN_MODULES } from './features'
import type { SiteFeatures } from './site'

const base: SiteFeatures = { radio: false, push: true, broadcast: false }

describe('moduleEnabled', () => {
  // A config written before the flags existed has to keep every module it
  // already ran; leaving one out is how a shop says nothing about it.
  it('treats an omitted module as on', () => {
    for (const module of OCEAN_MODULES) expect(moduleEnabled(module, base)).toBe(true)
  })

  it('turns off exactly the module set to false', () => {
    const features: SiteFeatures = { ...base, trashTracker: false }
    expect(moduleEnabled('trashTracker', features)).toBe(false)
    expect(moduleEnabled('almanac', features)).toBe(true)
    expect(moduleEnabled('coralTracker', features)).toBe(true)
    expect(moduleEnabled('bathymetry', features)).toBe(true)
  })

  it('keeps a module set to true on', () => {
    expect(moduleEnabled('almanac', { ...base, almanac: true })).toBe(true)
  })
})
