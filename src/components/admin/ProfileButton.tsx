/*
 * Fundive — the Profile button beside a diver's name on admin screens
 * Copyright (C) 2026 Fundive contributors
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU Affero General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option) any
 * later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more
 * details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */
import { Link } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { t } from '../../i18n'
import { NAME_LINE, NAME_WRAP, pick } from '../../styles/tokens'

const pl = t.admin.profileLink

const PROFILE_BUTTON = `inline-flex items-center shrink-0 align-middle text-[11px] leading-4 font-semibold px-1.5 py-0.5 rounded-md border transition-colors select-none no-underline ${pick(
  'border-brand-900/40 text-brand-900 hover:bg-surface-100',
  'border-white/25 text-brand-50 hover:bg-white/10',
)}`

/** The way from a diver's name on an admin screen to the diver's profile:
 *  their card in Users (/admin/users?diver=<id>, which opens and scrolls to
 *  it). Names on admin screens stay plain, selectable text so they can be
 *  copied, so the link is this button beside the name rather than the name
 *  itself.
 *
 *  For admins and staff, who can both open Users (staff read it, admins also
 *  change it). Renders nothing for anyone else, and nothing for a row with no
 *  profile. */
export function ProfileButton({ profileId, name, className = '' }: {
  profileId: string | null | undefined
  /** The diver's name, for the button's accessible label. */
  name: string
  className?: string
}) {
  const { profile } = useAuth()
  if (!profileId || (profile?.role !== 'admin' && profile?.role !== 'staff')) return null
  return (
    <Link
      to={`/admin/users?diver=${encodeURIComponent(profileId)}`}
      aria-label={pl.aria(name)}
      onClick={e => e.stopPropagation()}
      className={`${PROFILE_BUTTON} ${className}`}
    >
      {pl.label}
    </Link>
  )
}

/** A diver's name in bold with the Profile button beside it, as a queue row
 *  leads (refunds, discount requests). Wraps rather than truncates, so neither
 *  the button nor a long name is cut off on a phone. */
export function NameWithProfile({ profileId, name }: {
  profileId: string | null | undefined
  name: string
}) {
  return (
    <div className={NAME_LINE}>
      <div className={`${NAME_WRAP} font-semibold text-brand-950`}>{name}</div>
      <ProfileButton profileId={profileId} name={name} />
    </div>
  )
}
