// Palette tokens — single source of truth for the app's surface styles.
// Components compose these instead of hard-coding class strings, so a component
// never needs to know which design variant is active.
//
// DESIGN VARIANTS. Every token below is `pick(light, dark)`:
//   • 'light' — the light look. Cards are translucent white
//     over navy water; text is dark; nav chrome is deep navy. (Matches the public
//     site: light-blue surfaces, navy identity, red accent hairline.)
//   • 'dark'  — the dark ocean look. Cards are frosted glass over a deep
//     ocean-night body; text is light; accents are reef teal / mauve neon.
// The fork picks one in fundive.config.ts (`theme.design`); it is a build-time
// constant here, so `pick()` folds to a single string per build. Both literals
// stay in the source, so Tailwind's scanner generates utilities for whichever
// theme is active. The palette/radius/font/body differences live in
// src/index.css under `:root[data-theme="dark"]`.
//
// The categorical event-type rainbow and red status/Beta signal intentionally
// stay on the raw Tailwind palette in both themes (not tokenized here).

import { siteConfig } from '../config/site'

const DARK = siteConfig.theme.design === 'dark'

/** True when the 'dark' design variant is active. */
export const isDark = DARK

/**
 * Choose the class string for the active design variant. Exported for the rare
 * inline spot that needs a theme-specific literal with no matching token — pass
 * the exact current (light) classes first so 'light' rendering is unchanged,
 * and the dark-theme equivalent second. Both literals stay in the source, so
 * Tailwind's scanner generates whichever the build needs.
 */
export function pick(light: string, dark: string): string {
  return DARK ? dark : light
}

// ── Page surfaces ──────────────────────────────────────────────────
// light: page bg is deep navy (the "water"), cards float on top in white.
// dark:  page is transparent — the fixed ocean body gradient (index.css) is the
//         background, so every tab sits on the same water.
export const PAGE         = pick('bg-brand-900 text-white', 'text-brand-50')

// Light hierarchy for loose text directly on the page (headings, section
// labels, empty states) — not inside a card.
export const PAGE_HEADING = pick('text-white', 'text-white')
export const PAGE_BODY    = pick('text-white/80', 'text-brand-100/80')

// ── Cards & panels ─────────────────────────────────────────────────
// light: translucent white cards over the navy water.
// dark:  frosted glass panels; CARD_ELEVATED adds the reef neon glow.
export const CARD          = pick(
  'bg-white/70 backdrop-blur-md border border-surface-200 rounded-xl',
  'glass glass-hover rounded-2xl',
)
export const CARD_ELEVATED = pick(
  'bg-white/65 backdrop-blur-md border border-accent rounded-2xl shadow-lg',
  'glass glow-teal rounded-2xl',
)

// ── Modals ─────────────────────────────────────────────────────────
export const MODAL_BACKDROP = pick(
  'fixed inset-0 bg-brand-900/60 backdrop-blur-sm z-50',
  'fixed inset-0 bg-brand-950/70 backdrop-blur-sm z-50',
)
export const MODAL_PANEL    = pick(
  'bg-white/75 backdrop-blur-md border border-accent rounded-2xl shadow-2xl',
  'glass glow-mauve rounded-2xl shadow-2xl',
)

// ── Text hierarchy on the card surface ─────────────────────────────
// light: dark ink on translucent-white cards (must stay legible against the
//         navy showing through — brand-950 headings, font-medium body).
// dark:  light ink on dark glass; muted/subtle tiers don't drop below /55.
export const TEXT_HEADING = pick('text-brand-950 font-bold',      'text-white font-bold')
export const TEXT_BODY    = pick('text-brand-950 font-medium',    'text-brand-50/90 font-medium')
export const TEXT_MUTED   = pick('text-brand-900 font-medium',    'text-brand-100/70')
export const TEXT_SUBTLE  = pick('text-brand-900/80 font-medium', 'text-brand-100/55')
export const TEXT_LINK    = pick('text-brand-800 font-semibold hover:underline', 'text-reef-300 font-semibold hover:text-reef-200 hover:underline')

