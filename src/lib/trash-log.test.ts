import { describe, it, expect } from 'vitest'
import {
  blankTrashForm, hasTrashReading, trashFormStateFrom, trashReadingsOf, trashSubmitArgs,
} from './trash-log'
import { todayIso } from './dates'
import { t } from '../i18n'
import type { TrashLogRow } from '../types/database'

const log = (over: Partial<TrashLogRow> = {}): TrashLogRow => ({
  id: 'log-1',
  created_at: '2026-08-02T00:00:00Z',
  updated_at: '2026-08-02T00:00:00Z',
  diver_id: 'diver-1',
  site_id: 'site-1',
  obs_date: '2026-08-01',
  amount: 'noticeable',
  kinds: ['plastic', 'fishing_gear'],
  piece_count: null,
  notes: 'Ghost net at 15 m',
  status: 'pending',
  approved_by: null,
  approved_at: null,
  staff_notes: null,
  ...over,
})

describe('a blank trash log', () => {
  it('opens on today and answers nothing', () => {
    const form = blankTrashForm()
    expect(form.obs_date).toBe(todayIso())
    expect(form.amount).toBe('')
    expect(form.kinds).toEqual([])
    expect(hasTrashReading(form)).toBe(false)
  })
})

describe('opening a filed log for correction', () => {
  // The RPC writes every column, so a field that did not survive the trip back
  // would be blanked on save.
  it('round-trips to the arguments it was filed with', () => {
    const filed = log({ piece_count: 14 })
    expect(trashSubmitArgs(trashFormStateFrom(filed, 'dive'))).toEqual({
      p_site_id: 'site-1',
      p_obs_date: '2026-08-01',
      p_amount: 'noticeable',
      p_kinds: ['plastic', 'fishing_gear'],
      p_piece_count: 14,
      p_notes: 'Ghost net at 15 m',
    })
  })

  it('takes the kind from the place, since the log does not carry one', () => {
    expect(trashFormStateFrom(log(), 'adventure').kind).toBe('adventure')
  })
})

describe('the arguments a log is filed with', () => {
  const base = { ...blankTrashForm(), site_id: 'site-1', obs_date: '2026-08-01' }

  // Blank is "did not judge how much"; it must not reach the RPC as "none".
  it('sends an amount the diver never touched as null', () => {
    expect(trashSubmitArgs({ ...base, kinds: ['glass'] }).p_amount).toBeNull()
  })

  it('sends "none" as the reading it is, and drops what "none" settles', () => {
    const args = trashSubmitArgs({ ...base, amount: 'none', kinds: ['plastic'], piece_count: '3' })
    expect(args.p_amount).toBe('none')
    expect(args.p_kinds).toEqual([])
    expect(args.p_piece_count).toBeNull()
  })

  it('keeps a counted zero, and refuses a count that is not whole pieces', () => {
    expect(trashSubmitArgs({ ...base, amount: 'minimal', piece_count: '0' }).p_piece_count).toBe(0)
    expect(trashSubmitArgs({ ...base, amount: 'minimal', piece_count: '2.5' }).p_piece_count).toBeNull()
    expect(trashSubmitArgs({ ...base, amount: 'minimal', piece_count: '' }).p_piece_count).toBeNull()
  })

  it('sends a blank note as null rather than an empty string', () => {
    expect(trashSubmitArgs({ ...base, amount: 'minimal', notes: '   ' }).p_notes).toBeNull()
  })

  // A note alone is a comment, not a reading; the table refuses one.
  it('counts an amount or a kind as a reading, and a note alone as none', () => {
    expect(hasTrashReading({ ...base, amount: 'none' })).toBe(true)
    expect(hasTrashReading({ ...base, kinds: ['metal'] })).toBe(true)
    expect(hasTrashReading({ ...base, notes: 'saw a tire' })).toBe(false)
  })
})

describe('a log as readings', () => {
  it('writes out the amount, the materials and the note', () => {
    expect(trashReadingsOf(log())).toEqual([
      { label: t.trash.amount, value: t.trash.amounts.noticeable },
      { label: t.trash.kindsLabel, value: `${t.trash.kinds.plastic}, ${t.trash.kinds.fishing_gear}` },
      { label: t.trash.noteLabel, value: 'Ghost net at 15 m' },
    ])
  })

  // A count somebody really made, including the ones carried over from the
  // almanac's pre-band field, is printed beside the band rather than lost.
  it('prints an exact count beside its band', () => {
    expect(trashReadingsOf(log({ amount: 'noticeable', piece_count: 12 }))[0].value)
      .toBe(`${t.trash.amounts.noticeable} (${t.trash.counted(12)})`)
  })

  // The form allows a count with no band; the count must still reach the
  // review queue, or staff approve a reading they cannot see.
  it('shows a count filed without an amount band', () => {
    expect(trashReadingsOf(log({ amount: null, kinds: ['plastic'], piece_count: 40, notes: null }))).toEqual([
      { label: t.trash.amount, value: t.trash.counted(40) },
      { label: t.trash.kindsLabel, value: t.trash.kinds.plastic },
    ])
  })

  it('drops what was not answered', () => {
    expect(trashReadingsOf(log({ amount: null, kinds: ['glass'], notes: null }))).toEqual([
      { label: t.trash.kindsLabel, value: t.trash.kinds.glass },
    ])
  })
})
