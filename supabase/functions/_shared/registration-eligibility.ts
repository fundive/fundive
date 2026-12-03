// Server-side registration eligibility: the authoritative mirror of the
// RegisterForm / MultiRegisterForm prerequisite warnings. The rule itself is
// prereqShortfall (src/lib/prerequisites.ts), shared with both forms and the
// event roster; this file only decides what the server does about it, so a
// crafted request that skips the form can't get past it.
//
// Personal details are not among the rules. Registering asks for an email and
// a password; name, date of birth, nationality, gender and certification are
// all optional, so nothing here rejects a booking for a blank field. What it
// insists on is that a prerequisite the diver's profile doesn't show they meet
// is acknowledged (details.prereq_acked_at): the diver has been told, and has
// agreed to bring proof or be turned away.

import { t } from "./i18n.ts"
import {
  prereqShortfall, hasShortfall,
  type DiverQualifications, type EventPrereqs,
} from "../../../src/lib/prerequisites.ts"
import type { CertLadderRow } from "../../../src/lib/cert-level.ts"

/**
 * Returns a user-facing error string when the registration must be blocked, or
 * null when it may proceed: blocked when the diver falls short of a
 * prerequisite (a certification, logged dives, nitrox) and the booking carries
 * no acknowledgment of it. A non-diver (details.nondiver_option, already
 * checked against the event by the caller) isn't diving, so is held to none.
 */
export function eligibilityError(
  profile: DiverQualifications | null,
  event: EventPrereqs | null,
  ladder: readonly CertLadderRow[],
  details: Record<string, unknown> | null | undefined,
): string | null {
  if (details?.nondiver_option) return null
  const shortfall = prereqShortfall(profile, event, ladder, {
    nitroxCourse: details?.nitrox_course_addon === true,
  })
  if (!hasShortfall(shortfall)) return null
  const acked = typeof details?.prereq_acked_at === "string" && details.prereq_acked_at.length > 0
  return acked ? null : t.emails.errors.prereqNotMet
}
