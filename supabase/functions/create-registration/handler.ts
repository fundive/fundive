// Pure handler for create-registration. The Deno entry (index.ts)
// builds production deps and forwards every request here; tests build
// in-memory deps with vi.fn() mocks. Keeping this file Deno-import-free
// is what lets vitest unit-test it from Node alongside the SPA suite.
//
// All side effects (DB, auth, SMTP, PDF) go through `deps`. The body
// is a verbatim port of the previous Deno.serve handler with three
// changes:
//   1. createClient calls replaced with deps.admin / deps.anon /
//      deps.makeAuthedClient.
//   2. Profile patch sanitized via sanitizeProfilePatch (security
//      audit C2 — was a column-blind spread + status delete).
//   3. nodemailer transporter is optional. When null the email step
//      is skipped silently — useful for tests, and a defense-in-depth
//      switch for deploys where SMTP isn't wired.

import { Buffer } from "node:buffer"
import { sanitizeProfilePatch } from "../_shared/profile-patch.ts"
import { fetchShopContact } from "../_shared/shop-contact.ts"
import { fetchShopLogoDataUrl } from "../_shared/shop-logo.ts"
import { eligibilityError } from "../_shared/registration-eligibility.ts"
import { CERT_LADDER_COLUMNS, type DiverQualifications, type EventPrereqs } from "../../../src/lib/prerequisites.ts"
import type { CertLadderRow } from "../../../src/lib/cert-level.ts"
import { computeBookingMoney } from "../_shared/booking-charges.ts"
import { addonDeposit } from "../../../src/lib/course-deposit.ts"
import { buildChargeLines } from "../../../src/lib/charge-lines.ts"
import { listedPrice, priceWithListed } from "../../../src/lib/money.ts"
import { resolveShopPricing, type ShopPricingRow } from "../../../src/lib/pricing.ts"
import { corsHeaders, safeError } from "../_shared/responses.ts"
import { clientIp, sha256Hex } from "../_shared/request-identity.ts"
import { siteConfig } from "../_shared/config.ts"
import { t } from "../_shared/i18n.ts"
import type { RegistrationPdfPayload } from "../_shared/pdf.ts"
import type { PaymentMethodDetails } from "../../../src/lib/payment-method-format.ts"
import { usesDateEnvelope, usesCourseDays, type EventKind } from "../../../src/lib/event-kinds.ts"

export interface RegistrationBody {
  email?:    string
  password?: string
  agreed_to_terms_at?: string
  agreed_to_terms_version?: number
  target_user_id?: string
  event_type:  EventKind
  event_id:    string
  profile_patch: Record<string, unknown>
  details:       Record<string, unknown>
  notes?:        string | null
  group_id?:     string
  // Set by the client when this booking is one of several submitted
  // together as a group. The per-diver confirmation email is skipped —
  // the client follows up with a single consolidated group summary via
  // send-group-summary, so the group gets one email, not N.
  suppress_email?: boolean
  // The lead booker paying for this booking, when the group opted into a
  // single payer. Must be the registrant themselves or the authenticated
  // caller (a parent registering a child). Ignored on the guest path. The
  // DB trigger (20260622000000) is the authoritative guard.
  payer_id?:     string
  // Cloudflare Turnstile token from the SPA widget. Required on the
  // guest path; ignored on auth'd paths (the Bearer token is already
  // proof-of-not-a-bot).
  turnstile_token?: string
}

// 5/min OR 50/day per IP. Tight enough to take down a script in <1
// minute, loose enough that a real person retrying after a typo and
// a "huh, didn't get the email" refresh won't be locked out.
export const RATE_LIMIT_PER_60S = 5
export const RATE_LIMIT_PER_24H = 50

// ----- Narrow interfaces for injected deps. The real supabase-js
//       client conforms structurally; tests pass vi.fn-backed shims.
//       `any` on chain returns is deliberate — modeling the full
//       PostgrestQueryBuilder generic is more pain than value here.

