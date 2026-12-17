// Fundive — where the edge functions' mail goes: Gmail, or the server SMTP_HOST names
// Copyright (C) 2026 Fundive contributors
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU Affero General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option) any
// later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT ANY
// WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
// PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License along
// with this program. If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Import-free, so Vitest can test it; mail-transport.ts hands the result to
// nodemailer.

/** What SMTP_* variables the functions read, by name. */
export type EnvLookup = (name: string) => string | undefined

export interface SmtpOptions {
  host: string
  port: number
  /** TLS from the first byte (port 465). False lets the server offer STARTTLS. */
  secure: boolean
  auth?: { user: string; pass: string }
}

/**
 * The mail server to send through. Gmail, as a shop's deployment has always
 * used, unless SMTP_HOST names another; local development points it at
 * Mailpit, so every email lands there instead of being delivered.
 *
 * - SMTP_PORT: defaults to 465 when SMTP_SECURE is true, else 587.
 * - SMTP_SECURE: "true" for TLS from the start; anything else is plain or STARTTLS.
 * - SMTP_USER / SMTP_PASS: the login, when the server wants one. Gmail logs in
 *   as the sending account, so it takes GMAIL_USER / GMAIL_APP_PASSWORD.
 */
export function smtpOptions(env: EnvLookup, gmailUser?: string, gmailPass?: string): SmtpOptions {
  const host = env('SMTP_HOST')?.trim()
  if (!host) {
    return {
      host: 'smtp.gmail.com', port: 465, secure: true,
      ...(gmailUser && gmailPass ? { auth: { user: gmailUser, pass: gmailPass } } : {}),
    }
  }
  const secure = env('SMTP_SECURE')?.trim().toLowerCase() === 'true'
  const rawPort = env('SMTP_PORT')?.trim()
  const port = rawPort ? Number(rawPort) : secure ? 465 : 587
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`SMTP_PORT must be a port number, not "${rawPort}"`)
  }
  const user = env('SMTP_USER')?.trim()
  const pass = env('SMTP_PASS')
  return { host, port, secure, ...(user && pass ? { auth: { user, pass } } : {}) }
}
