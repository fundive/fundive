// Divers' `cert_level` is free text — typed by the diver, or carried over from
// the Bubble import — so one certification arrives under a dozen spellings and
// under half a dozen agencies' names for it. Left alone, a single rung of the
// ladder splits across many bars on the BI panes: "Advanced Open Water" beside
// "Advanced Scuba Diver" beside "Advance Adventure Diver", which are one thing.
//
// The shop already owns the answer. `cert_levels` holds every agency's ladder
// with a `padi_equivalent_id` pointing at the PADI rung it corresponds to, so
// canonicalizing means matching the free text to a row and following that
// pointer — not maintaining a second, divergent opinion in code.
//
// Two things this deliberately does not do:
//
//   - Guess. An unmatched value passes through unchanged, so "PE40" stays
//     "PE40" and the admin can see there is a profile to fix. Folding it into
//     the nearest-looking rung would report a diver as qualified for something
//     they are not.
//   - Gate on a guess. The dashboard reads the canonical name; the
//     registration prerequisite check (src/lib/prerequisites.ts) reads the
//     PADI rank of the same match, and an unmatched value has no rank, so it
//     can never count as meeting a requirement.

export interface CertLadderRow {
  id: string
  code: string
  name: string
  /** The `cert_levels.id` of the PADI rung this one corresponds to. */
  padi_equivalent_id: string | null
  /** Position on its agency's ladder. Only the PADI rows' ranks are compared,
   *  so every level is ranked through its PADI equivalent. */
  rank?: number
}

/**
 * Abbreviations and shorthand that no agency's ladder spells out, mapped to the
 * PADI `code` they mean. Everything an agency does name — "Advanced Scuba
 * Diver", "3-Star Diver", "Master Diver" — is matched against the ladder
 * instead, so this list stays short and does not drift from the table.
 */
const SHORTHAND: Record<string, string> = {
  owd: 'open_water',
  rd: 'rescue',
  owinstructor: 'instructor',
  owsi: 'instructor',
  staffinstructor: 'idc_staff',
  cd: 'course_director',
}

/**
 * Comparison key: lowercase, alphanumerics only, with a trailing "diver"
 * dropped so "Advanced Open Water Diver" and "Advanced Open Water" agree, and
 * the common "advance" typo repaired so "Advance Adventure Diver" reaches SDI's
 * "Advanced Adventure Diver".
 */
function key(value: string): string {
  let k = value.toLowerCase().replace(/[^a-z0-9]/g, '')
  k = k.replace(/^advance(?!d)/, 'advanced')
  if (k.endsWith('diver') && k !== 'diver') k = k.slice(0, -'diver'.length)
  return k
}

/**
 * Candidate readings of one messy value, most faithful first.
 *
 * "AOW & nitrox" is an AOW diver who also holds a specialty; "OW/Scuba Diver"
 * is someone hedging between two names for the same rung. Both are the leading
 * segment plus noise, so fall back to that segment — but only after the whole
 * string has failed, since an agency really does name a rung
 * "Open Water / Dive Con Instructor".
 */
function readings(trimmed: string): string[] {
  const candidates = [trimmed]
  const head = trimmed.split(/[&/,+]/)[0].trim()
  if (head && head !== trimmed) candidates.push(head)
  return candidates
}

export interface CertLevelResolver {
  (raw: string | null | undefined): string
}

/**
 * Match free text to the PADI rung the shop's ladder says it corresponds to,
 * or null when nothing matches. Shared by the name resolver and the ranker, so
 * the dashboard and the prerequisite check read a level the same way.
 */
function buildPadiMatcher(ladder: readonly CertLadderRow[]): (raw: string | null | undefined) => CertLadderRow | null {
  const byId = new Map(ladder.map(row => [row.id, row]))
  const byCode = new Map(ladder.map(row => [row.code, row]))

  /** Every spelling the ladder itself offers → the row it names. */
  const byText = new Map<string, CertLadderRow>()
  for (const row of ladder) {
    for (const spelling of [row.name, row.code]) {
      const k = key(spelling)
      if (k && !byText.has(k)) byText.set(k, row)
    }
  }

  /** Follow a row to its PADI rung. */
  const padiOf = (row: CertLadderRow): CertLadderRow | null =>
    row.padi_equivalent_id ? byId.get(row.padi_equivalent_id) ?? null : row

  return (raw: string | null | undefined): CertLadderRow | null => {
    const trimmed = (raw ?? '').trim()
    if (!trimmed) return null

    for (const reading of readings(trimmed)) {
      const k = key(reading)

      const shorthandCode = SHORTHAND[k]
      if (shorthandCode) {
        const row = byCode.get(shorthandCode)
        const padi = row && padiOf(row)
        if (padi) return padi
      }

      const row = byText.get(k)
      if (row) {
        const padi = padiOf(row)
        if (padi) return padi
      }
    }

    return null
  }
}

/**
 * Build a resolver over the shop's own `cert_levels` rows.
 *
 * Pass the whole table — every agency, not just PADI. The cross-agency rows are
 * what make "Master Diver" (SSI) and "3-Star Diver" (CMAS) resolvable at all.
 */
export function buildCertLevelResolver(ladder: readonly CertLadderRow[]): CertLevelResolver {
  const match = buildPadiMatcher(ladder)
  return (raw: string | null | undefined): string => match(raw)?.name ?? (raw ?? '').trim()
}

export interface PadiRanker {
  /** The PADI rank of a diver's free-text level; null when it matches nothing. */
  ofLevel(raw: string | null | undefined): number | null
  /** The PADI rank of a `cert_levels` row, e.g. an event's `prereq_cert_id`. */
  ofId(id: string | null | undefined): number | null
}

/**
 * Rank levels through their PADI equivalent, so an SSI "Advanced Open Water
 * Diver" and a NAUI "Advanced Scuba Diver" both meet a PADI AOW requirement.
 * The ladder rows must carry `rank`.
 */
export function buildPadiRanker(ladder: readonly CertLadderRow[]): PadiRanker {
  const byId = new Map(ladder.map(row => [row.id, row]))
  const match = buildPadiMatcher(ladder)
  const rankOf = (row: CertLadderRow | null | undefined) => (typeof row?.rank === 'number' ? row.rank : null)
  return {
    ofLevel: raw => rankOf(match(raw)),
    ofId: id => {
      const row = id ? byId.get(id) : undefined
      if (!row) return null
      return rankOf(row.padi_equivalent_id ? byId.get(row.padi_equivalent_id) : row)
    },
  }
}

/** Convenience for a single lookup. Prefer the resolver when mapping many. */
export function canonicalCertLevel(
  raw: string | null | undefined,
  ladder: readonly CertLadderRow[],
): string {
  return buildCertLevelResolver(ladder)(raw)
}
