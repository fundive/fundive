import { Link } from 'react-router-dom'
import { TrustedPartnersIcon } from '../icons/TrustedPartnersIcon'
import { PackagesIcon } from '../icons/PackagesIcon'
import { ScheduledTripsIcon } from '../icons/ScheduledTripsIcon'
import { MapIcon } from '../icons/MapIcon'
import { CoralIcon } from '../icons/CoralIcon'
import { AlmanacIcon } from '../icons/AlmanacIcon'
import { TrashIcon } from '../icons/TrashIcon'
import { moduleEnabled, type OceanModule } from '../../config/features'
import { t } from '../../i18n'
import { CARD, TEXT_BODY } from '../../styles/tokens'

// These lived as bare icons in the diver header, where they were unlabelled
// and competed with the notification bell for the same strip. On the home page
// there is room to name each one.
//
// Two columns on a phone rather than four: "Trusted Partners" and "Scheduled
// Trips" both wrap at 320px in a four-up grid, and a wrapped label under a
// 24px icon reads as broken rather than dense.
const TILE = `${CARD} flex flex-col items-center justify-center gap-1.5 px-2 py-3 text-center transition-colors`

interface Destination {
  to: string
  label: string
  icon: React.ReactNode
  /** The config flag the page depends on; a module that is off has no tile. */
  module?: OceanModule
}

const destinations: Destination[] = [
  { to: '/trusted-partners', label: t.shell.trustedPartners, icon: <TrustedPartnersIcon /> },
  { to: '/packages',         label: t.shell.packages,        icon: <PackagesIcon /> },
  { to: '/scheduled-trips',  label: t.shell.scheduledTrips,  icon: <ScheduledTripsIcon /> },
  { to: '/almanac',          label: t.dashboard.almanac,     icon: <AlmanacIcon />, module: 'almanac' },
  { to: '/coral',            label: t.coral.title,           icon: <CoralIcon />,   module: 'coralTracker' },
  { to: '/trash',            label: t.trash.title,           icon: <TrashIcon />,   module: 'trashTracker' },
]

// Dive-site maps are staff-facing for now, so the tile is not shown at all to
// a diver rather than shown and refused. It used to render greyed out with
// "coming soon", which was honest while the page did not exist; the page
// exists now, and dangling it in front of someone who cannot open it would be
// a worse answer than not mentioning it.
const adminDestinations: Destination[] = [
  { to: '/bathymetry',       label: t.dashboard.siteMaps,    icon: <MapIcon />,     module: 'bathymetry' },
]

export function QuickLinks({ isAdmin = false }: { isAdmin?: boolean } = {}) {
  return (
    <nav aria-label={t.dashboard.quickLinks} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {[...destinations, ...(isAdmin ? adminDestinations : [])]
        .filter(({ module }) => !module || moduleEnabled(module))
        .map(({ to, label, icon }) => (
        <Link key={to} to={to} className={`${TILE} ${TEXT_BODY}`}>
          {icon}
          <span className="text-xs leading-tight">{label}</span>
        </Link>
      ))}
    </nav>
  )
}
