// Fundive — the nodemailer transport every edge function sends mail through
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
import nodemailer from "npm:nodemailer@6.9.14"
import { smtpOptions } from "./smtp.ts"

/**
 * A transport for the shop's mail: Gmail as GMAIL_USER, or the server
 * SMTP_HOST names (Mailpit, locally). See smtp.ts.
 */
export function mailTransport(gmailUser: string | undefined, gmailPass: string | undefined) {
  return nodemailer.createTransport(smtpOptions((name) => Deno.env.get(name), gmailUser, gmailPass))
}