export interface SupabaseAdminClient {
  auth: {
    admin: {
      createUser(opts: {
        email: string
        password: string
        email_confirm?: boolean
        user_metadata?: Record<string, unknown>
      }): Promise<{ data: { user: { id: string; email?: string | null } | null }; error: { message: string } | null }>
      getUserById(id: string): Promise<{ data: { user: { id: string; email?: string | null } | null }; error: { message: string } | null }>
      deleteUser(id: string): Promise<unknown>
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any
  // PromiseLike, not Promise: supabase-js returns a thenable query builder
  // here, which an await resolves but which is not a Promise instance.
  rpc(
    fn: string, args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>
}

export interface SupabaseAuthedClient {
  auth: {
    getUser(): Promise<{ data: { user: { id: string; email?: string | null } | null }; error: { message: string } | null }>
  }
}

export interface SupabaseAnonClient {
  auth: {
    signInWithPassword(opts: { email: string; password: string }): Promise<{ data: { session: unknown | null } | null; error: { message: string } | null }>
  }
}

export interface Transporter {
  sendMail(msg: {
    from?: { name: string; address: string }
    to: string
    subject: string
    text?: string
    attachments?: Array<{ filename: string; content: Uint8Array; contentType: string }>
  }): Promise<unknown>
}

export interface Env {
  companyEmail:    string
  mailFromName:    string
  mailFromAddress: string
}

export interface TurnstileResult {
  success:    boolean
  errorCodes?: string[]
}

export interface Deps {
  admin:            SupabaseAdminClient
  makeAuthedClient: (token: string) => SupabaseAuthedClient
  anon:             SupabaseAnonClient
  transporter:      Transporter | null
  buildPdfBase64:   (payload: RegistrationPdfPayload) => Promise<string>
  env:              Env
  // Cloudflare Turnstile verifier. Posted token + remote IP go to
  // https://challenges.cloudflare.com/turnstile/v0/siteverify. Tests
  // pass a vi.fn() stub; the real implementation lives in index.ts.
  verifyTurnstile:  (token: string, remoteIp: string | null) => Promise<TurnstileResult>
}

/**
 * True when the target event's last day is before today (Asia/Taipei). The
 * events date columns are 'YYYY-MM-DD' Taipei calendar days, so a lexical
 * compare is correct. Used to reject diver/guest registrations for events that
 * already happened; admins/staff bypass this server-side check too.
 */
/**
 * The shop's payment method for the key the diver chose. Read server-side for
 * two reasons: the surcharge must be the shop's published rate rather than
 * anything the client asserted, and the PDF's "How to pay" block prints the
 * bank details straight off this row. Null for a key that no longer resolves —
 * the money math then charges no surcharge and the PDF omits the block.
 */
async function loadPaymentMethod(
  admin: SupabaseAdminClient, key: string | null | undefined,
): Promise<PaymentMethodDetails | null> {
  if (!key) return null
  const { data } = await admin
    .from("payment_methods").select("*").eq("key", key).maybeSingle()
  return (data ?? null) as PaymentMethodDetails | null
}

async function eventHasPassed(admin: SupabaseAdminClient, eventType: EventKind, eventId: string): Promise<boolean> {
  const cols = usesDateEnvelope(eventType) ? "start_date, end_date" : "course_days"
  const { data } = await admin.from("events").select(cols).eq("id", eventId).maybeSingle()
  if (!data) return false // unknown event — existing existence checks handle it
  let lastDay: string | null
  if (usesDateEnvelope(eventType)) {
    lastDay = (data.end_date ?? data.start_date) ?? null
  } else {
    const days = [...((data.course_days ?? []) as string[])].filter(Boolean).sort()
    lastDay = days.length ? days[days.length - 1] : null
  }
  if (!lastDay) return false
  const todayTaipei = new Date().toLocaleDateString("en-CA", { timeZone: siteConfig.locale.timezone })
  return String(lastDay).slice(0, 10) < todayTaipei
}

export async function handleRegistration(req: Request, deps: Deps): Promise<Response> {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders(req) },
  })
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) })
  if (req.method !== "POST")    return json({ error: "method not allowed" }, 405)

  let body: RegistrationBody
  try { body = await req.json() as RegistrationBody } catch { return json({ error: "invalid json" }, 400) }

  if (!body.event_type || !body.event_id) {
    return json({ error: "event_type and event_id required" }, 400)
  }

  const admin = deps.admin

  // Resolve the user — guest creates, target_user_id acts on behalf, or
  // self-auth via Bearer. createdGuest tracked so we can roll back the
  // auth user if the booking insert later fails.
  let userId: string
  let registrantEmail: string
  let session: unknown = null
  let createdGuest = false
  // The authenticated caller's id (parent/admin/self), used to authorize a
  // lead-payer designation. Null on the guest path.
  let callerId: string | null = null
  // Admins/staff may book past events (recording after the fact); divers,
  // parents and guests may not. Defaults false; set true only for the
  // privileged auth paths below.
  let callerIsPrivileged = false

  const auth = req.headers.get("Authorization") ?? ""
  if (auth.startsWith("Bearer ") && body.target_user_id) {
    // On-behalf-of path. Admin (any target) or parent (target must
    // have profiles.parent_account = caller.id).
    const token  = auth.slice("Bearer ".length)
    const caller = deps.makeAuthedClient(token)
    const { data: c, error: cErr } = await caller.auth.getUser()
    if (cErr || !c.user) return json({ error: "invalid bearer" }, 401)
    callerId = c.user.id

    const { data: callerProfile } = await admin
      .from("profiles").select("role").eq("id", c.user.id).single()
    const isAdmin = callerProfile?.role === "admin"
    // Admin/staff acting on behalf may book past events; a parent may not.
    callerIsPrivileged = isAdmin || callerProfile?.role === "staff"
    if (!isAdmin) {
      const { data: targetProfile } = await admin
        .from("profiles").select("parent_account").eq("id", body.target_user_id).maybeSingle()
      if (!targetProfile || targetProfile.parent_account !== c.user.id) {
        return json({ error: "not authorized to register this diver" }, 403)
      }
    }

    const { data: target, error: tErr } = await admin.auth.admin.getUserById(body.target_user_id)
    if (tErr || !target.user) return json({ error: "target user not found" }, 404)
    userId = target.user.id
    registrantEmail = target.user.email ?? ""
    if (!registrantEmail) return json({ error: "target has no email" }, 400)
  } else if (auth.startsWith("Bearer ") && !body.email) {
    const token  = auth.slice("Bearer ".length)
    const caller = deps.makeAuthedClient(token)
    const { data: u, error: uErr } = await caller.auth.getUser()
    if (uErr || !u.user) return json({ error: "invalid bearer" }, 401)
    userId = u.user.id
    callerId = u.user.id
    registrantEmail = u.user.email ?? ""
    if (!registrantEmail) return json({ error: "user has no email" }, 400)
    const { data: selfProfile } = await admin
      .from("profiles").select("role").eq("id", u.user.id).single()
    callerIsPrivileged = selfProfile?.role === "admin" || selfProfile?.role === "staff"
  } else {
    if (!body.email || !body.password) {
      return json({ error: "email and password required for guest path" }, 400)
    }
    // Guest path gates (audit H2) — verify Turnstile, rate-limit per
    // IP, confirm the target event actually exists. All three short-
    // circuit BEFORE auth.admin.createUser to avoid burning MAU /
    // sending email when the request is hostile or malformed.
    if (!body.turnstile_token) {
      return json({ error: "captcha token required" }, 400)
    }
    const remoteIp = clientIp(req)
    const turnstile = await deps.verifyTurnstile(body.turnstile_token, remoteIp)
    if (!turnstile.success) {
      // See create-account's copy of this: the codes stay out of the response
      // and go to the dashboard log, where `timeout-or-duplicate` (stale or
      // replayed token) reads very differently from a bad secret or hostname.
      console.warn("turnstile rejected:", (turnstile.errorCodes ?? []).join(",") || "no error codes")
      return json({ error: "captcha verification failed" }, 403)
    }

    const ipHashHex = await sha256Hex(remoteIp ?? "unknown")
    const { data: counts, error: rlErr } = await admin.rpc("record_signup_attempt", {
      p_ip_hash: `\\x${ipHashHex}`,
    })
    if (rlErr) {
      return json({ error: safeError(rlErr, "rate-limit check failed") }, 500)
    }
    const row = Array.isArray(counts) ? counts[0] : counts
    const in60s = (row?.in_last_60s ?? 0) as number
    const in24h = (row?.in_last_24h ?? 0) as number
    if (in60s > RATE_LIMIT_PER_60S || in24h > RATE_LIMIT_PER_24H) {
      return json({ error: "too many signup attempts, try again later" }, 429)
    }

    // Confirm the event exists in the catalog. Without this, an
    // attacker could spend their per-IP budget on garbage event_ids
    // and still consume MAU + emails.
    const { data: existsRow } = await admin
      .from("events").select("id").eq("id", body.event_id).maybeSingle()
    if (!existsRow) {
      return json({ error: "event not found" }, 404)
    }

    // Guests can never book a past event — reject before burning a MAU on
    // createUser.
    if (await eventHasPassed(admin, body.event_type, body.event_id)) {
      return json({ error: t.emails.errors.registrationClosed }, 403)
    }

    const { data, error } = await admin.auth.admin.createUser({
      email:         body.email.trim(),
      password:      body.password,
      email_confirm: true,
      user_metadata: body.agreed_to_terms_at
        ? {
            agreed_to_terms_at:      body.agreed_to_terms_at,
            agreed_to_terms_version: body.agreed_to_terms_version,
          }
        : undefined,
    })
    if (error || !data.user) {
      return json({ error: error?.message ?? "createUser failed" }, 400)
    }
    userId = data.user.id
    registrantEmail = body.email.trim()
    createdGuest = true

    const { data: si } = await deps.anon.auth.signInWithPassword({
      email: registrantEmail, password: body.password,
    })
    session = si?.session ?? null
  }

  async function rollback(reason: string, status = 500): Promise<Response> {
    if (createdGuest) {
      // Best-effort delete. If it fails we still leak an auth.users
      // row — log it to orphan_auth_users so a janitor can reap it.
      // Pre-cascade-trigger this used to leave the row forever
      // undetectable; post 20260603020000 the cascade-down trigger
      // will also fire if a profile delete happens, but the
      // primary cleanup we WANT here is the auth side.
      // Swallows its own failure: supabase-js's query builder is a thenable
      // with a `then` and NO `catch`, so the `.catch()` this used to chain threw
      // a TypeError out of rollback() — turning a clean error response plus an
      // orphan-log row into an opaque runtime 500 with nothing logged, in
      // exactly the double-failure case the logging exists for.
      const logOrphan = async (why: string) => {
        try {
          await admin.rpc("log_orphan_auth_user", {
            p_user_id: userId,
            p_email:   registrantEmail || null,
            p_reason:  `rollback after: ${reason} | ${why}`,
          })
        } catch { /* log path itself failed; nothing more to do */ }
      }
      try {
        const { error } = await admin.auth.admin.deleteUser(userId) as
          { error?: { message: string } | null }
        if (error) await logOrphan(`deleteUser: ${error.message}`)
      } catch (e) {
        await logOrphan(`deleteUser threw: ${(e as Error).message}`)
      }
    }
    return json({ error: reason }, status)
  }

  // Reads the effective (post-patch) profile, the event's prerequisites and the
  // shop's certification ladder, and defers to the shared eligibilityError rule.
  // Returns a user-facing message or null.
  async function checkEligibility(uid: string): Promise<string | null> {
    const { data: prof } = await admin
      .from("profiles")
      .select("uncertified, cert_level, logged_dives, nitrox_certified")
      .eq("id", uid)
      .single()
    const { data: ev } = await admin
      .from("events")
      .select("prereq_cert_id, req_dives, nitrox_required")
      .eq("id", body.event_id)
      .maybeSingle()
    const { data: ladder } = await admin
      .from("cert_levels")
      .select(CERT_LADDER_COLUMNS)
      .order("organization")
      .order("rank")
    return eligibilityError(
      prof as DiverQualifications | null,
      ev as EventPrereqs | null,
      (ladder ?? []) as CertLadderRow[],
      body.details as Record<string, unknown> | undefined,
    )
  }

  // Whether the diver held nitrox before this request's patch, as the forms saw
  // it when deciding whether to offer the nitrox course (1b).
  const { data: preProfile } = await admin
    .from("profiles").select("nitrox_certified").eq("id", userId).maybeSingle()
  const wasNitroxCertified = (preProfile as { nitrox_certified?: boolean } | null)?.nitrox_certified === true

  // 1. Profile update — column allowlist (security audit C2).
  const safePatch = sanitizeProfilePatch(body.profile_patch)
  if (createdGuest) safePatch.status = "pending"
  const { error: profErr } = await admin
    .from("profiles")
    .update(safePatch)
    .eq("id", userId)
  if (profErr) return rollback(safeError(profErr, "profile update failed"))

  // Past-event guard for the authed self + parent-on-behalf paths (the guest
  // path already checked before createUser). Admins/staff bypass.
  if (!callerIsPrivileged && await eventHasPassed(admin, body.event_type, body.event_id)) {
    return json({ error: t.emails.errors.registrationClosed }, 403)
  }

  let requestedDiscountIds: string[]
  // 1b. Recompute the booking's money server-side and overwrite the client's
  //     figures. details.total is the amount owed (read by apply_credit_to_booking
  //     and record_group_payment) and details.deposit is the confirm-on-deposit
  //     threshold, so a crafted request must not be able to set its own total.
  //     Selections (gear/room/add-ons/transport) are trusted as intent; every
  //     price behind them comes from the catalog, never the request body.
  {
    const d = body.details as Record<string, unknown>
    const { data: evMoney } = await admin
      .from("events").select("price, dive_days, has_transport, one_way_transport, gear_included, nitrox_required").eq("id", body.event_id).maybeSingle()

    // The nitrox course only where the forms offer it: on an event that asks for
    // nitrox, to a diver who hasn't got it. Anything else is dropped, not billed:
    // the course raises the deposit, which a cancellation keeps.
    if (d.nitrox_course_addon && !((evMoney as { nitrox_required?: boolean } | null)?.nitrox_required === true && !wasNitroxCertified)) {
      d.nitrox_course_addon = false
    }

    // An event the shop drives nobody to puts no ride question, so a request
    // that answers one is answering a question that was never asked. Force it
    // off rather than trusting the body: a stray true would put the diver in
    // the Needs-ride bucket on a course that never leaves the shop, and could
    // bill them the transport surcharge for a van that isn't going anywhere.
    if ((evMoney as { has_transport?: boolean } | null)?.has_transport === false) {
      d.transportation = false
    }
    // A one-way ride only with a ride, on an event that offers them, and only
    // 'out' or 'back'. Anything else is the round trip: priced as one here, and
    // the bookings_set_ride_waitlist trigger drops a stray leg the same way.
    const offersOneWay = (evMoney as { one_way_transport?: boolean } | null)?.one_way_transport === true
    const leg = d.transport_leg
    if (!(d.transportation === true && offersOneWay && (leg === "out" || leg === "back"))) {
      delete d.transport_leg
    }
    const transportLeg = (d.transport_leg as "out" | "back" | undefined) ?? null

    let base = 0, depositAmount = 0, transportPrice = 0
    const priceId = (evMoney?.price as string | null | undefined) ?? null
    if (priceId) {
      const { data: pr } = await admin
        .from("prices").select("starting_at, deposit_amount, transport, transport_one_way").eq("id", priceId).maybeSingle()
      base = (pr?.starting_at as number | null) ?? 0
      depositAmount = (pr?.deposit_amount as number | null) ?? 0
      // A one-way ride costs the tier's one-way price, or the round trip's when
      // it sets none: transportPriceFor in src/lib/transport-choice.ts.
      const roundTrip = (pr?.transport as number | null) ?? null
      const oneWay = (pr?.transport_one_way as number | null) ?? null
      transportPrice = Math.max(0, (transportLeg ? oneWay ?? roundTrip : roundTrip) ?? 0)
    }

    // A non-diver option replaces the diver price and deposit with its own.
    // The request names the option; everything about it -- whether this event
    // offers it, whether it is still active, its fee, its deposit, its label --
    // is read here. An option the event does not offer is refused rather than
    // priced as a diver: the person asked for something specific, and quietly
    // billing them the diver fee would be a different booking from the one
    // they made.
    const nondiverId = (d.nondiver_option as { id?: unknown } | undefined)?.id
    const isNondiver = typeof nondiverId === "string" && nondiverId.length > 0
    if (isNondiver) {
      const { data: link } = await admin
        .from("event_nondiver_options").select("option_id")
        .eq("event_id", body.event_id).eq("option_id", nondiverId).maybeSingle()
      const { data: opt } = link
        ? await admin.from("nondiver_options")
            .select("id, label, price, deposit_amount, active").eq("id", nondiverId).maybeSingle()
        : { data: null }
      if (!opt || !(opt as { active?: boolean }).active) {
        return rollback(t.emails.errors.nondiverOptionNotOffered, 422)
      }
      base = (opt.price as number | null) ?? 0
      depositAmount = (opt.deposit_amount as number | null) ?? 0
      d.nondiver_option = { id: opt.id as string, label: opt.label as string }
    } else {
      delete d.nondiver_option
    }

    const roomOpt = (d.room as { option_id?: string } | undefined)?.option_id ?? null
    let roomAddedPrice = 0
    let roomLabel = "Room"
    let roomListed: string | null = null
    if (roomOpt) {
      // A failed lookup is refused, never priced as no room: the booking would
      // otherwise go out without the room it was made with.
      const { data: r, error: roomErr } = await admin.from("rooms").select("added_price, currency, listed_price, display_title, admin_title").eq("id", roomOpt).maybeSingle()
      if (roomErr) return rollback(safeError(roomErr, "room lookup failed"))
      roomAddedPrice = (r?.added_price as number | null) ?? 0
      roomLabel = (r?.display_title as string | null) ?? (r?.admin_title as string | null) ?? roomLabel
      roomListed = r ? listedPrice(r as { currency: string | null; listed_price: number | null }, siteConfig.locale.currency) : null
    }

    // A course add-on also raises the deposit (its eLearning is bought up
    // front), by the amount the catalog sets, never one the request names.
    // Each id once, and only those the event offers (event_addons): a repeated
    // id would bill it twice, and another event's course add-on would raise a
    // deposit this booking never offered.
    const requestedAddOns = Array.isArray(d.add_ons)
      ? [...new Set((d.add_ons as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0))]
      : []
    let addOnIds: string[] = []
    if (requestedAddOns.length) {
      const { data: links } = await admin.from("event_addons")
        .select("addon_id").eq("event_id", body.event_id).in("addon_id", requestedAddOns)
      const offered = new Set(((links ?? []) as Array<{ addon_id: string }>).map(l => l.addon_id))
      addOnIds = requestedAddOns.filter(id => offered.has(id))
    }
    if (Array.isArray(d.add_ons)) d.add_ons = addOnIds
    let addonsTotal = 0
    let courseDeposit = 0
    const addonLines: Array<{ label: string; amount: number; listed: string | null }> = []
    if (addOnIds.length) {
      const { data: rows, error: addonErr } = await admin.from("addons")
        .select("id, price, currency, listed_price, kind, deposit_amount, display_title, admin_title").in("id", addOnIds)
      if (addonErr) return rollback(safeError(addonErr, "add-on lookup failed"))
      type AddonRow = { id: string; price: number | null; currency: string | null; listed_price: number | null; kind: string | null; deposit_amount: number | null; display_title: string | null; admin_title: string | null }
      const byId = new Map(((rows ?? []) as AddonRow[]).map(a => [a.id, a]))
      // In the order the diver ticked them, as the form lists them.
      for (const id of addOnIds) {
        const a = byId.get(id)
        if (!a) continue
        addonsTotal += a.price ?? 0
        courseDeposit += addonDeposit(a)
        addonLines.push({ label: a.display_title ?? a.admin_title ?? id, amount: a.price ?? 0, listed: listedPrice(a, siteConfig.locale.currency) })
      }
    }
    // Gear and nitrox course prices: the shop's own from Manage → Nitrox & gear prices,
    // the config's where it set none.
    const { data: pricingRow } = await admin
      .from("shop_pricing").select("nitrox_course_fee, nitrox_course_deposit, gear_prices").maybeSingle()
    const pricing = resolveShopPricing(pricingRow as ShopPricingRow | null, siteConfig.business)
    if (d.nitrox_course_addon) courseDeposit += pricing.nitroxCourseDeposit

    // The surcharge is the shop's, never the client's: read it off the
    // payment_methods row the diver named. An unknown key carries none.
    const chosenMethod = await loadPaymentMethod(admin, d.payment_method as string | null | undefined)

    // An event that includes gear (or needs none) puts no gear question, so a
    // request that answers one is answering a question that was never asked.
    // Overwrite rather than trust the body, exactly as the ride answer above:
    // a crafted `gear.rent` with items would otherwise bill a diver for a set
    // the course fee already covers, and put that set on the packing list twice.
    //
    // A non-diver on such an event gets no bundled set: the set is scuba kit
    // (BCD, regulator, computer), and recording it as included would put one
    // on the logistics board's packing list for someone who never dives.
    if ((evMoney as { gear_included?: boolean } | null)?.gear_included === true) {
      d.gear = isNondiver ? { rent: false } : { rent: false, included: true }
    }

    const gear = d.gear as { rent?: boolean; items?: string[] } | undefined
    const money = computeBookingMoney({
      base,
      diveDays: (evMoney?.dive_days as number | null) ?? 1,
      depositAmount,
      transportPrice,
      gearItems: gear?.rent ? (gear.items ?? []) : [],
      gearPrices: pricing.gearPrices,
      surchargeRate: Number(chosenMethod?.surcharge_percent ?? 0) / 100,
      roomAddedPrice,
      addonsTotal,
      needsTransport: d.transportation === true,
      nitroxCourse: !!d.nitrox_course_addon,
      nitroxCourseFee: pricing.nitroxCourseFee,
      courseDeposit,
      payDepositOnly: !!d.pay_deposit_only,
    })
    // The discounts the diver asked for are intent, not money: they are lifted
    // out of the frozen details and written as booking_discounts rows below,
    // where an admin decides them. Leaving them in details would make the
    // booking claim a second, unapproved version of what it owes.
    // The itemized lines frozen onto the booking are built here too, from the
    // same catalog prices, never taken from the request: a form that quoted
    // stale prices (the shop's failed to load) would otherwise freeze a
    // breakdown that doesn't add up to the total billed.
    const days = Math.max(1, (evMoney?.dive_days as number | null) ?? 1)
    const payingDepositOnly = money.deposit != null && !!d.pay_deposit_only
    const charges = buildChargeLines({
      base,
      nondiverLabel: (d.nondiver_option as { label?: string } | undefined)?.label ?? null,
      gear: (gear?.rent ? (gear.items ?? []) : []).map(item => ({ item, amount: (pricing.gearPrices[item] ?? 0) * days })),
      gearDays: days,
      room: roomOpt ? { label: roomLabel, amount: roomAddedPrice, listed: roomListed } : null,
      addons: addonLines,
      transport: transportPrice > 0 && d.transportation === true ? transportPrice : 0,
      transportLeg,
      nitroxCourse: d.nitrox_course_addon ? pricing.nitroxCourseFee : 0,
      surcharge: chosenMethod && money.total > money.subTotal
        ? {
            label: t.chargeLines.surcharge(chosenMethod.label, Number(chosenMethod.surcharge_percent), payingDepositOnly),
            amount: money.total - money.subTotal,
          }
        : null,
    }, t.chargeLines)

    requestedDiscountIds = Array.isArray(d.discount_requests)
      ? [...new Set((d.discount_requests as unknown[]).filter(
          (x): x is string => typeof x === "string" && x.length > 0))].slice(0, 10)
      : []
    delete d.discount_requests
    body.details = { ...d, charges, total: money.total, deposit: money.deposit }
  }

  // 1c. Eligibility gate — any event prerequisite (certification, logged
  //     dives, nitrox) the booked diver's profile doesn't show they meet must
  //     be acknowledged on the booking. Mirrors the form warnings so a crafted
  //     request can't slip past them. Runs after 1b so a non-diver option, which
  //     skips diving prerequisites, has already been checked against the event
  //     rather than taken from the request. A booking made on someone's behalf
  //     (target_user_id: an admin, or a parent for their child) is held to the
  //     same rule: userId is the diver being booked, and whoever booked them
  //     acknowledged for them.
  const gate = await checkEligibility(userId)
  if (gate) return rollback(gate, 422)

  // 2. Booking insert — pre-check for active booking; partial unique
  //    index is the race safety net.
  const { data: existing } = await admin
    .from("bookings")
    .select("id, status")
    .eq("user_id", userId)
    .eq("event_id", body.event_id)
    .neq("status", "cancelled")
    .maybeSingle()
  if (existing) {
    return rollback(t.emails.errors.alreadyBooked(existing.status))
  }

  // A group is whatever set of bookings shares a client-generated group_id, and
  // send-group-summary authorizes on exactly that: hold a booking in the group
  // and you may pull the group's PDF, which carries every member's name, date
  // of birth, nationality and certification. That made group_id a capability
  // token by accident rather than by design — unguessable today only because
  // the client mints it with crypto.randomUUID().
  //
  // So joining is no longer self-service. Every booking already in the group
  // must belong to the caller or to a child they manage, which is exactly what
  // a legitimate group is: one person registering themselves, their children,
  // or themselves across several events. A stranger who learns a group_id now
  // cannot attach to it.
  if (body.group_id) {
    const { data: siblings, error: sibErr } = await admin
      .from("bookings")
      .select("user_id")
      .eq("group_id", body.group_id)
    if (sibErr) return rollback(safeError(sibErr, "group check failed"))
    const otherIds = [...new Set(((siblings ?? []) as Array<{ user_id: string }>)
      .map(s => s.user_id)
      .filter(id => id !== userId && id !== callerId))]
    if (otherIds.length > 0) {
      const controller = callerId ?? userId
      const { data: kin } = await admin
        .from("profiles")
        .select("id")
        .in("id", otherIds)
        .eq("parent_account", controller)
      const managed = new Set(((kin ?? []) as Array<{ id: string }>).map(k => k.id))
      if (otherIds.some(id => !managed.has(id))) {
        return rollback("this group belongs to someone else", 403)
      }
    }
  }

  const fk = { event_id: body.event_id }
  // A lead-payer designation is only honoured when it names the registrant
  // themselves or the authenticated caller (a parent paying for a child).
  // Anything else is dropped; the DB trigger rejects an invalid payer too.
  const payerId =
    body.payer_id && (body.payer_id === userId || body.payer_id === callerId)
      ? body.payer_id
      : null
  const { data: booking, error: bErr } = await admin
    .from("bookings")
    .insert({
      user_id:  userId,
      status:   "pending",
      notes:    body.notes ?? null,
      details:  body.details,
      group_id: body.group_id ?? null,
      payer_id: payerId,
      // Who is doing the registering. This runs as service_role, where the
      // stamping trigger has no auth.uid() to read, so the value it takes is
      // the one resolved above from a verified Bearer token — never anything
      // the client sent. Null on the guest path: the registrant had no account
      // until this request created one.
      created_by: callerId,
      ...fk,
    })
    .select()
    .single()
  if (bErr || !booking) return rollback(safeError(bErr, "booking insert failed"))
  const isWaitlisted = booking.status === "waitlisted"

  // 2b. Discount requests. One row per discount the diver ticked, each worth
  //     nothing until an admin approves it -- the amount is never computed
  //     here, and never comes from the request body. booking_discounts_validate
  //     refuses any id the event does not offer or the shop has retired, so a
  //     crafted list gets the same answer the form would have given, and a
  //     refusal is not a reason to fail a booking that already exists.
  for (const discountId of requestedDiscountIds) {
    const { error: dErr } = await admin.from("booking_discounts").insert({
      booking_id:   booking.id,
      discount_id:  discountId,
      requested_by: callerId ?? userId,
    })
    if (dErr) console.error("discount request rejected:", discountId, dErr.message)
  }

  // 3. Build PDF payload from data we already have or can fetch.
  const { data: profile } = await admin.from("profiles").select("*").eq("id", userId).single()

  const { data: eventData } = await admin.from("events").select("*").eq("id", body.event_id).maybeSingle()
  const event = eventData as Record<string, unknown> | null

  const details = body.details as Record<string, unknown>
  const roomDetail = details.room as { option_id?: string; notes?: string } | undefined
  const addOnIds   = Array.isArray(details.add_ons) ? details.add_ons as string[] : []
  const gearDetail = details.gear as { rent?: boolean; included?: boolean; items?: string[]; assistance_note?: string } | undefined

  let roomBoard: string | null = null
  if (roomDetail?.option_id) {
    const { data: r } = await admin
      .from("rooms")
      .select("admin_title, display_title, added_price, currency, listed_price")
      .eq("id", roomDetail.option_id)
      .maybeSingle()
    if (r) {
      const label = (r.display_title ?? r.admin_title ?? "Room") as string
      roomBoard = r.added_price != null
        ? `${label}, +${priceWithListed(r.added_price as number, r as { currency: string | null; listed_price: number | null }, siteConfig.locale.currency)}`
        : label
    }
  }

  let otherAddons: string[] = []
  if (addOnIds.length) {
    const { data: as } = await admin
      .from("addons")
      .select("id, admin_title, display_title")
      .in("id", addOnIds)
    otherAddons = (as ?? [])
      .map((a: { admin_title?: string | null; display_title?: string | null }) =>
        (a.display_title ?? a.admin_title ?? "") as string)
      .filter((s: string) => s.length > 0)
  }

  // Dives carry start_date/end_date; courses derive both from course_days.
  const courseDays = [...((event?.course_days ?? []) as string[])].filter(Boolean).sort()
  const startDate = (usesCourseDays(body.event_type)
    ? (courseDays[0] ?? null)
    : (event?.start_date ?? null)) as string | null
  const endDate = (usesCourseDays(body.event_type)
    ? (courseDays[courseDays.length - 1] ?? null)
    : (event?.end_date ?? null)) as string | null
  function shiftDays(yyyyMmDd: string, deltaDays: number): string {
    const d = new Date(yyyyMmDd + "T00:00:00Z")
    d.setUTCDate(d.getUTCDate() + deltaDays)
    return d.toISOString().slice(0, 10)
  }
  const fallbackDeadline = startDate ? shiftDays(startDate, -7) : null
  const fullPaymentDeadline = (event?.full_payment_deadline as string | null) ?? fallbackDeadline

  let cancellationPolicyTitle: string | null = null
  let cancellationPolicyText:  string | null = null
  const policyId = event?.cancel_policy as string | null | undefined
  if (policyId) {
    const { data: pol } = await admin
      .from("cancellation_policies")
      .select("title, cancellation_policy")
      .eq("id", policyId)
      .maybeSingle()
    if (pol) {
      cancellationPolicyTitle = (pol.title ?? null) as string | null
      cancellationPolicyText  = (pol.cancellation_policy ?? null) as string | null
    }
  }
  const cancelDate = (event?.cancel_date as string | null) ?? null
  const cancellationPolicyAckedAt = (details.cancellation_policy_acked_at as string | null) ?? null

  let transportIncluded: boolean
  const priceId = event?.price as string | null | undefined
  if (priceId) {
    const { data: pr } = await admin
      .from("prices")
      .select("transport, transport_one_way")
      .eq("id", priceId)
      .maybeSingle()
    const leg = details.transport_leg
    const transport = (leg === "out" || leg === "back"
      ? (pr?.transport_one_way ?? pr?.transport)
      : pr?.transport) as number | null | undefined
    transportIncluded = transport == null || transport <= 0
  } else {
    transportIncluded = true
  }

  const titleFallback =
    (event?.display_title as string | null | undefined) ||
    (event?.admin_title as string | null | undefined) ||
    (event?.calendar_title as string | null | undefined) ||
    "Event"

  const payload: RegistrationPdfPayload = {
    eventTitle: titleFallback,
    startDate,
    endDate,
    name:            profile?.name ?? "",
    email:           registrantEmail,
    dob:             profile?.date_of_birth ?? null,
    nationality:     profile?.nationality ?? null,
    idNumber:        profile?.id_number ?? null,
    contactMethod:   profile?.contact_method ?? null,
    contactId:       profile?.contact_id ?? null,
    certLevel:       profile?.cert_level ?? null,
    certOrg:         profile?.cert_agency ?? null,
    diverNitrox:     !!profile?.nitrox_certified,
    diverDeep:       !!(profile as { deep_certified?: boolean })?.deep_certified,
    addNitroxCourse: !!details.nitrox_course_addon,
    loggedDives:     profile?.logged_dives ?? null,
    lastDiveDate:    profile?.last_dive_date ?? null,
    roomBoard,
    roomNotes:       roomDetail?.notes ?? null,
    otherAddons,
    rentGear:        !!gearDetail?.rent,
    gearIncluded:    !!gearDetail?.included,
    gearItems:       gearDetail?.items ?? [],
    gearAssistanceNote: gearDetail?.assistance_note ?? null,
    diveDays:        (event?.dive_days as number | null) ?? 1,
    height:          profile?.height_cm ?? null,
    weight:          profile?.weight_kg ?? null,
    shoeSize:        profile?.shoe_size ?? null,
    needsRide:       !!details.transportation,
    rideLeg:         details.transportation && (details.transport_leg === "out" || details.transport_leg === "back")
      ? details.transport_leg
      : null,
    transportIncluded,
    notes:           booking.notes ?? null,
    shop:            await fetchShopContact(admin),
    logoDataUrl:     await fetchShopLogoDataUrl(admin),
    paymentMethod:   await loadPaymentMethod(admin, details.payment_method as string | null | undefined),
    creditCardInvoiceEmail: (details.credit_card_invoice_email as string | null | undefined) ?? null,
    deposit:         (details.deposit as number | null) ?? null,
    total:           (details.total as number | null) ?? null,
    creditApplied:   (details.credit_applied as number | null) ?? null,
    charges:         Array.isArray(details.charges)
      ? (details.charges as Array<{ label: string; amount: number }>)
      : null,
    payDepositOnly:  !!details.pay_deposit_only,
    fullPaymentDeadline,
    cancellationPolicyTitle,
    cancellationPolicyText,
    cancelDate,
    cancellationPolicyAckedAt,
  }

  // 4. Email — optional. transporter=null skips entirely; suppress_email
  //    skips for grouped bookings (a single group summary is sent instead).
  if (deps.transporter && !body.suppress_email) {
    try {
      // A diver may register without ever typing a name. The email address is
      // the one identifier every registration has, so it stands in — an empty
      // subject line names nobody, and the shop has to know who booked.
      const m = t.emails.registration
      const displayName = payload.name.trim() || registrantEmail
      const fromHeader = { name: deps.env.mailFromName, address: deps.env.mailFromAddress }
      if (isWaitlisted) {
        const subject = `waitlist--${payload.eventTitle}--${displayName}`
        const companyText = m.shopWaitlisted(displayName, payload.eventTitle)
        const diverText = [
          m.diverWaitlisted(payload.eventTitle),
          '',
          m.diverWaitlistWatch(siteConfig.identity.shopName),
          '',
          m.signoff(siteConfig.identity.shopName),
        ].join('\n')
        await deps.transporter.sendMail({ from: fromHeader, subject, to: deps.env.companyEmail, text: companyText })
        if (registrantEmail.toLowerCase().trim() !== deps.env.companyEmail) {
          await deps.transporter.sendMail({ from: fromHeader, subject, to: registrantEmail, text: diverText })
        }
      } else {
        const base64  = await deps.buildPdfBase64(payload)
        const buf     = Buffer.from(base64, "base64")
        const subject = `registration--${payload.eventTitle}--${displayName}`
        const attach  = { filename: "registration.pdf", content: buf, contentType: "application/pdf" }
        await deps.transporter.sendMail({
          from: fromHeader, subject, to: deps.env.companyEmail,
          text: m.shopSummaryAttached,
          attachments: [attach],
        })
        if (registrantEmail.toLowerCase().trim() !== deps.env.companyEmail) {
          await deps.transporter.sendMail({
            from: fromHeader, subject, to: registrantEmail,
            text: [
              m.diverThanks,
              '',
              m.diverConfirmPayment,
              '',
              m.diverWatchApp(siteConfig.identity.shopName),
              '',
              m.signoff(siteConfig.identity.shopName),
            ].join('\n'),
            attachments: [attach],
          })
        }
      }
    } catch (e) {
      console.error("registration email failed:", (e as Error).message)
    }
  }

  return json({ booking_id: booking.id, status: booking.status, session })
}
