import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import { shopZoned } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { personName } from '../../lib/names'
import { formatEventSpan } from '../../lib/events'
import { siteConfig } from '../../config/site'
import {
  fetchDiverAuditTrail,
  signedDisplayAmount,
  type AuditEntry,
  type AuditKind,
  type DiverAuditTrail,
  type RegistrationAudit,
} from '../../lib/audit-trail'
import { Spinner } from '../../components/ui/Spinner'
import {
  CARD, CARD_ELEVATED, INPUT, pick,
  TEXT_HEADING, TEXT_BODY, TEXT_MUTED, TEXT_SUBTLE, TEXT_ERROR, BTN_GHOST,
} from '../../styles/tokens'
import { ProfileButton } from '../../components/admin/ProfileButton'
import { t } from '../../i18n'
import type { Booking, Profile } from '../../types/database'
import { formatMoney } from '../../lib/money'

const au = t.admin.audits

// Read-only forensic view of everything that ever touched a diver's balance —
// payments, refunds, voids, store credit, admin balance amendments and the
// booking/profile field-change log — merged into one time-ordered feed and
// drilled down per registration. Built for tracing payment bugs: every row is
// timestamped, attributed to whoever did it, and expandable to the raw record.
// No mutations live here; correcting data still happens on the Users / event
// pages, so this page can never itself become a source of drift.

// Theme-sensitive accents. Semantic tokens (TEXT_*) carry neutral text; these
// pairs carry the money/status signal in both the light and dark designs.
const MONEY_IN = pick('text-emerald-700', 'text-reef-300') // paid / credit to diver
const OWES     = pick('text-amber-700',   'text-amber-300') // refund / balance adjustment
const DANGER   = pick('text-red-700',     'text-red-300')   // deletions
const ROW_BORDER = pick('border-surface-200', 'border-white/10')
const PRE_BOX  = pick('bg-surface-100 text-brand-900', 'bg-black/30 text-brand-100/70')
const LINK_MUTED = pick('text-brand-800 hover:underline', 'text-reef-300/80 hover:text-reef-200')
// Neutral row ink; the elements already set their own weight.
const BODY_TONE = pick(TEXT_BODY, 'text-brand-50/90')

const money = (n: number, cur: string) => formatMoney(Math.round(n), cur)

// Per-kind label + color tone. Labels are localized; tones read on both themes.
const KIND_META: Record<AuditKind, { label: string; tone: string }> = {
  payment_paid:     { label: au.kinds.paymentPaid,     tone: MONEY_IN },
  payment_refunded: { label: au.kinds.paymentRefunded, tone: OWES },
  payment_voided:   { label: au.kinds.paymentVoided,   tone: `${pick(TEXT_SUBTLE, 'text-brand-100/60')} line-through` },
  payment_pending:  { label: au.kinds.paymentPending,  tone: TEXT_MUTED },
  credit_issued:    { label: au.kinds.creditIssued,    tone: MONEY_IN },
  account_charge:   { label: au.kinds.accountCharge,  tone: OWES },
  credit_settled:   { label: au.kinds.creditSettled,   tone: TEXT_MUTED },
  amendment:        { label: au.kinds.amendment,       tone: OWES },
  booking_insert:   { label: au.kinds.bookingCreated,  tone: BODY_TONE },
  booking_update:   { label: au.kinds.bookingChanged,  tone: BODY_TONE },
  booking_delete:   { label: au.kinds.bookingDeleted,  tone: DANGER },
  profile_insert:   { label: au.kinds.profileCreated,  tone: BODY_TONE },
  profile_update:   { label: au.kinds.profileChanged,  tone: BODY_TONE },
  profile_delete:   { label: au.kinds.profileDeleted,  tone: DANGER },
}

