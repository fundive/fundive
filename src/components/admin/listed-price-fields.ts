/*
 * Fundive — the currency and listed price fields of the add-on and room catalogs
 * Copyright (C) 2026 Fundive contributors
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU Affero General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option) any
 * later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more
 * details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */
import type { CatalogField } from './CatalogManager'
import { siteConfig } from '../../config/site'
import { t } from '../../i18n'

const c = t.admin.catalog

/** Every ISO 4217 code the runtime knows, after the shop's own, which is the
 *  first choice and saves as no currency at all. Also used by the package and
 *  scheduled-trip forms. */
export function currencyOptions(shopCurrency = siteConfig.locale.currency): Array<{ value: string; label: string }> {
  return [
    { value: '', label: c.shopCurrencyOption(shopCurrency) },
    ...Intl.supportedValuesOf('currency')
      .filter(code => code !== shopCurrency)
      .map(code => ({ value: code, label: code })),
  ]
}

/** Whether the form names a listed currency. The listed price shows only then,
 *  and the charged price is then required: an item listed at "USD 50" with no
 *  price would show divers that and charge them nothing. */
export const hasListedCurrency = (form: Record<string, string>): boolean => form.currency !== ''

/** An add-on or room is charged its price in the shop's currency. A shop that
 *  advertises it in another currency picks that currency and enters the price
 *  in it as well: the app shows both and converts nothing (migration
 *  20261217100000). */
export function listedPriceFields<Row extends { currency: string | null; listed_price: number | null }>(
  shopCurrency = siteConfig.locale.currency,
): CatalogField<Row>[] {
  return [
    { key: 'currency', label: c.listedCurrency, type: 'select', hint: c.listedCurrencyHint(shopCurrency),
      options: currencyOptions(shopCurrency) },
    { key: 'listed_price', label: c.listedPrice, type: 'number', required: true,
      shownWhen: hasListedCurrency },
  ]
}
