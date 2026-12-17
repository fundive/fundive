import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { useAuthMock } = vi.hoisted(() => ({ useAuthMock: vi.fn() }))
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => useAuthMock() }))

import { NameWithProfile, ProfileButton } from './ProfileButton'
import { insideTruncate } from '../../../tests/test-utils'

const renderButton = (profileId: string | null) =>
  render(
    <MemoryRouter>
      <ProfileButton profileId={profileId} name="Ada" />
    </MemoryRouter>,
  )

beforeEach(() => {
  useAuthMock.mockReturnValue({ profile: { id: 'admin-1', role: 'admin' } })
})

describe('ProfileButton', () => {
  it("opens the diver's card in Users for an admin", () => {
    renderButton('u1')
    const link = screen.getByRole('link', { name: "Open Ada's profile" })
    expect(link).toHaveAttribute('href', '/admin/users?diver=u1')
    expect(link).toHaveTextContent('Profile')
  })

  it('shows it to staff too, who can read Users', () => {
    useAuthMock.mockReturnValue({ profile: { id: 's-1', role: 'staff' } })
    renderButton('u1')
    expect(screen.getByRole('link', { name: "Open Ada's profile" })).toHaveAttribute('href', '/admin/users?diver=u1')
  })

  it('shows nothing to a diver', () => {
    useAuthMock.mockReturnValue({ profile: { id: 'd-1', role: 'diver' } })
    renderButton('u1')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows nothing for a row with no profile', () => {
    renderButton(null)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('NameWithProfile', () => {
  it('shows the name with the Profile button beside it, neither truncated', () => {
    render(
      <MemoryRouter>
        <NameWithProfile profileId="u1" name="Ada" />
      </MemoryRouter>,
    )
    const name = screen.getByText('Ada')
    const link = screen.getByRole('link', { name: "Open Ada's profile" })
    expect(link).toHaveAttribute('href', '/admin/users?diver=u1')
    expect(insideTruncate(name)).toBe(false)
    expect(insideTruncate(link)).toBe(false)
  })
})
