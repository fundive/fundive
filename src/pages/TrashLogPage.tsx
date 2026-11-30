/**
 * Trash tracker — marine trash divers saw, filed against a place and a day.
 * (Named "trash log" in the code: one filed record is a log.)
 *
 * A module of its own (`features.trashTracker`), with its own table and review
 * queue, so a shop can run it with or without the almanac. The page has the
 * almanac's shape because it has the almanac's three roles: staff rule on
 * pending logs (the queue, staff only), a diver files or corrects one (Log),
 * and everyone reads the approved record (Recent), grouped by site because
 * the question a trash record answers is "where does it collect".
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { format } from 'date-fns'
import { useAuth } from '../hooks/useAuth'
import { t } from '../i18n'
import {
  TRASH_AMOUNTS,
  type TrashAmount,
  type TrashLogReading,
  type TrashLogRow,
  type TrashLogStatus,
  type DiveSite,
  type SiteKind,
} from '../types/database'
import { SITE_CONDITION_KINDS, type EventKind } from '../lib/event-kinds'
import { EVENT_KIND_LABELS } from '../lib/event-kind-labels'
import { fetchDiveSites, siteName } from '../lib/dive-sites'
import { todayIso, addIsoDays, parseIsoDate } from '../lib/dates'
import { supabase } from '../lib/supabase'
import {
  blankTrashForm, hasTrashReading, trashFormStateFrom, trashReadingsOf, trashSubmitArgs,
  type TrashLogFormState,
} from '../lib/trash-log'
import { tallyByCount, tallyOrdered } from '../lib/almanac-stats'
import { ReadingGrid } from '../components/almanac/ReadingGrid'
import { TallyBars } from '../components/almanac/TallyBars'
import { TrashKindPicker } from '../components/trash/TrashKindPicker'
import { AddPlaceForm } from '../components/sites/AddPlaceForm'
import {
  CARD, TEXT_BODY, TEXT_SUBTLE, TEXT_HEADING, INPUT, INPUT_LABEL,
  BTN_PRIMARY, BTN_SECONDARY, BTN_XS_PRIMARY, BTN_XS_GHOST, BTN_XS_DANGER, ERROR_NOTE_LIGHT,
} from '../styles/tokens'

// How much of the record the Recent tab reads back.
const LOOKBACK_DAYS = 90
const NOTES_MAX = 500

const PILL = 'px-3 py-1.5 rounded-lg text-sm font-semibold'
const AMOUNT_HINT_ID = 'trash-amount-hint'
const COUNT_HINT_ID = 'trash-count-hint'

/** A `date` column rendered as the day it stores, not a UTC-shifted one. */
function formatObsDate(iso: string): string {
  return format(parseIsoDate(iso), 'MMM d, yyyy')
}

// ─── Staff review queue ──────────────────────────────────────────────────────

