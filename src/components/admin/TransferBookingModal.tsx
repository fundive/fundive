// Fundive — dialog for moving a booking to another event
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
import { errorMessage } from '../../lib/errors'
import { EVENT_KIND_LABELS } from '../../lib/event-kind-labels'
import {
  fetchTransferTargets, transferBooking, transferTargetWhen, type TransferTarget,
} from '../../lib/booking-transfer'
import { MODAL_BACKDROP, TEXT_HEADING, TEXT_BODY, TEXT_WARNING, BTN_PRIMARY, BTN_XS_GHOST, ERROR_NOTE_LIGHT } from '../../styles/tokens'
import { t } from '../../i18n'

const tr = t.admin.transfer

const titleOf = (target: TransferTarget) => target.title || EVENT_KIND_LABELS[target.kind]

// "Move Ada from Saturday's boat dive to Sunday's." Two steps: pick the event,
// then confirm. Only the events the database would accept are offered
// (booking_transfer_targets), and transfer_booking re-checks every rule, so
// this form's job is to show the choice and say what will happen.
export function TransferBookingModal({ bookingId, fromEventId, diverName, onClose, onMoved }: {
  bookingId: string
  /** The event the booking is on now: the page we're on. */
  fromEventId: string
  diverName: string
  onClose: () => void
  onMoved: () => void
}) {
  const toast = useToast()
  const [targets, setTargets] = useState<TransferTarget[] | null>(null)
  const [picked, setPicked] = useState<TransferTarget | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchTransferTargets(bookingId)
      .then(rows => { if (!cancelled) setTargets(rows) })
      .catch(err => { if (!cancelled) { setTargets([]); setError(errorMessage(err)) } })
    return () => { cancelled = true }
  }, [bookingId])

  async function submit() {
    if (!picked) return
    setSaving(true)
    setError(null)
    try {
      const status = await transferBooking(bookingId, fromEventId, picked.id)
      toast.success(status === 'waitlisted' ? tr.movedToWaitlist(titleOf(picked)) : tr.moved(titleOf(picked)))
      onMoved()
      onClose()
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg)
      toast.error(`${tr.failed}: ${msg}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={`${MODAL_BACKDROP} flex items-start justify-center p-4 pt-8 overflow-y-auto`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-title"
      onClick={saving ? undefined : onClose}
    >
      <div
        className="bg-white/80 backdrop-blur-md border border-accent rounded-2xl w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex items-center justify-between">
          <h2 id="transfer-title" className={`text-lg ${TEXT_HEADING}`}>{tr.title}</h2>
          <button onClick={onClose} disabled={saving} className="text-brand-900 font-medium text-xl leading-none" aria-label={tr.close}>×</button>
        </header>

        <p className={`text-sm ${TEXT_BODY}`}>{tr.intro(diverName)}</p>

        {!picked && (
          <>
            <p className="text-xs text-brand-900/80">{tr.rule}</p>
            {targets === null && <p className={`text-sm ${TEXT_BODY}`}>{tr.loading}</p>}
            {targets?.length === 0 && !error && <p className="text-sm text-brand-900/80 italic">{tr.none}</p>}
            <ul className="space-y-1">
              {(targets ?? []).map(target => (
                <li key={target.id}>
                  <button
                    type="button"
                    onClick={() => { setError(null); setPicked(target) }}
                    className="w-full text-left bg-white/70 hover:bg-surface-100 border border-surface-200 rounded-lg px-3 py-2"
                  >
                    <p className="text-sm font-medium text-brand-900">{titleOf(target)}</p>
                    <p className="text-xs text-brand-900/70">
                      {transferTargetWhen(target)}
                      {target.full && <span className={`ml-2 ${TEXT_WARNING}`}>{tr.full}</span>}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {picked && (
          <>
            <button type="button" onClick={() => { setError(null); setPicked(null) }} disabled={saving} className={BTN_XS_GHOST}>
              {tr.back}
            </button>
            <p className={`text-sm font-semibold ${TEXT_BODY}`}>{tr.confirm(titleOf(picked), transferTargetWhen(picked))}</p>
            {picked.full && <p className={`text-sm ${TEXT_WARNING}`}>{tr.waitlistWarning}</p>}
            <p className="text-xs text-brand-900/80">{tr.notifyNote}</p>
            <button type="button" onClick={submit} disabled={saving} className={`w-full ${BTN_PRIMARY}`}>
              {saving ? tr.submitting : tr.submit}
            </button>
          </>
        )}

        {error && <p className={ERROR_NOTE_LIGHT}>{error}</p>}
      </div>
    </div>
  )
}
