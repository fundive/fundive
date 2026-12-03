import { supabase } from './supabase'

// The push worker (workers/push) owns the VAPID key, so every push, and the
// in-app inbox row that goes with it, is sent by POSTing to one of its
// endpoints with the admin's session token. The worker re-checks the caller's
// role itself.

/** The worker's base URL, without a trailing slash. Empty when it isn't
 *  configured (as in dev). */
export function pushWorkerUrl(): string {
  return ((import.meta.env.VITE_PUSH_WORKER_URL as string | undefined) ?? '').replace(/\/$/, '')
}

/**
 * Tell divers about something that has already happened (a refund approved, a
 * booking moved, a duty assigned). Best-effort: a silent no-op when the worker
 * isn't configured or nobody is signed in, and the caller swallows any network
 * error, because a notification failing must never undo or block the change it
 * reports.
 */
export async function postToPushWorker(path: string, body: Record<string, unknown>): Promise<void> {
  const base = pushWorkerUrl()
  if (!base) return
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return
  await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  })
}
