// Trash icon — a bottle and a bag over a base line: litter on the seabed,
// for the marine trash log. Deliberately not a waste-bin glyph, which every
// app uses for "delete" and which would read as a destructive action on a
// home-screen tile.

export function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Seabed */}
      <path d="M3 21h18" />
      {/* Bottle, lying on its side */}
      <path d="M4.5 18.5h7a1.5 1.5 0 0 0 0-3h-7a1.5 1.5 0 0 0 0 3z" />
      <path d="M13 16.5h2.5" />
      {/* Bag, drifting */}
      <path d="M15 4c0 1.5 1 2 1 3.5s-1.5 2-1.5 3.5 2 2 4 1.5 2.5-2.5 1.5-4-1-2.5-1-4" />
      <path d="M15 4h4" />
    </svg>
  )
}
