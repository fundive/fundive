// Integration tests for the trash log (20261129100000) — marine trash filed
// against a place and a day, its own module beside the almanac. What we lock in:
//   1. The table is read-only to `authenticated`: every write goes through an
//      RPC, so a diver cannot mint an already-approved log.
//   2. submit_trash_log files a pending log and revises it in place; it keeps
//      "did not judge how much" and "none" apart, drops what "none" settles,
//      holds the vocabulary, and refuses a log that says nothing about trash.
//   3. A pending log is visible to its author and to staff only; approved
//      ones are visible to all, through trash_logs_in_range.
//   4. The review queue and the ruling RPC are staff/admin only, and a ruled
//      log can no longer be revised or withdrawn by its author.
//   5. withdraw_trash_log deletes only the caller's own pending log.
import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import {
  adminClient, userClient,
  createTestUser, deleteTestUser,
  type TestUser,
} from './helpers'

const admin = adminClient()
let staff: TestUser
let diver: TestUser
let otherDiver: TestUser
let siteId: string

const TODAY = new Date().toLocaleDateString('en-CA')
const YESTERDAY = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA')
const NEXT_WEEK = new Date(Date.now() + 7 * 86_400_000).toLocaleDateString('en-CA')

async function clearLogs() {
  await admin.from('trash_logs').delete().eq('site_id', siteId)
}

function logRow(id: string) {
  return admin.from('trash_logs').select('*').eq('id', id).single()
}

async function file(user: TestUser, args: Record<string, unknown>) {
  const client = await userClient(user.email, user.password)
  const result = await client.rpc('submit_trash_log', {
    p_site_id: siteId, p_obs_date: YESTERDAY, ...args,
  } as never)
  return { client, ...result, id: result.data as string | null }
}

beforeAll(async () => {
  staff = await createTestUser(admin, { role: 'staff' })
  diver = await createTestUser(admin, { role: 'diver' })
  otherDiver = await createTestUser(admin, { role: 'diver' })
  const { data, error } = await admin
    .from('dive_sites')
    .insert({ name: `Trash Cove ${crypto.randomUUID().slice(0, 8)}`, kind: 'dive' } as never)
    .select('id').single()
  if (error) throw new Error(`dive site insert failed: ${error.message}`)
  siteId = (data as { id: string }).id
  await admin.from('profiles').update({ name: 'Trash Diver' } as never).eq('id', diver.id)
})

afterAll(async () => {
  await clearLogs()
  await admin.from('dive_sites').delete().eq('id', siteId)
  for (const u of [staff, diver, otherDiver]) await deleteTestUser(admin, u.id)
})

describe('trash_logs writes', () => {
  it('refuses a direct insert from a diver — writes are RPC-only', async () => {
    const client = await userClient(diver.email, diver.password)
    const { error } = await client.from('trash_logs').insert({
      diver_id: diver.id, site_id: siteId, obs_date: YESTERDAY,
      amount: 'none', status: 'approved',
    } as never)
    expect(error).not.toBeNull()
  })

  it('files a pending log with its readings, and revises it in place', async () => {
    await clearLogs()
    const first = await file(diver, {
      p_amount: 'noticeable', p_kinds: ['plastic', 'fishing_gear'], p_piece_count: 23, p_notes: '  Ghost net  ',
    })
    expect(first.error).toBeNull()
    const row = (await logRow(first.id!)).data!
    expect(row.status).toBe('pending')
    expect(row.amount).toBe('noticeable')
    expect(row.kinds).toEqual(['plastic', 'fishing_gear'])
    expect(row.piece_count).toBe(23)
    expect(row.notes).toBe('Ghost net')

    const second = await file(diver, { p_amount: 'minimal', p_kinds: ['glass'] })
    expect(second.data).toBe(first.id)
    const revised = (await logRow(first.id!)).data!
    expect(revised.amount).toBe('minimal')
    expect(revised.kinds).toEqual(['glass'])
    expect(revised.piece_count).toBeNull()
    expect(revised.notes).toBeNull()
  })

  // "Did not judge how much" and "looked, and it was clean" are different
  // findings; stored the same, a clean site reads as an unsurveyed one.
  it('keeps a blank amount and "none" apart', async () => {
    await clearLogs()
    const kindsOnly = await file(diver, { p_kinds: ['rubber'] })
    expect(kindsOnly.error).toBeNull()
    expect((await logRow(kindsOnly.id!)).data!.amount).toBeNull()

    const none = await file(diver, { p_amount: 'none' })
    expect((await logRow(none.id!)).data!.amount).toBe('none')
  })

  it('drops the materials and the count a diver left behind after saying none', async () => {
    await clearLogs()
    const { id, error } = await file(diver, { p_amount: 'none', p_kinds: ['plastic'], p_piece_count: 4 })
    expect(error).toBeNull()
    const row = (await logRow(id!)).data!
    expect(row.kinds).toEqual([])
    expect(row.piece_count).toBeNull()
  })

  it('refuses a log that says nothing about trash', async () => {
    await clearLogs()
    const { error } = await file(diver, { p_notes: 'nice dive' })
    expect(error).not.toBeNull()
  })

  it('refuses an amount, a material or a count outside the vocabulary', async () => {
    await clearLogs()
    expect((await file(diver, { p_amount: 'catastrophic' })).error).not.toBeNull()
    expect((await file(diver, { p_kinds: ['unobtainium'] })).error).not.toBeNull()
    expect((await file(diver, { p_amount: 'minimal', p_piece_count: -1 })).error).not.toBeNull()
  })

  it('refuses a date nobody could have observed', async () => {
    const { error } = await file(diver, { p_obs_date: NEXT_WEEK, p_amount: 'none' })
    expect(error?.message).toContain('trash_log_obs_date_in_future')
  })
})

