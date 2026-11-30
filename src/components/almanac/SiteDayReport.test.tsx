import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { SiteDayReport } from './SiteDayReport'
import { t } from '../../i18n'
import type { AlmanacEventRecord, Taxon } from '../../types/database'

const taxon = (id: string, scientific: string, english: string): Taxon => ({
  id,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  rank: 'species',
  scientific_name: scientific,
  authority: null,
  worms_aphia_id: null,
  parent_id: null,
  accepted_id: null,
  status: 'approved',
  proposed_by: null,
  reviewed_by: null,
  reviewed_at: null,
  staff_notes: null,
  taxon_names: [{
    id: `name-${id}`, created_at: '2026-01-01T00:00:00Z', taxon_id: id,
    lang: 'en', name: english, is_primary: true,
  }],
})

const catalog = new Map([
  ['taxon-turtle', taxon('taxon-turtle', 'Chelonia mydas', 'green sea turtle')],
  ['taxon-manta', taxon('taxon-manta', 'Mobula alfredi', 'reef manta ray')],
])

const base: AlmanacEventRecord = {
  id: 'record-1',
  site_id: 'site-1',
  site_name: 'Bat Cave',
  site_kind: 'dive',
  created_at: '2026-08-02T00:00:00Z',
  obs_date: '2026-08-01',
  air_temp_c: 30,
  water_temp_c: 28,
  visibility_m: 12,
  current_strength: 'light',
  wave_height_m: null,
  wave_period_s: null,
  weather: 'clear',
  wildlife_taxa: ['taxon-turtle'],
  wildlife_unmatched: [],
  coral_health: null,
  elevation_m: null,
  route_condition: null,
  summit_visible: null,
  diver_display: 'Mei',
}

const day: AlmanacEventRecord[] = [
  base,
  { ...base, id: 'record-2', water_temp_c: 27, visibility_m: 8, current_strength: 'moderate', weather: 'rain', wildlife_taxa: ['taxon-turtle', 'taxon-manta'], diver_display: 'Jun' },
  { ...base, id: 'record-3', water_temp_c: 29, visibility_m: 15, current_strength: 'light', weather: 'clear', wildlife_taxa: [], diver_display: 'Ana' },
]

function renderReport(records: AlmanacEventRecord[]) {
  return render(
    <SiteDayReport siteName="Bat Cave" dateLabel="Aug 1, 2026" records={records} taxa={catalog} />,
  )
}

describe('SiteDayReport', () => {
  // The whole point of the taxon key: three divers who each know the animal by
  // a different name still add up to one row with a count of three.
  it('tallies wildlife by taxon and names it in the app\u2019s language', () => {
    renderReport(day)

    const conditions = screen.getByText(t.almanac.called).closest('section')!
    const seen = within(conditions).getByText(t.wildlife.label).closest('div')!
    expect(within(seen).getByText('green sea turtle').parentElement).toHaveTextContent('2')
    expect(within(seen).getByText('reef manta ray').parentElement).toHaveTextContent('1')
  })

  it('leads with how much data the day is and who filed it', () => {
    const { container } = renderReport(day)

    const header = container.querySelector('header')!
    expect(within(header).getByRole('heading', { name: 'Bat Cave' })).toBeInTheDocument()
    expect(within(header).getByText('Aug 1, 2026')).toBeInTheDocument()
    expect(within(header).getByText(t.almanac.observationCount(3))).toBeInTheDocument()
    expect(within(header).getByText(t.almanac.recordsFrom('Mei, Jun, Ana'))).toBeInTheDocument()
  })

  it('plots only the metrics the day actually carries', () => {
    renderReport(day)

    const readings = screen.getByText(t.almanac.measured).closest('section')!
    expect(within(readings).getByText(t.almanac.waterTemp)).toBeInTheDocument()
    expect(within(readings).getByText(t.almanac.visibility)).toBeInTheDocument()
    // Nobody logged waves or elevation, so those get no plot at all.
    expect(within(readings).queryByText(t.almanac.waveHeight)).not.toBeInTheDocument()
    expect(within(readings).queryByText(t.almanac.elevation)).not.toBeInTheDocument()
  })

  it('averages the numbers and counts what the conditions were called', () => {
    renderReport(day)

    // Water temp 28 / 27 / 29 → 28.0 on its own track, dots and all.
    const readings = screen.getByText(t.almanac.measured).closest('section')!
    const waterTemp = within(readings).getByText(t.almanac.waterTemp).closest('div')!.parentElement!
    expect(within(waterTemp).getByText('28.0°C')).toBeInTheDocument()
    expect(waterTemp.querySelectorAll('circle')).toHaveLength(3)
    const conditions = screen.getByText(t.almanac.called).closest('section')!
    const currents = within(conditions).getByText(t.almanac.current).closest('div')!
    expect(within(currents).getByText(t.almanac.currentStrengths.light).parentElement)
      .toHaveTextContent('2')
  })

  it('writes out every diver\'s own readings under the plots', () => {
    renderReport(day)

    const who = screen.getByText(t.almanac.whoReported).closest('section')!
    expect(within(who).getAllByRole('listitem')).toHaveLength(3)
    expect(within(who).getByText(t.almanac.recordsFrom('Jun'))).toBeInTheDocument()
  })

  it('says so plainly when the day holds nothing for that place', () => {
    renderReport([])

    expect(screen.getByText(t.almanac.noDayRecords)).toBeInTheDocument()
    expect(screen.queryByText(t.almanac.measured)).not.toBeInTheDocument()
  })
})
