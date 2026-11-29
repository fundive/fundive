import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TrashKindPicker } from './TrashKindPicker'
import { t } from '../../i18n'
import { TRASH_KINDS } from '../../types/database'

describe('TrashKindPicker', () => {
  it('offers every material and marks the chosen ones', () => {
    render(<TrashKindPicker selected={['plastic', 'glass']} onChange={() => {}} />)

    for (const kind of TRASH_KINDS) {
      expect(screen.getByLabelText(t.trash.kinds[kind])).toBeInTheDocument()
    }
    expect(screen.getByLabelText(t.trash.kinds.plastic)).toBeChecked()
    expect(screen.getByLabelText(t.trash.kinds.styrofoam)).not.toBeChecked()
  })

  it('adds a material without dropping the ones already chosen', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<TrashKindPicker selected={['plastic']} onChange={onChange} />)

    await user.click(screen.getByLabelText(t.trash.kinds.fishing_gear))
    expect(onChange).toHaveBeenCalledWith(['plastic', 'fishing_gear'])
  })

  it('takes one back off', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<TrashKindPicker selected={['plastic', 'metal']} onChange={onChange} />)

    await user.click(screen.getByLabelText(t.trash.kinds.plastic))
    expect(onChange).toHaveBeenCalledWith(['metal'])
  })

  // Disabled rather than hidden: an amount of "none" answers this question, and a
  // field that vanished would read as the form losing it.
  it('stays on screen but unusable once the amount says there was none', () => {
    render(<TrashKindPicker selected={[]} onChange={() => {}} disabled />)

    expect(screen.getByLabelText(t.trash.kinds.plastic)).toBeDisabled()
    expect(screen.getByText(t.trash.noneNote)).toBeInTheDocument()
  })
})