describe('trash log visibility and review', () => {
  it('shows a pending log to its author and staff only', async () => {
    await clearLogs()
    const { id } = await file(diver, { p_amount: 'heavy', p_kinds: ['styrofoam'] })

    const own = await (await userClient(diver.email, diver.password)).from('trash_logs').select('id').eq('id', id!)
    expect(own.data).toHaveLength(1)
    const other = await (await userClient(otherDiver.email, otherDiver.password)).from('trash_logs').select('id').eq('id', id!)
    expect(other.data).toHaveLength(0)
    const queue = await (await userClient(staff.email, staff.password)).rpc('trash_pending_logs')
    expect((queue.data ?? []).map(l => l.id)).toContain(id)
  })

  it('keeps the queue and the ruling from a diver', async () => {
    await clearLogs()
    const { client, id } = await file(diver, { p_amount: 'minimal' })
    expect((await client.rpc('trash_pending_logs')).error?.message).toContain('staff or admin role required')
    const ruling = await client.rpc('moderate_trash_log', { p_log_id: id!, p_status: 'approved' })
    expect(ruling.error?.message).toContain('staff or admin role required')
  })

  it('publishes an approved log to everyone and locks it against its author', async () => {
    await clearLogs()
    const { client, id } = await file(diver, { p_amount: 'minimal', p_kinds: ['metal'] })
    const staffClient = await userClient(staff.email, staff.password)
    expect((await staffClient.rpc('moderate_trash_log', {
      p_log_id: id!, p_status: 'approved', p_staff_notes: 'Thanks',
    })).error).toBeNull()

    const other = await userClient(otherDiver.email, otherDiver.password)
    const { data: rows } = await other.rpc('trash_logs_in_range', { p_from: YESTERDAY, p_to: TODAY })
    const published = (rows ?? []).find(r => r.id === id)!
    expect(published.amount).toBe('minimal')
    expect(published.kinds).toEqual(['metal'])
    expect(published.diver_display).toBe('Trash Diver')

    const revise = await client.rpc('submit_trash_log', {
      p_site_id: siteId, p_obs_date: YESTERDAY, p_amount: 'severe',
    })
    expect(revise.error?.message).toContain('trash_log_already_reviewed')
    const withdraw = await client.rpc('withdraw_trash_log', { p_log_id: id! })
    expect(withdraw.error?.message).toContain('trash_log_already_reviewed')
  })
})

describe('withdrawing your own trash log', () => {
  it('deletes your own pending log', async () => {
    await clearLogs()
    const { client, id } = await file(diver, { p_amount: 'none' })
    expect((await client.rpc('withdraw_trash_log', { p_log_id: id! })).error).toBeNull()
    expect((await logRow(id!)).data).toBeNull()
  })

  it('refuses somebody else’s', async () => {
    await clearLogs()
    const { id } = await file(diver, { p_amount: 'none' })
    const other = await userClient(otherDiver.email, otherDiver.password)
    const { error } = await other.rpc('withdraw_trash_log', { p_log_id: id! })
    expect(error?.message).toContain('trash_log_not_yours')
    expect((await logRow(id!)).data).not.toBeNull()
  })
})
