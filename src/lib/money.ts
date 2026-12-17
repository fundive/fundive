// Fundive — an amount of money as every surface writes it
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

// No imports: the edge functions load this file as it is, beside the app.

/** An amount with its currency first: "NTD 12,500", "USD 12.5", "−NTD 300".
 *  Grouped the same way in every language and runtime, to two decimals at
 *  most. Every price, payment, balance and credit is written through this,
 *  so the order and grouping are decided once. */
export function formatMoney(amount: number, currency: string): string {
  const sign = amount < 0 ? '−' : ''
  const digits = Math.abs(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })
  return `${sign}${currency} ${digits}`
}

/** A catalog item's price as the shop lists it in another currency, "USD 30",
 *  or null when it is listed in the shop's own: no currency, the shop's, or no
 *  listed amount. Add-ons and rooms are charged their `price` / `added_price`,
 *  in the shop's currency; the listed price beside it is what the shop
 *  advertises them at. The shop sets both, and nothing converts one into the
 *  other. */
export function listedPrice(
  item: { currency?: string | null; listed_price?: number | null },
  shopCurrency: string,
): string | null {
  if (!item.currency || item.currency === shopCurrency || item.listed_price == null) return null
  return formatMoney(item.listed_price, item.currency)
}

/** An add-on's or room's price as the app shows it: "USD 30 (TWD 950)" when
 *  it is listed in another currency, else "TWD 950". The amount in the shop's
 *  currency is always there, since it is what a booking is charged. */
export function priceWithListed(
  amount: number,
  item: { currency?: string | null; listed_price?: number | null },
  shopCurrency: string,
): string {
  const charged = formatMoney(amount, shopCurrency)
  const listed = listedPrice(item, shopCurrency)
  return listed ? `${listed} (${charged})` : charged
}
