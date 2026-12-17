import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  adminClient, anonClient, userClient,
  createTestUser, deleteTestUser,
  type TestUser,
} from './helpers'

// Pins diver categories (20261218100000):
//   1. The list is read by admins and staff, written by admins, and hidden
//      from divers and guests.
//   2. Labels are unique, ignoring case and surrounding spaces.
//   3. Admins and staff set a person's category through set_diver_category;
//      nobody else does, by the RPC or by updating profiles directly.
//   4. Deleting a category leaves its people uncategorized.

const admin = adminClient()
let adminUser: TestUser
let staffUser: TestUser
let parent: TestUser
let child: TestUser
let diver: TestUser
const categoryIds: string[] = []

async function makeCategory(label: string): Promise<string> {
  const { data, error } = await admin.from('diver_categories').insert({ label }).select('id').single()
  if (error) throw error
  categoryIds.push(data.id)
  return data.id
}

async function categoryOf(profileId: string): Promise<string | null> {
  const { data, error } = await admin.from('profiles').select('diver_category_id').eq('id', profileId).single()
  if (error) throw error
  return data.diver_category_id
}

const label = (s: string) => `${s} ${crypto.randomUUID().slice(0, 8)}`

beforeAll(async () => {
  adminUser = await createTestUser(admin, { role: 'admin' })
  staffUser = await createTestUser(admin, { role: 'staff' })
  parent    = await createTestUser(admin, { role: 'diver' })
  child     = await createTestUser(admin, { role: 'diver' })
  diver     = await createTestUser(admin, { role: 'diver' })
  const { error } = await admin.from('profiles').update({ parent_account: parent.id }).eq('id', child.id)
  if (error) throw error
})

afterAll(async () => {
  for (const u of [adminUser, staffUser, child, parent, diver]) if (u) await deleteTestUser(admin, u.id)
  if (categoryIds.length) await admin.from('diver_categories').delete().in('id', categoryIds)
})

describe('the diver_categories list', () => {
  it('lets an admin create a category', async () => {
    const sb = await userClient(adminUser.email, adminUser.password)
    const { data, error } = await sb.from('diver_categories').insert({ label: label('Snorkeler') }).select('id').single()
    expect(error).toBeNull()
    categoryIds.push(data!.id)
  })

  it('refuses staff and divers writing it', async () => {
    for (const u of [staffUser, diver]) {
      const sb = await userClient(u.email, u.password)
      const { error } = await sb.from('diver_categories').insert({ label: label('Sneaky') })
      expect(error).not.toBeNull()
    }
  })

  it('is read by staff, and hidden from divers and guests', async () => {
    const id = await makeCategory(label('Freediver'))
    const staff = await userClient(staffUser.email, staffUser.password)
    const seen = await staff.from('diver_categories').select('id').eq('id', id)
    expect(seen.data).toHaveLength(1)

    const asDiver = await userClient(diver.email, diver.password)
    expect((await asDiver.from('diver_categories').select('id').eq('id', id)).data ?? []).toHaveLength(0)
    const asGuest = await anonClient().from('diver_categories').select('id').eq('id', id)
    expect(asGuest.data ?? []).toHaveLength(0)
  })

  it('refuses a label that differs from another only in case or spaces', async () => {
    const name = label('Boat passenger')
    await makeCategory(name)
    const { error } = await admin.from('diver_categories').insert({ label: `  ${name.toUpperCase()} ` })
    expect(error?.code).toBe('23505')
  })

  it('refuses a blank label', async () => {
    const { error } = await admin.from('diver_categories').insert({ label: '   ' })
    expect(error?.code).toBe('23514')
  })
})

describe('setting a person\u2019s category', () => {
  it('lets staff set and clear it', async () => {
    const id = await makeCategory(label('Diver'))
    const sb = await userClient(staffUser.email, staffUser.password)
    expect((await sb.rpc('set_diver_category', { p_profile: diver.id, p_category: id })).error).toBeNull()
    expect(await categoryOf(diver.id)).toBe(id)
    expect((await sb.rpc('set_diver_category', { p_profile: diver.id, p_category: null })).error).toBeNull()
    expect(await categoryOf(diver.id)).toBeNull()
  })

  it('lets an admin set it, by the RPC or directly', async () => {
    const id = await makeCategory(label('Admin-set'))
    const sb = await userClient(adminUser.email, adminUser.password)
    expect((await sb.rpc('set_diver_category', { p_profile: diver.id, p_category: id })).error).toBeNull()
    expect(await categoryOf(diver.id)).toBe(id)
    expect((await sb.from('profiles').update({ diver_category_id: null }).eq('id', diver.id)).error).toBeNull()
    expect(await categoryOf(diver.id)).toBeNull()
  })

  it('reports a person that does not exist', async () => {
    const sb = await userClient(staffUser.email, staffUser.password)
    const { error } = await sb.rpc('set_diver_category', { p_profile: crypto.randomUUID(), p_category: null })
    expect(error?.code).toBe('P0002')
  })

  it('refuses a diver setting it through the RPC', async () => {
    const id = await makeCategory(label('Self-set'))
    const sb = await userClient(diver.email, diver.password)
    const { error } = await sb.rpc('set_diver_category', { p_profile: diver.id, p_category: id })
    expect(error?.code).toBe('42501')
    expect(await categoryOf(diver.id)).toBeNull()
  })

  it('refuses a diver setting their own by updating their profile', async () => {
    const id = await makeCategory(label('Own row'))
    const sb = await userClient(diver.email, diver.password)
    const { error } = await sb.from('profiles').update({ diver_category_id: id }).eq('id', diver.id)
    expect(error?.code).toBe('42501')
    expect(await categoryOf(diver.id)).toBeNull()
  })

  it('refuses a parent setting their child\u2019s', async () => {
    const id = await makeCategory(label('Child row'))
    const sb = await userClient(parent.email, parent.password)
    const { error } = await sb.from('profiles').update({ diver_category_id: id }).eq('id', child.id)
    expect(error?.code).toBe('42501')
    expect(await categoryOf(child.id)).toBeNull()
  })

  it('still lets a diver save the rest of their profile', async () => {
    const id = await makeCategory(label('Kept'))
    await admin.from('profiles').update({ diver_category_id: id }).eq('id', diver.id)
    const sb = await userClient(diver.email, diver.password)
    // The profile form sends the whole row back, category unchanged.
    const { error } = await sb.from('profiles')
      .update({ shoe_size: '42', diver_category_id: id }).eq('id', diver.id)
    expect(error).toBeNull()
    expect(await categoryOf(diver.id)).toBe(id)
    await admin.from('profiles').update({ diver_category_id: null }).eq('id', diver.id)
  })
})

describe('deleting a category', () => {
  it('leaves its people uncategorized', async () => {
    const id = await makeCategory(label('Gone'))
    await admin.from('profiles').update({ diver_category_id: id }).eq('id', diver.id)
    const sb = await userClient(adminUser.email, adminUser.password)
    expect((await sb.from('diver_categories').delete().eq('id', id)).error).toBeNull()
    expect(await categoryOf(diver.id)).toBeNull()
  })
})
