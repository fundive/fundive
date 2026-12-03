// Fundive — tests for the move-booking dialog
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

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TransferBookingModal } from './TransferBookingModal'
import { t } from '../../i18n'

const { fetchTransferTargets, transferBooking, success, error } = vi.hoisted(() => ({
  fetchTransferTargets: vi.fn(),
  transferBooking: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ success, error, info: vi.fn() }) }))
vi.mock('../../lib/booking-transfer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/booking-transfer')>()),
  fetchTransferTargets: (...a: unknown[]) => fetchTransferTargets(...a),
  transferBooking: (...a: unknown[]) => transferBooking(...a),
}))

const tr = t.admin.transfer

const sunday = { id: 'sun', kind: 'dive', title: 'Sunday boat dive', first_day: '2026-05-17', last_day: '2026-05-17', start_time: '08:00:00', full: false }
const nextWeek = { id: 'next', kind: 'dive', title: 'Next boat dive', first_day: '2026-05-23', last_day: '2026-05-23', start_time: null, full: true }

beforeEach(() => {
  fetchTransferTargets.mockReset(); transferBooking.mockReset(); success.mockReset(); error.mockReset()
  fetchTransferTargets.mockResolvedValue([sunday, nextWeek])
})

function renderModal() {
  const onMoved = vi.fn()
  const onClose = vi.fn()
  render(<TransferBookingModal bookingId="b1" fromEventId="sat" diverName="Ada" onClose={onClose} onMoved={onMoved} />)
  return { onMoved, onClose }
}

describe('TransferBookingModal', () => {
  it('lists the events it can move to, flagging the full ones', async () => {
    renderModal()
    expect(fetchTransferTargets).toHaveBeenCalledWith('b1')
    expect(await screen.findByText('Sunday boat dive')).toBeInTheDocument()
    expect(screen.getByText('Sun, May 17 · 08:00')).toBeInTheDocument()
    expect(screen.getByText(tr.full)).toBeInTheDocument()
  })

  it('moves the booking once the admin confirms, then refreshes the roster', async () => {
    transferBooking.mockResolvedValue('confirmed')
    const user = userEvent.setup()
    const { onMoved, onClose } = renderModal()

    await user.click(await screen.findByText('Sunday boat dive'))
    expect(screen.getByText(tr.confirm('Sunday boat dive', 'Sun, May 17 · 08:00'))).toBeInTheDocument()
    expect(screen.queryByText(tr.waitlistWarning)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: tr.submit }))

    expect(transferBooking).toHaveBeenCalledWith('b1', 'sat', 'sun')
    expect(success).toHaveBeenCalledWith(tr.moved('Sunday boat dive'))
    expect(onMoved).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('warns before moving onto a full event, and says it landed on the waitlist', async () => {
    transferBooking.mockResolvedValue('waitlisted')
    const user = userEvent.setup()
    renderModal()

    await user.click(await screen.findByText('Next boat dive'))
    expect(screen.getByText(tr.waitlistWarning)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: tr.submit }))

    expect(success).toHaveBeenCalledWith(tr.movedToWaitlist('Next boat dive'))
  })

  it('keeps the dialog open with the reason when the move is refused', async () => {
    transferBooking.mockRejectedValue(new Error('this diver is already booked on that event'))
    const user = userEvent.setup()
    const { onMoved, onClose } = renderModal()

    await user.click(await screen.findByText('Sunday boat dive'))
    await user.click(screen.getByRole('button', { name: tr.submit }))

    expect(await screen.findByText('this diver is already booked on that event')).toBeInTheDocument()
    expect(onMoved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('says so when there is nowhere to move to', async () => {
    fetchTransferTargets.mockResolvedValue([])
    renderModal()
    expect(await screen.findByText(tr.none)).toBeInTheDocument()
  })
})
