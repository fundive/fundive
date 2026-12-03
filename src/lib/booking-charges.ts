import { CONFIG_PRICING } from './pricing-defaults'
import type { ShopPricing } from './pricing'
import { surchargeRateFor, type PaymentMethodDetails } from './payment-method-format'
import type { AppEvent, BookingDetails, PaymentMethod } from '../types/database'
import { t } from '../i18n'
import { buildChargeLines, chargesTotal, type BuildChargesInput, type ChargeLine } from './charge-lines'

export type { ChargeKind, ChargeLine, BuildChargesInput } from './charge-lines'
export { chargesTotal } from './charge-lines'

/** The charge lines, labelled in the app's language. See ./charge-lines.ts. */
export function buildCharges(input: BuildChargesInput): ChargeLine[] {
  return buildChargeLines(input, t.chargeLines)
}

/** The line item for a method's surcharge, or null when it carries none. Every
 *  method has its own rate (payment_methods.surcharge_percent), so a shop can
 *  charge 3% on cards, nothing on transfers, and whatever it likes on a method
 *  it invented. */
export function surchargeLine(
  method: PaymentMethodDetails | null | undefined,
  base: number,
  depositOnly: boolean,
): { label: string; amount: number } | null {
  const rate = surchargeRateFor(method)
  if (!method || rate <= 0) return null
  return {
    label: t.chargeLines.surcharge(method.label, Number(method.surcharge_percent), depositOnly),
    amount: Math.round(base * rate),
  }
}

export interface ResolveChargesInput {
  details: BookingDetails | null | undefined
  event: Pick<AppEvent, 'price' | 'transport_price' | 'dive_days' | 'deposit_amount'> | null | undefined
  /** option_id -> resolved room label + added_price. Only needed for old
   *  bookings (no snapshot); pass an empty map otherwise. */
  roomPrices?: Map<string, { label: string; amount: number }>
  /** addon _id -> resolved label + price. Same — only for old bookings. */
  addonPrices?: Map<string, { label: string; amount: number }>
  /** payment_methods.key -> the row, for the surcharge line's rate and label.
   *  Absent (or a key the shop has since deleted) means no surcharge line. */
  paymentMethods?: Map<string, PaymentMethod>
  /** The shop's current gear and nitrox course prices (fetchShopPricing). Only
   *  for old bookings, like the maps above; the config's when omitted. */
  pricing?: ShopPricing
}

/**
 * Return a booking's itemized charge lines. Prefers the snapshot stored at
 * registration (details.charges); for older bookings that predate the snapshot
 * it reconstructs the lines from the stored selections using *current* catalog
 * prices. Recomputed lines can drift from the frozen details.total if prices
 * have since changed — that's the accepted trade-off for showing old bookings
 * an itemized view. This never mutates stored data.
 */
export function resolveCharges(input: ResolveChargesInput): ChargeLine[] {
  const { details, event } = input
  if (details?.charges?.length) return details.charges
  if (!details || !event) return []

  const base = event.price ?? 0
  const days = Math.max(1, event.dive_days ?? 1)
  const pricing = input.pricing ?? CONFIG_PRICING
  const gear = (details.gear?.rent ? details.gear.items ?? [] : [])
    .map(item => ({ item, amount: (pricing.gearPrices[item] ?? 0) * days }))
  const roomId = details.room?.option_id ?? null
  const room = roomId ? input.roomPrices?.get(roomId) ?? { label: roomId, amount: 0 } : null
  const addons = (details.add_ons ?? []).map(id => input.addonPrices?.get(id) ?? { label: id, amount: 0 })
  const transport = (event.transport_price ?? 0) > 0 && details.transportation ? event.transport_price ?? 0 : 0
  const nitroxCourse = details.nitrox_course_addon ? pricing.nitroxCourseFee : 0

  const subTotal = base
    + gear.reduce((s, g) => s + g.amount, 0)
    + (room?.amount ?? 0)
    + addons.reduce((s, a) => s + a.amount, 0)
    + transport + nitroxCourse

  const method = details.payment_method
    ? input.paymentMethods?.get(details.payment_method) ?? null
    : null
  const depositOnly = !!details.pay_deposit_only
  const surchargeBase = depositOnly ? Math.min(event.deposit_amount ?? 0, subTotal) : subTotal
  const surcharge = surchargeLine(method, surchargeBase, depositOnly)

  const lines = buildCharges({ base, gear, gearDays: days, room, addons, transport, nitroxCourse, surcharge })

  // Legacy reconciliation: this booking predates the snapshot, so the lines
  // above are rebuilt from *current* prices and may not sum to what was
  // actually charged (e.g. gear booked as the since-removed full-set package).
  // Rather than silently show two conflicting totals, tie the breakdown back to
  // the recorded total with an explicit, labelled adjustment so the reason for
  // the difference is transparent.
  if (details.total != null) {
    const diff = details.total - chargesTotal(lines)
    if (diff !== 0) {
      lines.push({
        kind: 'adjustment',
        label: t.chargeLines.legacyAdjustment,
        amount: diff,
      })
    }
  }

  return lines
}