function ReviewQueue({
  logs,
  onModerate,
}: {
  logs: TrashLogReading[]
  onModerate: (id: string, status: 'approved' | 'rejected', notes: string) => Promise<void>
}) {
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const rule = async (id: string, status: 'approved' | 'rejected') => {
    setBusyId(id)
    setError(null)
    try {
      await onModerate(id, status, notes[id] ?? '')
    } catch {
      setError(t.trash.moderationFailed)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className={`${CARD} p-4`}>
      <h2 className={`text-sm ${TEXT_HEADING}`}>{t.trash.moderation} ({logs.length})</h2>
      {error && <p className={`mt-2 ${ERROR_NOTE_LIGHT}`}>{error}</p>}
      {logs.length === 0 ? (
        <p className={`mt-2 text-sm ${TEXT_SUBTLE}`}>{t.trash.queueEmpty}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {logs.map(log => (
            <li key={log.id} className="rounded-lg border border-white/10 p-3">
              <div className={`text-sm ${TEXT_BODY}`}>{log.site_name}</div>
              <div className={`text-xs ${TEXT_SUBTLE}`}>
                {formatObsDate(log.obs_date)} · {t.trash.recordsFrom(log.diver_display ?? '—')}
              </div>
              <ReadingGrid readings={trashReadingsOf(log)} />
              <label className="mt-3 block">
                <span className={INPUT_LABEL}>{t.trash.staffNotes}</span>
                <input
                  type="text"
                  className={INPUT}
                  value={notes[log.id] ?? ''}
                  onChange={e => setNotes(prev => ({ ...prev, [log.id]: e.target.value }))}
                />
              </label>
              <div className="mt-2 flex gap-2">
                <button
                  type="button" className={BTN_XS_PRIMARY} disabled={busyId === log.id}
                  onClick={() => rule(log.id, 'approved')}
                >
                  {t.trash.approve}
                </button>
                <button
                  type="button" className={BTN_XS_DANGER} disabled={busyId === log.id}
                  onClick={() => rule(log.id, 'rejected')}
                >
                  {t.trash.reject}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ─── Submission form ─────────────────────────────────────────────────────────

function TrashLogForm({
  sites,
  onSubmit,
  onSitesChanged,
  initial,
  onCancelEdit,
}: {
  sites: DiveSite[]
  onSubmit: (form: TrashLogFormState) => Promise<void>
  onSitesChanged: () => Promise<void>
  /** A log of the diver's own, opened for correction; its presence is what
   *  puts the form in edit mode. The caller remounts on a change of target. */
  initial?: TrashLogFormState
  onCancelEdit?: () => void
}) {
  const editing = !!initial
  const [form, setForm] = useState<TrashLogFormState>(initial ?? blankTrashForm)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [addingPlace, setAddingPlace] = useState(false)

  const updateField = <K extends keyof TrashLogFormState>(field: K, value: TrashLogFormState[K]) => {
    setForm(prev => ({ ...prev, [field]: value }))
    setError(null)
  }

  const selectNewPlace = async (siteId: string) => {
    await onSitesChanged()
    setForm(prev => ({ ...prev, site_id: siteId }))
    setAddingPlace(false)
    setError(null)
  }

  // Retired sites keep their history but stop being offered.
  const kindSites = sites.filter(site =>
    site.kind === form.kind && (site.active || site.id === form.site_id))
  const none = form.amount === 'none'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.site_id) { setError(t.trash.siteRequired); return }
    if (!form.obs_date) { setError(t.trash.obsDateRequired); return }
    if (!hasTrashReading(form)) { setError(t.trash.readingRequired); return }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(form)
      if (!editing) setForm(blankTrashForm())
    } catch (err) {
      setError(err instanceof Error ? err.message : t.trash.submitFailed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className={`${CARD} p-4`}>
      <h2 className={`text-sm ${TEXT_HEADING}`}>{editing ? t.trash.editHeading : t.trash.submit}</h2>
      {editing && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <p className={`text-xs ${TEXT_SUBTLE}`}>{t.trash.editNote}</p>
          <button type="button" className={BTN_XS_GHOST} onClick={onCancelEdit}>{t.trash.editCancel}</button>
        </div>
      )}

      <div className="mt-3">
        <span className={INPUT_LABEL}>{t.trash.kind}</span>
        <div className="flex gap-2" role="group" aria-label={t.trash.kind}>
          {SITE_CONDITION_KINDS.map(kind => (
            <button
              key={kind}
              type="button"
              disabled={editing}
              aria-pressed={form.kind === kind}
              className={`${form.kind === kind ? BTN_XS_PRIMARY : BTN_XS_GHOST} disabled:opacity-40`}
              onClick={() => setForm(prev => ({ ...prev, kind, site_id: '' }))}
            >
              {EVENT_KIND_LABELS[kind]}
            </button>
          ))}
        </div>
      </div>

      {addingPlace ? (
        <div className="mt-3">
          <AddPlaceForm
            kind={form.kind as SiteKind}
            onCancel={() => setAddingPlace(false)}
            onAdded={async id => { await selectNewPlace(id) }}
            onPick={async id => { await selectNewPlace(id) }}
          />
        </div>
      ) : (
        <>
          <label className="mt-3 block">
            <span className={INPUT_LABEL}>{t.trash.site}</span>
            <select
              className={`${INPUT} disabled:opacity-60`}
              disabled={editing}
              value={form.site_id}
              onChange={e => updateField('site_id', e.target.value)}
            >
              <option value="">{t.trash.sitePlaceholder}</option>
              {kindSites.map(site => (
                <option key={site.id} value={site.id}>
                  {site.region ? `${siteName(site)} — ${site.region}` : siteName(site)}
                </option>
              ))}
            </select>
          </label>
          {kindSites.length === 0 && <p className={`mt-1 text-xs ${TEXT_SUBTLE}`}>{t.trash.noSites}</p>}
          {!editing && (
            <button type="button" className={`mt-1 ${BTN_XS_GHOST}`} onClick={() => setAddingPlace(true)}>
              {t.sites.addHeading}
            </button>
          )}
        </>
      )}

      <label className="mt-3 block">
        <span className={INPUT_LABEL}>{t.trash.obsDate}</span>
        <input
          type="date"
          className={`${INPUT} disabled:opacity-60`}
          disabled={editing}
          max={todayIso()}
          value={form.obs_date}
          onChange={e => updateField('obs_date', e.target.value)}
        />
      </label>

      <div className="mt-3">
        <label className="block">
          <span className={INPUT_LABEL}>{t.trash.amount}</span>
          <select
            className={INPUT}
            aria-describedby={AMOUNT_HINT_ID}
            value={form.amount}
            onChange={e => updateField('amount', e.target.value as TrashAmount | '')}
          >
            <option value="">{t.trash.amountPh}</option>
            {TRASH_AMOUNTS.map(amount => (
              <option key={amount} value={amount}>{t.trash.amounts[amount]}</option>
            ))}
          </select>
        </label>
        {/* Outside the label, described into it, so a screen reader does not
            announce the whole paragraph as the field's name. */}
        <p id={AMOUNT_HINT_ID} className={`mt-1 text-xs ${TEXT_SUBTLE}`}>{t.trash.amountHint}</p>
      </div>

      <div className="mt-3">
        <TrashKindPicker
          selected={form.kinds}
          onChange={next => updateField('kinds', next)}
          disabled={none}
        />
      </div>

      <div className="mt-3">
        <label className="block">
          <span className={INPUT_LABEL}>{t.trash.pieceCount}</span>
          <input
            type="number" min={0} step={1} inputMode="numeric"
            className={`${INPUT} disabled:opacity-60`}
            aria-describedby={COUNT_HINT_ID}
            disabled={none}
            value={none ? '' : form.piece_count}
            onChange={e => updateField('piece_count', e.target.value)}
          />
        </label>
        <p id={COUNT_HINT_ID} className={`mt-1 text-xs ${TEXT_SUBTLE}`}>{t.trash.pieceCountHint}</p>
      </div>

      <label className="mt-3 block">
        <span className={INPUT_LABEL}>{t.trash.notes}</span>
        <textarea
          className={INPUT}
          rows={2}
          maxLength={NOTES_MAX}
          placeholder={t.trash.notesPh}
          value={form.notes}
          onChange={e => updateField('notes', e.target.value)}
        />
      </label>

      {error && <p className={`mt-3 ${ERROR_NOTE_LIGHT}`}>{error}</p>}

      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={submitting} className={`flex-1 ${BTN_PRIMARY}`}>
          {submitting ? t.trash.submitting : editing ? t.trash.saveEdit : t.trash.submitRecord}
        </button>
        <button
          type="button"
          className={`px-4 ${BTN_SECONDARY}`}
          onClick={() => { setForm(initial ?? blankTrashForm()); setError(null) }}
        >
          {editing ? t.trash.revertEdit : t.trash.clearForm}
        </button>
      </div>
    </form>
  )
}

// ─── Approved record, by site ────────────────────────────────────────────────

interface SiteGroup {
  siteId: string
  siteName: string
  logs: TrashLogReading[]
}

function bySite(logs: TrashLogReading[]): SiteGroup[] {
  const groups = new Map<string, SiteGroup>()
  for (const log of logs) {
    const group = groups.get(log.site_id)
    if (group) group.logs.push(log)
    else groups.set(log.site_id, { siteId: log.site_id, siteName: log.site_name, logs: [log] })
  }
  return [...groups.values()].sort((a, b) => b.logs.length - a.logs.length || a.siteName.localeCompare(b.siteName))
}

function SiteCard({ group }: { group: SiteGroup }) {
  const amounts = tallyOrdered(group.logs.map(l => l.amount), TRASH_AMOUNTS)
  const kinds = tallyByCount(group.logs.flatMap(l => l.kinds))
  return (
    <section className={`${CARD} p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className={`text-sm ${TEXT_HEADING}`}>{group.siteName}</h3>
        <span className={`text-xs ${TEXT_SUBTLE}`}>{t.trash.logCount(group.logs.length)}</span>
      </div>
      <div className="mt-2 space-y-3">
        <TallyBars label={t.trash.amount} entries={amounts} ordered labelOf={v => t.trash.amounts[v]} />
        <TallyBars label={t.trash.kindsLabel} entries={kinds} labelOf={v => t.trash.kinds[v]} />
      </div>
      <ul className="mt-3 space-y-2">
        {group.logs.map(log => (
          <li key={log.id} className="border-t border-white/10 pt-2">
            <span className={`text-xs ${TEXT_SUBTLE}`}>
              {formatObsDate(log.obs_date)} · {t.trash.recordsFrom(log.diver_display ?? '—')}
            </span>
            <ReadingGrid readings={trashReadingsOf(log)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

// ─── A diver's own logs ──────────────────────────────────────────────────────

const STATUS_LABEL: Record<TrashLogStatus, string> = {
  pending: t.trash.statusPending,
  approved: t.trash.statusApproved,
  rejected: t.trash.statusRejected,
}

function OwnLogs({
  logs, siteNames, onEdit, onWithdraw,
}: {
  logs: TrashLogRow[]
  siteNames: Map<string, string>
  onEdit: (log: TrashLogRow) => void
  onWithdraw: (log: TrashLogRow) => Promise<void>
}) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  if (logs.length === 0) {
    return <p className={`${CARD} p-4 text-center text-sm ${TEXT_SUBTLE}`}>{t.trash.noOwnEntries}</p>
  }

  const withdraw = async (log: TrashLogRow) => {
    setBusyId(log.id)
    try {
      await onWithdraw(log)
    } finally {
      setBusyId(null)
      setConfirming(null)
    }
  }

  return (
    <ul className="space-y-2">
      {logs.map(log => (
        <li key={log.id} className={`${CARD} p-3`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className={`text-sm ${TEXT_BODY}`}>{siteNames.get(log.site_id) ?? '—'}</p>
              <p className={`text-xs ${TEXT_SUBTLE}`}>{formatObsDate(log.obs_date)}</p>
            </div>
            <span className={`shrink-0 text-[10px] uppercase tracking-wide ${TEXT_SUBTLE}`}>
              {STATUS_LABEL[log.status]}
            </span>
          </div>
          <ReadingGrid readings={trashReadingsOf(log)} />
          {log.staff_notes && (
            <p className={`mt-2 text-xs ${TEXT_SUBTLE}`}>{t.trash.staffNoteLabel}: {log.staff_notes}</p>
          )}
          {log.status === 'pending' ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={BTN_XS_PRIMARY} onClick={() => onEdit(log)}>
                {t.trash.editEntry}
              </button>
              {confirming === log.id ? (
                <>
                  <span className={`text-xs ${TEXT_SUBTLE}`}>{t.trash.withdrawConfirm}</span>
                  <button
                    type="button" className={BTN_XS_DANGER} disabled={busyId === log.id}
                    onClick={() => withdraw(log)}
                  >
                    {t.trash.withdrawYes}
                  </button>
                  <button type="button" className={BTN_XS_GHOST} onClick={() => setConfirming(null)}>
                    {t.trash.withdrawNo}
                  </button>
                </>
              ) : (
                <button type="button" className={BTN_XS_DANGER} onClick={() => setConfirming(log.id)}>
                  {t.trash.withdrawEntry}
                </button>
              )}
            </div>
          ) : (
            <p className={`mt-2 text-xs ${TEXT_SUBTLE}`}>{t.trash.reviewedLocked}</p>
          )}
        </li>
      ))}
    </ul>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────────

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`${PILL} ${active ? 'bg-brand-600 text-white' : 'bg-white/70 text-brand-900 hover:bg-white/90'}`}
    >
      {children}
    </button>
  )
}

export function TrashLogPage() {
  const { user, profile, loading: authLoading } = useAuth()
  const [tab, setTab] = useState<'enter' | 'view' | 'mine'>('enter')
  const [editing, setEditing] = useState<TrashLogRow | null>(null)
  const [sites, setSites] = useState<DiveSite[]>([])
  const [recent, setRecent] = useState<TrashLogReading[]>([])
  const [own, setOwn] = useState<TrashLogRow[]>([])
  const [pending, setPending] = useState<TrashLogReading[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [ownError, setOwnError] = useState<string | null>(null)
  const [submitStatus, setSubmitStatus] = useState<string | null>(null)

  const isStaff = profile?.role === 'staff' || profile?.role === 'admin'
  const userId = user?.id ?? null

  const loadQueue = useCallback(async () => {
    if (!isStaff) return
    const { data, error } = await supabase.rpc('trash_pending_logs')
    // Thrown, not logged: a queue that failed to load must not read as empty.
    if (error) throw error
    setPending(data ?? [])
  }, [isStaff])

  const loadOwn = useCallback(async () => {
    if (!userId) return
    const { data, error } = await supabase
      .from('trash_logs')
      .select('*')
      .eq('diver_id', userId)
      .order('obs_date', { ascending: false })
    if (error) {
      console.error('Failed to load your trash logs:', error)
      return
    }
    setOwn(data ?? [])
  }, [userId])

  const loadSites = useCallback(async () => {
    setSites(await fetchDiveSites())
  }, [])

  const loadRecent = useCallback(async () => {
    const today = todayIso()
    const { data, error } = await supabase.rpc('trash_logs_in_range', {
      p_from: addIsoDays(today, -LOOKBACK_DAYS),
      p_to: today,
    })
    if (error) throw error
    setRecent(data ?? [])
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setLoadError(null)
      try {
        await Promise.all([loadSites(), loadRecent(), loadOwn(), loadQueue()])
      } catch (err) {
        console.error('Failed to load the trash log:', err)
        if (!cancelled) setLoadError(t.trash.recordsFailed)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [userId, loadSites, loadRecent, loadOwn, loadQueue])

  const handleSubmit = async (form: TrashLogFormState) => {
    const { error } = await supabase.rpc('submit_trash_log', trashSubmitArgs(form))
    if (error) {
      console.error('Failed to submit the trash log:', error)
      throw new Error(error.message.includes('trash_log_already_reviewed')
        ? t.trash.submitAlreadyReviewed
        : t.trash.submitFailed)
    }
    setSubmitStatus(editing ? t.trash.editSaved : t.trash.submitted)
    setEditing(null)
    await loadOwn()
  }

  const startEdit = (log: TrashLogRow) => {
    setEditing(log)
    setSubmitStatus(null)
    setOwnError(null)
    setTab('enter')
  }

  const handleWithdraw = async (log: TrashLogRow) => {
    setOwnError(null)
    const { error } = await supabase.rpc('withdraw_trash_log', { p_log_id: log.id })
    if (error) {
      console.error('Failed to withdraw the trash log:', error)
      setOwnError(error.message.includes('trash_log_already_reviewed')
        ? t.trash.withdrawAlreadyReviewed
        : t.trash.withdrawFailed)
      await loadOwn()
      return
    }
    if (editing?.id === log.id) setEditing(null)
    await loadOwn()
  }

  const handleModerate = async (id: string, status: 'approved' | 'rejected', notes: string) => {
    const { error } = await supabase.rpc('moderate_trash_log', {
      p_log_id: id,
      p_status: status,
      p_staff_notes: notes.trim() || null,
    })
    if (error) throw new Error(error.message)
    await Promise.all([loadQueue(), loadRecent()])
  }

  if (authLoading || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className={`text-sm ${TEXT_SUBTLE}`}>{t.trash.recordsLoading}</p>
      </div>
    )
  }

  const siteNames = new Map(sites.map(site => [site.id, site.name]))
  const siteKindOf = (siteId: string): EventKind =>
    (sites.find(site => site.id === siteId)?.kind as EventKind | undefined) ?? SITE_CONDITION_KINDS[0]
  const groups = bySite(recent)

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 pt-2 pb-8">
      <header>
        <h1 className={`text-xl ${TEXT_HEADING}`}>{t.trash.title}</h1>
        <p className={`mt-1 text-sm ${TEXT_SUBTLE}`}>{t.trash.blurb}</p>
      </header>

      {loadError && <p className={ERROR_NOTE_LIGHT}>{loadError}</p>}

      {isStaff && !loadError && <ReviewQueue logs={pending} onModerate={handleModerate} />}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t.trash.sectionsAria}>
        <TabButton active={tab === 'enter'} onClick={() => setTab('enter')}>{t.trash.tabEnter}</TabButton>
        <TabButton active={tab === 'view'} onClick={() => setTab('view')}>{t.trash.tabView}</TabButton>
        <TabButton active={tab === 'mine'} onClick={() => setTab('mine')}>{t.trash.tabMine}</TabButton>
      </div>

      {tab === 'enter' ? (
        <>
          <TrashLogForm
            key={editing?.id ?? 'new'}
            sites={sites}
            onSubmit={handleSubmit}
            onSitesChanged={loadSites}
            initial={editing ? trashFormStateFrom(editing, siteKindOf(editing.site_id)) : undefined}
            onCancelEdit={() => setEditing(null)}
          />
          {submitStatus && (
            <p className="rounded-lg bg-emerald-500/15 p-2 text-center text-xs text-emerald-200">{submitStatus}</p>
          )}
        </>
      ) : tab === 'mine' ? (
        <section>
          <p className={`mb-2 text-xs ${TEXT_SUBTLE}`}>{t.trash.yourSubmissionsNote}</p>
          {ownError && <p className={ERROR_NOTE_LIGHT}>{ownError}</p>}
          <OwnLogs logs={own} siteNames={siteNames} onEdit={startEdit} onWithdraw={handleWithdraw} />
        </section>
      ) : (
        <section>
          <h2 className={`mb-2 text-sm ${TEXT_HEADING}`}>{t.trash.recordsHeading}</h2>
          {groups.length === 0 ? (
            <p className={`${CARD} p-4 text-center text-sm ${TEXT_SUBTLE}`}>{t.trash.noRecordsYet}</p>
          ) : (
            <div className="space-y-2">
              {groups.map(group => <SiteCard key={group.siteId} group={group} />)}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
