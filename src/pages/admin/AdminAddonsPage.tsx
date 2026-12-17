import { CatalogManager, type CatalogField } from '../../components/admin/CatalogManager'
import { siteConfig } from '../../config/site'
import { t } from '../../i18n'
import type { EOAddon } from '../../types/database'
import { priceWithListed } from '../../lib/money'
import { hasListedCurrency, listedPriceFields } from '../../components/admin/listed-price-fields'

const c = t.admin.catalog
const fields: CatalogField<EOAddon>[] = [
  { key: 'display_title', label: c.displayTitle, type: 'text', required: true, placeholder: c.addons.displayTitlePh },
  { key: 'admin_title',   label: c.adminTitle,   type: 'text', placeholder: c.addons.adminTitlePh },
  { key: 'price',        label: c.addons.price(siteConfig.locale.currency), type: 'number', placeholder: c.addons.zeroPh, required: hasListedCurrency },
  ...listedPriceFields<EOAddon>(),
  // 'other' first: a new add-on is nothing special until the admin says so.
  { key: 'kind', label: c.addons.kind, type: 'select', hint: c.addons.kindHint,
    options: (['other', 'gear', 'course'] as const).map(k => ({ value: k, label: c.addons.kinds[k] })) },
  { key: 'deposit_amount', label: c.addons.deposit(siteConfig.locale.currency), type: 'number',
    hint: c.addons.depositHint },
]

export function AdminAddonsPage() {
  return (
    <CatalogManager<EOAddon>
      title={c.addons.title}
      table="addons"
      noun={c.addons.noun}
      orderBy="display_title"
      fields={fields}
      rowLabel={r => r.display_title || r.admin_title || r.id}
      rowDetail={r => [
        c.addons.kinds[r.kind] ?? null,
        r.price != null ? priceWithListed(r.price, r, siteConfig.locale.currency) : null,
      ].filter(Boolean).join(' · ') || null}
    />
  )
}