const STATUS_TONE: Record<Booking['status'], string> = {
  pending:    pick('text-amber-700 border-amber-300',    'text-amber-300 border-amber-400/40'),
  confirmed:  pick('text-emerald-700 border-emerald-300', 'text-reef-300 border-reef-400/40'),
  cancelled:  pick('text-red-700 border-red-300',        'text-red-300 border-red-400/40'),
  waitlisted: pick('text-brand-900/70 border-surface-300', 'text-brand-100/70 border-white/20'),
}

const BALANCE_TONE = {
  due:     OWES,
  settled: BODY_TONE,
  credit:  MONEY_IN,
} as const

interface EntryRowProps {
  entry: AuditEntry
  currency: string
  actorName: (id: string | null) => string
}

function EntryRow({ entry, currency, actorName }: EntryRowProps) {
  const meta = KIND_META[entry.kind]
  const signed = signedDisplayAmount(entry)
  return (
    <li className={`border-t ${ROW_BORDER} first:border-t-0 py-2`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`text-sm font-semibold ${meta.tone}`}>{meta.label}</span>
        {signed != null && (
          <span className={`text-sm tabular-nums font-medium ${signed < 0 ? MONEY_IN : OWES}`}>
            {money(signed, entry.currency ?? currency)}
          </span>
        )}
      </div>
      <div className={`text-xs ${TEXT_SUBTLE} mt-0.5`}>
        {format(shopZoned(new Date(entry.at)), 'yyyy-MM-dd HH:mm')}
        {entry.method ? ` · ${entry.method}` : ''}
        {entry.actorId ? ` · ${t.admin.actor.by(actorName(entry.actorId))}` : ''}
        {entry.reference ? ` · ${t.admin.bookingPayments.refShort(entry.reference)}` : ''}
      </div>
      {entry.note && <div className={`text-xs ${TEXT_MUTED} mt-1`}>{entry.note}</div>}
      {entry.changed && entry.changed.length > 0 && (
        <div className={`text-xs ${TEXT_MUTED} mt-1`}>
          {au.changedFields}: <span className="font-mono">{entry.changed.join(', ')}</span>
        </div>
      )}
      <details className="mt-1">
        <summary className={`text-[11px] ${LINK_MUTED} cursor-pointer select-none`}>{au.rawRecord}</summary>
        <pre className={`mt-1 text-[11px] leading-snug ${PRE_BOX} rounded-md p-2 overflow-x-auto`}>
          {JSON.stringify(entry.raw, null, 2)}
        </pre>
      </details>
    </li>
  )
}

interface RegistrationCardProps {
  reg: RegistrationAudit
  currency: string
  actorName: (id: string | null) => string
}