// Status ink ON A CARD. The card is pale in 'light' and dark glass in 'dark',
// so a single raw `text-red-700` is legible in one look and invisible in the
// other. Text sitting on a light status *banner* (bg-red-50, bg-amber-50 …)
// is a different case — that surface stays pale in both looks, so it keeps the
// raw dark ink from the same hue and must NOT use these.
export const TEXT_DANGER  = pick('text-red-700',     'text-red-300')
export const TEXT_WARNING = pick('text-amber-800',   'text-amber-300 font-semibold')
export const TEXT_SUCCESS = pick('text-emerald-800', 'text-emerald-300')
/** "Covered by someone else" — the payer/proxy marker on a booking row. */
export const TEXT_PROXY   = pick('text-violet-700',  'text-violet-300')
/** "Added by someone else" — who created a booking, when it was not the diver. */
export const TEXT_ORIGIN  = pick('text-sky-800',     'text-sky-300')
/** A course finished across two scheduled courses: the roster's continuation
 *  badge and partial-days note. */
export const TEXT_CONTINUES = pick('text-teal-800', 'text-teal-300')

export const TEXT_ERROR   = `${TEXT_DANGER} font-semibold`

// ── Text hierarchy on the deep navy chrome (nav bars) ──────────────
export const ON_DEEP_BODY    = pick('text-white/80', 'text-white/80')
export const ON_DEEP_MUTED   = pick('text-white/70', 'text-white/70')
export const ON_DEEP_SUBTLE  = pick('text-white/60', 'text-white/60')
export const ON_DEEP_LINK    = pick(
  'text-amber-300 font-semibold hover:text-amber-200 hover:underline',
  'text-reef-300 font-semibold hover:text-reef-200 hover:underline',
)

// ── Buttons ────────────────────────────────────────────────────────
// px-4 belongs here, not at the call sites. Most callers stretch these with
// flex-1 or w-full, which hid the omission — but a button sized to its own
// label (an inline Approve / Reject) sat flush against its text. Harmless for
// the stretched cases: the padding is inside a width they already have.
const BUTTON_BASE = 'font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50'
// Primary: light = solid navy; dark = reef teal on dark ink (reads on the glow).
export const BTN_PRIMARY = `${BUTTON_BASE} ${pick('bg-brand-900 hover:bg-brand-950 text-white', 'bg-reef-500 hover:bg-reef-400 text-slate-950')}`
export const BTN_GHOST   = `${BUTTON_BASE} ${pick('border border-brand-900 text-brand-900 hover:bg-surface-100', 'border border-white/20 text-brand-50 hover:bg-white/10')}`
export const BTN_DANGER  = `${BUTTON_BASE} ${pick('bg-surface-100 hover:bg-red-100 text-red-700 border border-accent', 'bg-red-500/15 hover:bg-red-500/25 text-red-200 border border-red-400/40')}`
export const BTN_LIGHT   = `${BUTTON_BASE} ${pick('bg-white text-brand-900 hover:bg-surface-100', 'bg-white/10 hover:bg-white/20 text-brand-50 border border-white/15')}`

// Outline "cancel / dismiss" button used in modal + form footers. Layout width
// (e.g. flex-1) stays at the call site — this token is just the button identity.
export const BTN_SECONDARY = pick(
  'py-2 rounded-lg text-sm font-medium text-brand-900 border border-surface-300 hover:bg-surface-50 disabled:opacity-50',
  'py-2 rounded-lg text-sm font-medium text-brand-50 border border-white/20 hover:bg-white/10 disabled:opacity-50',
)

// Compact inline-action buttons — the same three variants above at row size
// (text-xs · px-3 py-1) for dense action rows like the admin user-card controls,
// where a full-height BTN_* would dominate. inline-flex so a <Link> and a
// <button> line up identically.
// Geometry for the app's small buttons. Exported so surfaces that need their
// own colors — a button sitting on a light status-palette banner, where the
// BTN_XS_* dark-surface colors would be invisible — still get the same size,
// padding and radius as every other small button.
export const BTN_XS_BASE = 'inline-flex items-center justify-center text-xs font-semibold px-3 py-1 rounded-lg transition-colors disabled:opacity-50'
// Small buttons that sit ON a light status banner (bg-amber-50, bg-emerald-50
// …). Those banners keep the raw status palette in both looks, so a button
// there cannot take the theme's ink — it borrows the banner's own hue.
export const BTN_XS_ON_AMBER   = `${BTN_XS_BASE} border border-amber-400 text-amber-900 hover:bg-amber-100`
export const BTN_XS_ON_EMERALD = `${BTN_XS_BASE} border border-emerald-400 text-emerald-900 hover:bg-emerald-100`

