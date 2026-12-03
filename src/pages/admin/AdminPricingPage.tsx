// Fundive — Manage → Nitrox & gear prices: the prices the shop sets in the app
// Copyright (C) 2026 Fundive contributors
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU Affero General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option) any
// later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT ANY
// WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
// PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License along
// with this program. If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'react'
import { useToast } from '../../hooks/useToast'
import { useShopPricing } from '../../hooks/useShopPricing'
import { errorMessage } from '../../lib/errors'
import { siteConfig } from '../../config/site'
import { RENTAL_GEAR_ITEMS } from '../../lib/gear'
import { CONFIG_PRICING } from '../../lib/pricing-defaults'
import { fetchShopPricingRow, saveShopPricing } from '../../lib/shop-pricing'
import { t } from '../../i18n'

const pp = t.admin.pricing

// The nitrox course's fee and deposit, and the daily price of each rental item,
// which used to take a config edit and a redeploy. Every field is an override:
// blank means the deployment's own price, shown as the placeholder, so an
// admin can see what applies without having set anything. Which items are
// rented isn't here: that list is part of how the app is built.

const FIELD = 'w-full bg-white border border-surface-300 rounded-md px-3 py-2 text-sm text-brand-900 focus:outline-none focus:border-brand-900'
const LABEL = 'block text-xs font-semibold text-brand-900 mb-1'
const HINT = 'block text-xs text-brand-900/70 mt-1'
const CARD = 'bg-white/70 backdrop-blur-md border border-surface-200 rounded-xl p-4 space-y-3'
const BTN = 'text-xs font-semibold bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg'

interface Form {
  nitroxFee: string
  nitroxDeposit: string
  gear: Record<string, string>
}

const blank = (v: number | null | undefined) => (v == null ? '' : String(v))
/** A typed price, or null for blank. NaN for anything that isn't one. */
const parsePrice = (raw: string): number | null => {
  const s = raw.trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

export function AdminPricingPage() {
  const toast = useToast()
  const { refresh } = useShopPricing()
  const [form, setForm] = useState<Form | null>(null)
  // A failed read shows no form: a blank one saved would erase the prices.
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const currency = siteConfig.locale.currency

  useEffect(() => {
    let canceled = false
    fetchShopPricingRow().then(row => {
      if (canceled) return
      const gear: Record<string, string> = {}
      for (const item of RENTAL_GEAR_ITEMS) {
        const v = row?.gear_prices?.[item]
        gear[item] = typeof v === 'number' ? String(v) : ''
      }
      setForm({ nitroxFee: blank(row?.nitrox_course_fee), nitroxDeposit: blank(row?.nitrox_course_deposit), gear })
    }, () => { if (!canceled) setLoadFailed(true) })
    return () => { canceled = true }
  }, [attempt])

  if (loadFailed) return (
    <div className="max-w-2xl mx-auto space-y-3">
      <h1 className="text-2xl font-bold text-white">{pp.title}</h1>
      <p role="alert" className="text-sm text-white/90">{pp.loadFailed}</p>
      <button type="button" className={BTN} onClick={() => { setLoadFailed(false); setAttempt(n => n + 1) }}>{pp.retry}</button>
    </div>
  )
  if (!form) return <p className="text-sm text-white/80">{pp.loading}</p>

  const setGear = (item: string, v: string) => setForm({ ...form, gear: { ...form.gear, [item]: v } })

  async function handleSave() {
    if (!form) return
    const fee = parsePrice(form.nitroxFee)
    const deposit = parsePrice(form.nitroxDeposit)
    const gear: Record<string, number> = {}
    let bad = Number.isNaN(fee) || Number.isNaN(deposit)
    for (const [item, raw] of Object.entries(form.gear)) {
      const p = parsePrice(raw)
      if (Number.isNaN(p)) bad = true
      else if (p != null) gear[item] = p
    }
    if (bad) return toast.error(pp.notAPrice)

    setSaving(true)
    try {
      await saveShopPricing({ nitrox_course_fee: fee, nitrox_course_deposit: deposit, gear_prices: gear })
      await refresh()
      toast.success(pp.saved)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  // What a blank deposit falls back to: the config's, or the fee in force.
  const feeInForce = parsePrice(form.nitroxFee) ?? CONFIG_PRICING.nitroxCourseFee
  const depositDefault = siteConfig.business.nitroxCourseDeposit ?? feeInForce

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <h1 className="text-2xl font-bold text-white">{pp.title}</h1>
      <p className="text-sm text-white/80">{pp.intro}</p>

      <section className={CARD}>
        <h2 className="text-lg font-bold text-brand-900">{pp.nitroxHeading}</h2>
        <div>
          <label className={LABEL} htmlFor="nitrox-fee">{pp.nitroxFee(currency)}</label>
          <input id="nitrox-fee" type="number" min={0} step="any" className={FIELD}
            placeholder={String(CONFIG_PRICING.nitroxCourseFee)}
            value={form.nitroxFee} onChange={e => setForm({ ...form, nitroxFee: e.target.value })} />
          <span className={HINT}>{pp.blankUses(CONFIG_PRICING.nitroxCourseFee.toLocaleString())}</span>
        </div>
        <div>
          <label className={LABEL} htmlFor="nitrox-deposit">{pp.nitroxDeposit(currency)}</label>
          <input id="nitrox-deposit" type="number" min={0} step="any" className={FIELD}
            placeholder={String(depositDefault)}
            value={form.nitroxDeposit} onChange={e => setForm({ ...form, nitroxDeposit: e.target.value })} />
          <span className={HINT}>{pp.nitroxDepositHint(depositDefault.toLocaleString())}</span>
        </div>
      </section>

      <section className={CARD}>
        <h2 className="text-lg font-bold text-brand-900">{pp.gearHeading(currency)}</h2>
        <p className="text-sm text-brand-900/70">{pp.gearIntro}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {RENTAL_GEAR_ITEMS.map(item => (
            <div key={item}>
              <label className={LABEL} htmlFor={`gear-${item}`}>{item}</label>
              <input id={`gear-${item}`} type="number" min={0} step="any" className={FIELD}
                placeholder={String(CONFIG_PRICING.gearPrices[item])}
                value={form.gear[item] ?? ''} onChange={e => setGear(item, e.target.value)} />
            </div>
          ))}
        </div>
      </section>

      <div className="flex justify-end">
        <button type="button" className={BTN} disabled={saving} onClick={() => void handleSave()}>
          {saving ? pp.saving : pp.save}
        </button>
      </div>
    </div>
  )
}