function RegistrationCard({ reg, currency, actorName }: RegistrationCardProps) {
  const { booking, event, balance } = reg
  const cur = event?.currency ?? currency
  return (
    <div className={`${CARD} p-4 space-y-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {event ? (
            <Link
              to={`/admin/events/${event.id}`}
              className={`block font-semibold ${TEXT_BODY} hover:underline truncate`}
            >
              {event.title}
            </Link>
          ) : (
            <div className={`font-semibold ${TEXT_BODY} truncate`}>{au.eventFallback}</div>
          )}
          {event && (
            <div className={`text-xs ${TEXT_MUTED}`}>{formatEventSpan(event, { withYear: true })}</div>
          )}
        </div>
        <span className={`shrink-0 text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${STATUS_TONE[booking.status]}`}>
          {booking.status}
        </span>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
        <div>
          <dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.owed}</dt>
          <dd className={`tabular-nums ${TEXT_BODY}`}>{money(reg.owed, cur)}</dd>
          {reg.amendmentsDelta !== 0 && (
            <dd className={`text-[11px] ${TEXT_SUBTLE}`}>
              {au.base}: {money(reg.owedBase, cur)} · {au.adjusted}: {money(reg.amendmentsDelta, cur)}
            </dd>
          )}
        </div>
        <div>
          <dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.paid}</dt>
          <dd className={`tabular-nums ${TEXT_BODY}`}>{money(reg.paid, cur)}</dd>
        </div>
        <div>
          <dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.openCredit}</dt>
          <dd className={`tabular-nums ${TEXT_BODY}`}>{money(reg.openCredit, cur)}</dd>
        </div>
        <div>
          <dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.balance}</dt>
          <dd className={`tabular-nums font-semibold ${BALANCE_TONE[balance.state]}`}>
            {balance.state === 'settled' ? au.settled : money(balance.amount, cur)}
          </dd>
        </div>
      </dl>

      {reg.entries.length === 0 ? (
        <p className={`text-xs ${TEXT_SUBTLE}`}>{au.noActivity}</p>
      ) : (
        <ul>
          {reg.entries.map(e => (
            <EntryRow key={e.id} entry={e} currency={cur} actorName={actorName} />
          ))}
        </ul>
      )}
    </div>
  )
}

interface DiverTrailProps {
  trail: DiverAuditTrail
  actorName: (id: string | null) => string
}

function DiverTrail({ trail, actorName }: DiverTrailProps) {
  const [showFeed, setShowFeed] = useState(false)
  const cur = siteConfig.locale.currency
  const { totals } = trail

  return (
    <div className="space-y-4">
      <div className={`${CARD_ELEVATED} p-4 space-y-3`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <h2 className={`min-w-0 text-lg ${TEXT_HEADING} break-words`}>{personName(trail.profile.name)}</h2>
            <ProfileButton profileId={trail.profile.id} name={personName(trail.profile.name)} />
          </div>
          <span className={`text-sm ${TEXT_MUTED}`}>
            {au.accountCredit}: <span className={`tabular-nums font-semibold ${MONEY_IN}`}>{money(trail.accountCreditBalance, cur)}</span>
          </span>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
          <div><dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.totalPaid}</dt><dd className={`tabular-nums ${TEXT_BODY}`}>{money(totals.paid, cur)}</dd></div>
          <div><dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.totalRefunded}</dt><dd className={`tabular-nums ${TEXT_BODY}`}>{money(totals.refunded, cur)}</dd></div>
          <div><dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.totalCredited}</dt><dd className={`tabular-nums ${TEXT_BODY}`}>{money(totals.credited, cur)}</dd></div>
          <div><dt className={`text-[11px] ${TEXT_SUBTLE}`}>{au.totalAdjusted}</dt><dd className={`tabular-nums ${TEXT_BODY}`}>{money(totals.adjusted, cur)}</dd></div>
        </dl>
      </div>

      <div className="space-y-1">
        <h3 className={`text-xs font-semibold uppercase tracking-wider ${TEXT_MUTED}`}>{au.registrations}</h3>
      </div>
      {trail.registrations.length === 0 ? (
        <p className={`text-sm ${TEXT_SUBTLE}`}>{au.noRegistrations}</p>
      ) : (
        <div className="space-y-3">
          {trail.registrations.map(reg => (
            <RegistrationCard key={reg.booking.id} reg={reg} currency={cur} actorName={actorName} />
          ))}
        </div>
      )}

      {trail.generalCredits.length > 0 && (
        <div className={`${CARD} p-4 space-y-2`}>
          <h3 className={`text-xs font-semibold uppercase tracking-wider ${TEXT_MUTED}`}>{au.otherCredits}</h3>
          <ul className="space-y-1">
            {trail.generalCredits.map(c => (
              <li key={c.id} className="flex items-baseline justify-between gap-3 text-sm">
                <span className={TEXT_BODY}>{c.reason}</span>
                <span className={`tabular-nums ${c.status === 'open' ? MONEY_IN : TEXT_SUBTLE}`}>
                  {money(Number(c.amount), c.currency)} · {c.status === 'open' ? au.creditOpen : au.creditSettledShort}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <button type="button" onClick={() => setShowFeed(v => !v)} className={`${BTN_GHOST} text-sm px-3`}>
          {showFeed ? au.hideFeed : au.showFeed}
        </button>
      </div>
      {showFeed && (
        <div className={`${CARD} p-4`}>
          <h3 className={`text-xs font-semibold uppercase tracking-wider ${TEXT_MUTED} mb-2`}>{au.combinedFeed}</h3>
          <ul>
            {[...trail.allEntries].reverse().map(e => (
              <EntryRow key={e.id} entry={e} currency={cur} actorName={actorName} />
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export function AdminAuditsPage() {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [filter, setFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [trail, setTrail] = useState<DiverAuditTrail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()

  useEffect(() => {
    supabase.from('profiles').select('*').order('name', { ascending: true })
      .then(({ data, error }) => {
        if (error) setError(errorMessage(error))
        else setProfiles((data ?? []) as Profile[])
      })
  }, [])

  // Deep link: /admin/audits?diver=<id> opens straight to that diver — used
  // when jumping here from the Users page to trace a specific account.
  const deepLinkId = searchParams.get('diver')
  useEffect(() => {
    if (deepLinkId && deepLinkId !== selectedId) select(deepLinkId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkId])

  const nameById = useMemo(
    () => new Map(profiles.map(p => [p.id, personName(p.name)])),
    [profiles],
  )
  const actorName = (id: string | null): string =>
    (id && nameById.get(id))
    || (id ? t.admin.actor.unknown(id.slice(0, 8)) : t.admin.actor.system)

  // Bumped on every select() so a slower earlier fetch can't overwrite a later
  // selection's trail (click diver A then B quickly, A resolves last).
  const reqSeq = useRef(0)
  async function select(id: string) {
    const seq = ++reqSeq.current
    setSelectedId(id)
    setTrail(null)
    setError(null)
    setLoading(true)
    try {
      const result = await fetchDiverAuditTrail(id)
      if (seq !== reqSeq.current) return
      setTrail(result)
    } catch (e) {
      if (seq !== reqSeq.current) return
      setError(errorMessage(e))
    } finally {
      if (seq === reqSeq.current) setLoading(false)
    }
  }

  function clear() {
    setSelectedId(null)
    setTrail(null)
    setError(null)
    if (deepLinkId) setSearchParams({})
  }

  const q = filter.trim().toLowerCase()
  const matches = q
    ? profiles.filter(p =>
        [p.name, p.contact_id].some(v => (v ?? '').toLowerCase().includes(q)))
    : profiles

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <header>
        <h1 className={`text-xl ${TEXT_HEADING}`}>{au.title}</h1>
        <p className={`text-sm ${TEXT_MUTED}`}>{au.subtitle}</p>
      </header>

      {selectedId ? (
        <div className="space-y-4">
          <button type="button" onClick={clear} className={`${BTN_GHOST} text-sm px-3`}>{au.changeDiver}</button>
          {error && <p className={`text-sm ${TEXT_ERROR}`}>{error}</p>}
          {loading && (
            <div className="flex justify-center py-16"><Spinner className="w-6 h-6 border-2 border-surface-300" /></div>
          )}
          {trail && <DiverTrail trail={trail} actorName={actorName} />}
        </div>
      ) : (
        <>
          <input
            type="text"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            placeholder={au.searchPlaceholder}
            className={INPUT}
          />
          <ul className="space-y-2">
            {matches.map(p => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => select(p.id)}
                  className={`${CARD} w-full text-left p-3 flex items-baseline justify-between gap-3`}
                >
                  <span className={`font-medium ${TEXT_BODY} truncate`}>{personName(p.name)}</span>
                  <span className={`text-xs ${TEXT_SUBTLE} shrink-0`}>{p.contact_id ?? ''}</span>
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className={`text-sm ${TEXT_SUBTLE}`}>{au.noDivers}</li>}
          </ul>
        </>
      )}
    </div>
  )
}