// The multi-select bar and other deep-navy chrome are dark in BOTH looks, so a
// button there is light-on-dark either way.
export const BTN_XS_ON_DEEP    = `${BTN_XS_BASE} border border-white/30 text-white hover:bg-white/10`

export const BTN_XS_PRIMARY = `${BTN_XS_BASE} ${pick('bg-brand-900 hover:bg-brand-950 text-white', 'bg-reef-500 hover:bg-reef-400 text-slate-950')}`
export const BTN_XS_GHOST   = `${BTN_XS_BASE} ${pick('border border-brand-900 text-brand-900 hover:bg-surface-100', 'border border-white/20 text-brand-50 hover:bg-white/10')}`
export const BTN_XS_DANGER  = `${BTN_XS_BASE} ${pick('bg-surface-100 hover:bg-red-100 text-red-700 border border-accent', 'bg-red-500/15 hover:bg-red-500/25 text-red-200 border border-red-400/40')}`

// ── Inputs ─────────────────────────────────────────────────────────
/** A value read off a gesture, floating over the thing it describes — the
 *  depth under a finger while a point of seabed is being pulled. Carries the
 *  primary control's fill so it reads as the app speaking, not as part of the
 *  scene it sits on. */
export const BADGE_READOUT = `rounded-md px-2 py-0.5 text-xs font-semibold ${pick('bg-brand-900 text-white', 'bg-reef-500 text-slate-950')}`

/** One chosen thing in a list of them — a wildlife sighting, and whatever
 *  comes next that reads the same way. Filled and outlined so a set of them
 *  scans as items rather than as a run of words. */
export const CHIP = `flex items-center gap-2 rounded-lg border px-2 py-1 ${pick('border-surface-300 bg-surface-50', 'border-white/15 bg-white/5')}`

/** The same shape for something nobody has vouched for: outlined, unfilled,
 *  dashed. It has to be legible without reading as an equal of the ones the
 *  catalog stands behind. */
export const CHIP_UNVERIFIED = `flex items-center gap-2 rounded-lg border border-dashed px-2 py-1 ${pick('border-surface-300', 'border-white/15')}`

/** A block of form inside a form — a sub-question opened inline, marked off by
 *  its own outline rather than by a modal. */
export const PANEL_INSET = `rounded-lg border p-3 ${pick('border-surface-300', 'border-white/15')}`

/** A row that is a button: the whole line highlights under the pointer. */
export const ROW_HOVER = pick('hover:bg-surface-100', 'hover:bg-white/10')

/** A queue row, a diver's details beside the buttons that decide them: stacked
 *  below `sm`, side by side from there up. Beside two or three buttons a phone
 *  leaves the details a few pixels, rendered one letter per line. */
export const QUEUE_ROW = 'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'

/** A diver's name with the Profile button (and any badges) beside it. It wraps
 *  and never truncates, since truncating would cut the button off first. The
 *  name in it takes NAME_WRAP. */
export const NAME_LINE = 'flex flex-wrap items-center gap-x-2 gap-y-1'

/** The name in a NAME_LINE. `break-words` alone cannot wrap an unbroken name in
 *  a flex line, whose items will not shrink below their longest word; `min-w-0`
 *  lets it, so a long name wraps rather than widening the card. */
export const NAME_WRAP = 'min-w-0 break-words'

/** A tray of controls floating over a rendered scene. The scene paints its own
 *  colors and they are not the app's, so the tray brings a ground of its own
 *  rather than trusting whatever the camera happens to be pointing at. */
export const OVERLAY_PANEL = `rounded-lg p-1 backdrop-blur-sm ${pick('bg-white/80', 'bg-brand-950/70')}`

/** One key of the on-screen movement pad over a rendered scene. Thumb-sized
 *  because a phone has no W A S D, and `touch-none` because the browser would
 *  otherwise read a held key as a scroll and take the gesture. */
const PAD_KEY_BASE = `flex h-9 select-none touch-none items-center justify-center rounded-md font-semibold ${pick('border border-brand-900 text-brand-900 hover:bg-surface-100 active:bg-surface-200', 'border border-white/20 text-brand-50 hover:bg-white/10 active:bg-white/20')}`

