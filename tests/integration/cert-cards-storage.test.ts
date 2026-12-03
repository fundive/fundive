import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  adminClient, anonClient, userClient,
  createTestUser, deleteTestUser,
  type TestUser,
} from './helpers'

// Pins the storage RLS on the cert-cards private bucket. The policies we
// wrote in 20260422200000_profile_cert_card.sql:
//   - each user can read / write / update / delete files under
//     "<their_user_id>/..."
//   - admins can additionally read any file
// Anyone else (anon, or authenticated-but-not-owner-and-not-admin) is
// denied. These tests exercise both the positive and negative cases.

const admin = adminClient()
let alice: TestUser
let bob: TestUser
let adminUser: TestUser
let staffUser: TestUser

const aliceFileName = () => `${alice.id}/cert-${Date.now()}.txt`

async function uploadAs(userEmail: string, userPassword: string, path: string, body: string) {
  const sb = await userClient(userEmail, userPassword)
  return sb.storage.from('cert-cards').upload(path, new Blob([body], { type: 'text/plain' }), { upsert: true })
}

beforeAll(async () => {
  alice     = await createTestUser(admin, { role: 'diver' })
  bob       = await createTestUser(admin, { role: 'diver' })
  adminUser = await createTestUser(admin, { role: 'admin' })
  staffUser = await createTestUser(admin, { role: 'staff' })
})

afterAll(async () => {
  // Best-effort: clean up any files under the test users' folders so the
  // local bucket doesn't accumulate across runs. Uses service role, bypasses RLS.
  for (const bucket of ['cert-cards', 'nitrox-cards', 'deep-cards']) {
    for (const uid of [alice?.id, bob?.id].filter(Boolean) as string[]) {
      const { data } = await admin.storage.from(bucket).list(uid)
      if (data?.length) {
        await admin.storage.from(bucket).remove(data.map(f => `${uid}/${f.name}`))
      }
    }
  }
  if (alice)     await deleteTestUser(admin, alice.id)
  if (bob)       await deleteTestUser(admin, bob.id)
  if (adminUser) await deleteTestUser(admin, adminUser.id)
  if (staffUser) await deleteTestUser(admin, staffUser.id)
})

describe('cert-cards storage RLS', () => {
  it('a diver can upload a file under their own folder', async () => {
    const path = aliceFileName()
    const { error } = await uploadAs(alice.email, alice.password, path, 'alice-cert')
    expect(error).toBeNull()
  })

  it('a diver cannot upload into another diver\'s folder', async () => {
    const path = `${alice.id}/stolen-${Date.now()}.txt`
    const { error } = await uploadAs(bob.email, bob.password, path, 'bob-tried-alice')
    expect(error).not.toBeNull()
  })

  it('a diver can read their own file but not another diver\'s', async () => {
    const alicePath = aliceFileName()
    await uploadAs(alice.email, alice.password, alicePath, 'alice-cert')

    const aliceSb = await userClient(alice.email, alice.password)
    const bobSb   = await userClient(bob.email, bob.password)

    const aliceGet = await aliceSb.storage.from('cert-cards').createSignedUrl(alicePath, 60)
    expect(aliceGet.error).toBeNull()
    expect(aliceGet.data?.signedUrl).toBeTruthy()

    const bobGet = await bobSb.storage.from('cert-cards').createSignedUrl(alicePath, 60)
    expect(bobGet.error).not.toBeNull()
  })

  it('an admin can read any diver\'s file via signed URL', async () => {
    const alicePath = aliceFileName()
    await uploadAs(alice.email, alice.password, alicePath, 'alice-cert')

    const adminSb = await userClient(adminUser.email, adminUser.password)
    const { data, error } = await adminSb.storage.from('cert-cards').createSignedUrl(alicePath, 60)
    expect(error).toBeNull()
    expect(data?.signedUrl).toBeTruthy()
  })

  // The event page and the logistics board show staff each diver's cards.
  it.each(['cert-cards', 'nitrox-cards', 'deep-cards'])('staff can read any diver\'s card in %s', async (bucket) => {
    const path = `${alice.id}/card-${Date.now()}.txt`
    const aliceSb = await userClient(alice.email, alice.password)
    expect((await aliceSb.storage.from(bucket).upload(path, new Blob(['card'], { type: 'text/plain' }))).error).toBeNull()

    const staffSb = await userClient(staffUser.email, staffUser.password)
    const { data, error } = await staffSb.storage.from(bucket).createSignedUrls([path], 60)
    expect(error).toBeNull()
    expect(data?.[0].error).toBeNull()
    expect(data?.[0].signedUrl).toBeTruthy()
  })

  it('staff can only read: no uploading into or deleting from a diver\'s folder', async () => {
    const alicePath = aliceFileName()
    await uploadAs(alice.email, alice.password, alicePath, 'alice-cert')

    const { error: upErr } = await uploadAs(staffUser.email, staffUser.password, `${alice.id}/staff-${Date.now()}.txt`, 'x')
    expect(upErr).not.toBeNull()

    const staffSb = await userClient(staffUser.email, staffUser.password)
    await staffSb.storage.from('cert-cards').remove([alicePath])
    const { data } = await admin.storage.from('cert-cards').list(alice.id)
    expect((data ?? []).some(f => `${alice.id}/${f.name}` === alicePath)).toBe(true)
  })

  it('anon cannot read files in the private bucket', async () => {
    const alicePath = aliceFileName()
    await uploadAs(alice.email, alice.password, alicePath, 'alice-cert')

    const { error } = await anonClient().storage.from('cert-cards').createSignedUrl(alicePath, 60)
    expect(error).not.toBeNull()
  })

  it('a diver cannot delete another diver\'s file', async () => {
    const alicePath = aliceFileName()
    await uploadAs(alice.email, alice.password, alicePath, 'alice-cert')

    const bobSb = await userClient(bob.email, bob.password)
    await bobSb.storage.from('cert-cards').remove([alicePath])

    // Verify the file is still there — a service-role list should see it.
    const { data } = await admin.storage.from('cert-cards').list(alice.id)
    const stillThere = (data ?? []).some(f => `${alice.id}/${f.name}` === alicePath)
    expect(stillThere).toBe(true)
  })
})
