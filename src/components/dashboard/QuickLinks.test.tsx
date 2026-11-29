import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QuickLinks } from './QuickLinks'
import { t } from '../../i18n'

/** The modules this deployment has switched off, as fundive.config.ts would. */
const off = new Set<string>()
vi.mock('../../config/features', () => ({
  moduleEnabled: (module: string) => !off.has(module),
}))

function renderLinks() {
  return render(<MemoryRouter><QuickLinks /></MemoryRouter>)
}

describe('QuickLinks', () => {
  beforeEach(() => off.clear())

  it('links to the pages the header used to shortcut plus the almanac', () => {
    renderLinks()
    expect(screen.getByRole('link', { name: /trusted partners/i })).toHaveAttribute('href', '/trusted-partners')
    expect(screen.getByRole('link', { name: /packages/i })).toHaveAttribute('href', '/packages')
    expect(screen.getByRole('link', { name: /scheduled trips/i })).toHaveAttribute('href', '/scheduled-trips')
    expect(screen.getByRole('link', { name: /almanac/i })).toHaveAttribute('href', '/almanac')
  })

  it('names each destination in text, not by icon alone', () => {
    renderLinks()
    expect(screen.getByText(/trusted partners/i)).toBeInTheDocument()
    expect(screen.getByText(/^packages$/i)).toBeInTheDocument()
    expect(screen.getByText(/scheduled trips/i)).toBeInTheDocument()
    expect(screen.getByText(/almanac/i)).toBeInTheDocument()
  })

  // Staff-facing for now, so a diver is not shown it at all rather than shown
  // it and refused. It used to render greyed out with "coming soon", which was
  // honest while the page did not exist.
  it('keeps the dive site maps out of a diver’s tiles entirely', () => {
    renderLinks()
    expect(screen.queryByText(/dive site maps/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/soon/i)).not.toBeInTheDocument()
  })

  it('gives an admin the dive site maps tile', () => {
    render(<MemoryRouter><QuickLinks isAdmin /></MemoryRouter>)
    expect(screen.getByRole('link', { name: /dive site maps/i })).toHaveAttribute('href', '/site-maps')
  })

  it('stacks two-up on a phone and three-up from the sm breakpoint', () => {
    renderLinks()
    const nav = screen.getByRole('navigation')
    expect(nav.className).toContain('grid-cols-2')
    expect(nav.className).toContain('sm:grid-cols-3')
  })

  it('links to the trash log', () => {
    renderLinks()
    expect(screen.getByRole('link', { name: t.trash.title })).toHaveAttribute('href', '/trash')
  })

  // A module the shop does not run has no page to go to, so no tile either.
  it('leaves out the tiles of modules the deployment has switched off', () => {
    off.add('almanac').add('coralSurveys').add('trashLog').add('siteMaps')
    render(<MemoryRouter><QuickLinks isAdmin /></MemoryRouter>)
    expect(screen.queryByRole('link', { name: /almanac/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: t.coral.title })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: t.trash.title })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /dive site maps/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /packages/i })).toBeInTheDocument()
  })
})