/** A key carrying a glyph: square, because an arrow has no reading direction
 *  to make room for. */
export const PAD_KEY = `${PAD_KEY_BASE} w-9 text-sm`

/** A key carrying a word.
 *
 *  Square would clip it — "Down" does not fit in 36 px, and neither does 下潛 —
 *  so the key grows to its label and keeps the square's height and a margin
 *  either side. `min-w-9` holds the family resemblance when the word is one
 *  character, which in Japanese it is. */
export const PAD_KEY_WIDE = `${PAD_KEY_BASE} min-w-9 whitespace-nowrap px-2 text-xs`

export const INPUT       = pick(
  'w-full bg-white border border-surface-300 rounded-lg px-3 py-2 text-brand-900 focus:outline-none focus:border-brand-900',
  'w-full bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-brand-50 placeholder:text-brand-100/40 focus:outline-none focus:border-reef-400',
)
export const INPUT_LABEL = pick('block text-sm text-brand-900 mb-1', 'block text-sm text-brand-100 mb-1')
// The input the two registration forms use. Their steps render on a pale card
// in both looks — bg-white and text-brand-900 are remapped for the dark theme
// in index.css — so this is one literal, not a pick().
export const INPUT_REGISTER = 'w-full bg-white border border-surface-300 rounded-lg px-2 py-2 text-sm text-brand-900 focus:outline-none focus:border-brand-900'

// ── Inline error notes ─────────────────────────────────────────────
// ERROR_NOTE sits on the navy chrome; ERROR_NOTE_LIGHT inside a card. In dark
// both live on dark glass, so both are light-red on a translucent red wash.
export const ERROR_NOTE       = pick(
  'text-xs text-red-200 bg-red-900/50 border border-accent rounded-md p-2',
  'text-xs text-red-200 bg-red-900/40 border border-accent rounded-md p-2',
)
export const ERROR_NOTE_LIGHT = pick(
  'text-xs text-red-700 bg-red-50 border border-accent rounded px-2 py-1',
  'text-xs text-red-200 bg-red-900/30 border border-red-400/40 rounded px-2 py-1',
)

// ── Navigation chrome ──────────────────────────────────────────────
// light: solid navy bars with a red hairline.
// dark:  frosted "waybar" glass header with a white hairline; the bottom tab
//        bar is opaque in both themes (see `.waybar-solid`).
export const NAV_BAR    = pick(
  'bg-brand-950 border-b border-accent px-4 py-3 flex items-center justify-between',
  'waybar border-b border-white/10 px-4 py-3 flex items-center justify-between',
)
export const NAV_BOTTOM = pick(
  'fixed bottom-0 left-0 right-0 bg-brand-950 border-t border-accent flex justify-around py-2 z-40',
  'fixed bottom-0 left-0 right-0 waybar-solid border-t border-white/10 flex justify-around py-2 z-40',
)

// A page-level bar for a selection in progress (the calendar's multi-event
// cart). It has to clear NAV_BOTTOM: anchored at bottom-0 like the nav it
// renders underneath an opaque bar that paints later, and is unreachable.
export const ACTION_BAR = pick(
  'fixed inset-x-0 bottom-16 z-50 bg-brand-950 border-t border-accent px-4 py-3',
  'fixed inset-x-0 bottom-16 z-50 waybar-solid border-t border-white/10 px-4 py-3',
)

// Bottom padding a page adds while ACTION_BAR is up, so the last rows of a
// list stay scrollable into view instead of sitting under the bar.
export const ACTION_BAR_CLEARANCE = 'pb-32'

// ── Charts ─────────────────────────────────────────────────────────
// Data marks are one hue, not a categorical set: every plot in the app shows a
// single series, where the reader's job is magnitude, not identity. Role is
// carried by opacity within that hue (a box is a wash, a dot is solid), so
// nothing has to be told apart by color.
//
// CHART_INK sets `currentColor` for the marks; CHART_RING is the card surface,
// used as the 2px ring that keeps overlapping dots countable without drawing a
// border around them — pale card in 'light', dark glass in 'dark'.
export const CHART_INK  = pick('text-brand-800', 'text-reef-300')
export const CHART_RING = pick('stroke-white', 'stroke-brand-950')
