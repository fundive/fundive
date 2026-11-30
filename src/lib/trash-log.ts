/**
 * The trash log's form, as data, and a log reduced to label/value pairs.
 *
 * Same round trip as the almanac form (`almanac-form.ts`): a blank form, a log
 * already filed read back into one for correction, and one turned into the
 * arguments `submit_trash_log` takes. A field that survives the trip out but
 * not the trip back is a reading a diver silently loses by opening their own
 * log and saving it again, so all three are pinned by tests.
 */
import { t } from '../i18n'
import { todayIso } from './dates'
import { SITE_CONDITION_KINDS, type EventKind } from './event-kinds'
import type { TrashAmount, TrashKind, TrashLogReading, TrashLogRow } from '../types/database'

export interface TrashLogFormState {
  kind: EventKind
  site_id: string
  obs_date: string
  amount: TrashAmount | ''
  kinds: TrashKind[]
  /** A string because that is what an input holds; blank means "not counted". */
  piece_count: string
  notes: string
}

export const blankTrashForm = (): TrashLogFormState => ({
  kind: SITE_CONDITION_KINDS[0],
  site_id: '',
  obs_date: todayIso(),
  amount: '',
  kinds: [],
  piece_count: '',
  notes: '',
})

/** A log the diver already filed, opened back up for correction. The kind
 *  comes from the site: a log does not carry one. */
export function trashFormStateFrom(log: TrashLogRow, kind: EventKind): TrashLogFormState {
  return {
    kind,
    site_id: log.site_id,
    obs_date: log.obs_date,
    amount: log.amount ?? '',
    kinds: log.kinds,
    piece_count: log.piece_count === null ? '' : String(log.piece_count),
    notes: log.notes ?? '',
  }
}

/** Whether the form says anything about trash yet. A note alone is a
 *  comment, not a reading — the table refuses a log with neither. */
export function hasTrashReading(form: TrashLogFormState): boolean {
  return form.amount !== '' || form.kinds.length > 0
}

export interface TrashLogSubmitArgs {
  p_site_id: string
  p_obs_date: string
  p_amount: TrashAmount | null
  p_kinds: TrashKind[]
  p_piece_count: number | null
  p_notes: string | null
}

/**
 * The form as the RPC takes it. "None" settles the materials and the count,
 * so both are dropped rather than sent for the server to discard; a count
 * that is not a whole number of pieces is no count.
 */
export function trashSubmitArgs(form: TrashLogFormState): TrashLogSubmitArgs {
  const none = form.amount === 'none'
  const count = Number(form.piece_count)
  const counted = form.piece_count.trim() !== '' && Number.isInteger(count) && count >= 0
  return {
    p_site_id: form.site_id,
    p_obs_date: form.obs_date,
    p_amount: form.amount || null,
    p_kinds: none ? [] : form.kinds,
    p_piece_count: none || !counted ? null : count,
    p_notes: form.notes.trim() || null,
  }
}

export type TrashReading = { label: string; value: string }

/** One log as label/value pairs, blank readings dropped. The band is the
 *  answer; a count, where there is one, is printed beside it. */
export function trashReadingsOf(log: Pick<TrashLogReading, 'amount' | 'kinds' | 'piece_count' | 'notes'>): TrashReading[] {
  const readings: TrashReading[] = []
  // A count can be filed without a band (the form only disables it for
  // "none"), so it is shown either way: staff must see everything they approve.
  if (log.amount !== null) {
    readings.push({
      label: t.trash.amount,
      value: log.piece_count === null || log.piece_count === 0
        ? t.trash.amounts[log.amount]
        : `${t.trash.amounts[log.amount]} (${t.trash.counted(log.piece_count)})`,
    })
  } else if (log.piece_count !== null) {
    readings.push({ label: t.trash.amount, value: t.trash.counted(log.piece_count) })
  }
  if (log.kinds.length > 0) {
    readings.push({ label: t.trash.kindsLabel, value: log.kinds.map(k => t.trash.kinds[k]).join(', ') })
  }
  if (log.notes) readings.push({ label: t.trash.noteLabel, value: log.notes })
  return readings
}
