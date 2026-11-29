import { siteConfig, type SiteFeatures } from './site'

/** The ocean-data modules a shop can include or leave out, each with its own
 *  tables, page and review queue. */
export const OCEAN_MODULES = ['almanac', 'coralTracker', 'bathymetry', 'trashTracker'] as const
export type OceanModule = typeof OCEAN_MODULES[number] & keyof SiteFeatures

/**
 * Whether this deployment runs a module. Omitted counts as on, so a shop
 * whose config predates the flags keeps every module it already had, and
 * turning one off is the explicit act.
 */
export function moduleEnabled(module: OceanModule, features: SiteFeatures = siteConfig.features): boolean {
  return features[module] !== false
}
