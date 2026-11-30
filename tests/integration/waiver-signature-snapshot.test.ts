import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { adminClient, userClient, createTestUser, deleteTestUser, type TestUser } from './helpers'

// Pins the content-snapshot contract from 20260711200000: sign_waiver() records,
// in the same transaction as the signature, the exact waiver content the diver
// agreed to plus a SHA-256 of it — so a later edit to the waiver can't rewrite
// what a past signer saw.

const admin = adminClient()
let diver: TestUser
let waiver: { id: string; code: string; version: number; title: string; body: string | null }

// Waivers are written by each shop and none are seeded, so the suite makes its
// own. The body has non-ASCII text because the hash is taken over UTF-8 bytes.
beforeAll(async () => {
  diver = await createTestUser(admin, { role: 'diver' })
  const { data, error } = await admin.from('waivers')
    .insert({
      code: `test_snapshot_${Math.random().toString(36).slice(2, 10)}`,
      title: 'Snapshot Waiver',
      body: 'I accept the risks of diving.\n我了解並接受潛水的風險。',
    })
    .select('id, code, version, title, body').single()
  if (error) throw error
  waiver = data
})

afterAll(async () => {
  // Deleting the diver cascades their signatures away.
  if (diver) await deleteTestUser(admin, diver.id)
  if (waiver) await admin.from('waivers').delete().eq('id', waiver.id)
})

describe('sign_waiver content snapshot', () => {
  it('snapshots the exact content + a matching SHA-256 at signing time', async () => {
    const sb = await userClient(diver.email, diver.password)
    const { data: sigId, error } = await sb.rpc('sign_waiver', {
      p_code: waiver.code, p_version: waiver.version, p_signed_name: 'Test Diver',
    })
    expect(error).toBeNull()

    const { data: sig } = await admin
      .from('waiver_signatures')
      .select('signed_title, signed_body, content_sha256, signed_name')
      .eq('id', sigId as string).single()

    expect(sig!.signed_title).toBe(waiver.title)
    expect(sig!.signed_body).toBe(waiver.body)
    expect(sig!.signed_name).toBe('Test Diver')
    const expected = createHash('sha256').update(waiver.body as string, 'utf8').digest('hex')
    expect(sig!.content_sha256).toBe(expected)
  })

  it('is tamper-evident: editing the waiver afterwards does not change the stored snapshot', async () => {
    const sb = await userClient(diver.email, diver.password)
    const { data: sigId, error } = await sb.rpc('sign_waiver', {
      p_code: waiver.code, p_version: waiver.version, p_signed_name: 'Snapshot Check',
    })
    expect(error).toBeNull()
    const { data: before } = await admin
      .from('waiver_signatures').select('signed_body, content_sha256').eq('id', sigId as string).single()

    expect(before!.signed_body).toBe(waiver.body)

    // Admin edits the live waiver body. Read it back, so that an edit that did
    // not land cannot pass for a snapshot that held.
    const editedBody = `${waiver.body}\n\nEDITED LATER`
    const { data: edited, error: editErr } = await admin.from('waivers')
      .update({ body: editedBody }).eq('id', waiver.id).select('body').single()
    expect(editErr).toBeNull()
    expect(edited!.body).toBe(editedBody)

    const { data: after } = await admin
      .from('waiver_signatures').select('signed_body, content_sha256').eq('id', sigId as string).single()
    expect(after!.signed_body).toBe(before!.signed_body)
    expect(after!.content_sha256).toBe(before!.content_sha256)
  })
})
