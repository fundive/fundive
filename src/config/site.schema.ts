import { z } from 'zod'
import { CONFIG_CONTRACT_VERSION } from './contract'
import type { SiteConfig } from './site'
import { SUPPORTED_LANGUAGES } from './languages'

// Runtime validation of a fork's fundive.config.ts. Kept separate from site.ts
// (which stays dependency-free so the pure config file's import graph never pulls
// in zod) and used by two places only: src/config/site.test.ts and the vite build
// guard. `z.infer` is asserted to equal SiteConfig so the schema and the type
// can't silently drift.

const url = z.string().regex(/^https?:\/\//, 'must be an absolute http(s) URL')

// Origins the app builds paths onto (the share link, emailed deep links) and
// compares verbatim against a request's Origin header (edge-function CORS). A
// trailing slash yields "…//register/<id>" and never matches an Origin, so
// reject it here rather than shipping a fork whose edge functions all 403.
const origin = url.refine(u => !u.endsWith('/'), 'must not end with a trailing slash')

export const siteConfigSchema = z.object({
  configVersion: z.number().int().positive(),
  identity: z.object({
    tagline: z.string(),
    appName: z.string().min(1),
    shopName: z.string().min(1),
    shortName: z.string().min(1),
    description: z.string().min(1),
    logoAlt: z.string().min(1),
  }),
  urls: z.object({
    site: origin,
    app: origin,
    radio: url.optional(),
    eventPage: url
      .refine(u => u.includes('{id}') || u.includes('{shortId}'), 'must contain {id} or {shortId} where the event id goes')
      .optional(),
  }),
  locale: z.object({
    timezone: z.string().min(1),
    currency: z.string().min(1),
    language: z.enum(SUPPORTED_LANGUAGES),
    units: z.enum(['metric', 'imperial']),
  }),
  theme: z.object({
    themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb hex color'),
    backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb hex color'),
    design: z.enum(['light', 'dark']).default('light'),
  }),
  assets: z.object({
    logo: z.string().min(1),
    favicon: z.string().min(1),
    icon192: z.string().min(1),
    icon512: z.string().min(1),
    appleTouchIcon: z.string().min(1),
    broadcast: z.string().min(1),
  }),
  features: z.object({
    radio: z.boolean(),
    push: z.boolean(),
    broadcast: z.boolean(),
    almanac: z.boolean().optional(),
    coralTracker: z.boolean().optional(),
    bathymetry: z.boolean().optional(),
    trashTracker: z.boolean().optional(),
  }),
  business: z.object({
    gearItems: z.array(z.string().min(1)).min(1),
    gearPrices: z.record(z.string(), z.number().nonnegative()),
    paymentDeadlineFallbackDays: z.number().int().positive(),
    nitroxCourseFee: z.number().nonnegative(),
    nitroxCourseDeposit: z.number().nonnegative().optional(),
    eventDurationHours: z.number().positive().optional(),
    tripKeywords: z.array(z.string().min(1)),
    boatManifest: z.object({
      boatName: z.string(),
      registration: z.string(),
      notes: z.array(z.string().min(1)),
    }),
  }).superRefine((business, ctx) => {
    // A priced item the catalog doesn't list is a typo, and it fails silently:
    // the item is simply never offered. A catalog item with no price is the
    // other way round and legitimate — that is how a shop marks gear divers may
    // own but cannot rent.
    const items = new Set(business.gearItems)
    for (const priced of Object.keys(business.gearPrices)) {
      if (items.has(priced)) continue
      ctx.addIssue({
        code: 'custom',
        path: ['gearPrices', priced],
        message: `gearPrices names "${priced}", which is not in gearItems`,
      })
    }
  }),
  weatherRegion: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    label: z.string().min(1),
  }),
})

// Compile-time proof the schema matches the hand-written SiteConfig type.
type SchemaShape = z.infer<typeof siteConfigSchema>
const _typeCheck: (a: SchemaShape) => SiteConfig = a => a
void _typeCheck

/**
 * Validate a config object and additionally assert its declared configVersion is
 * current. Throws a readable error listing every problem. Used by the vite build
 * guard and the config test.
 */
export function assertValidSiteConfig(config: unknown): void {
  const parsed = siteConfigSchema.safeParse(config)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map(i => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n')
    throw new Error(`Invalid fundive.config.ts:\n${issues}`)
  }
  if (parsed.data.configVersion < CONFIG_CONTRACT_VERSION) {
    throw new Error(
      `fundive.config.ts is configVersion ${parsed.data.configVersion} but core ` +
        `requires ${CONFIG_CONTRACT_VERSION}. Migrate your config to the current ` +
        'contract (see CHANGELOG.md) and bump configVersion.',
    )
  }
}
