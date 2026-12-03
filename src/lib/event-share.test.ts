import { describe, it, expect, vi, afterEach } from 'vitest'

const { config } = vi.hoisted(() => ({
  config: {
    urls: { site: 'https://shop.test', app: 'https://app.shop.test' } as Record<string, string>,
    locale: { timezone: 'Asia/Taipei' },
    business: { tripKeywords: ['boat'] },
  },
}))
vi.mock('../config/site', () => ({ siteConfig: config }))

import { eventShareUrl, eventLinkKind, eventLinkDate, type ShareableEvent } from './event-share'

const ID = '23e16bcd-6855-4013-8ed6-32976981a78a'

// 2026-12-13T23:30Z is already the 14th in Taipei.
const ev = (over: Partial<ShareableEvent> = {}): ShareableEvent => ({
  id: ID, type: 'dive', title: 'Fun dive', start_time: '2026-12-13T23:30:00.000Z', ...over,
})

describe('eventShareUrl', () => {
  it("points at the app's own registration page for the event", () => {
    expect(eventShareUrl(ev())).toBe(`https://app.shop.test/register/${ID}`)
  })

  it('uses the app origin, not the marketing site', () => {
    expect(eventShareUrl(ev()).startsWith(`${config.urls.app}/`)).toBe(true)
    expect(eventShareUrl(ev()).startsWith(config.urls.site)).toBe(false)
  })

  it('url-encodes the id so odd ids cannot break the path', () => {
    expect(eventShareUrl(ev({ id: 'a/b?c' }))).toBe('https://app.shop.test/register/a%2Fb%3Fc')
  })

  describe('with urls.eventPage set', () => {
    afterEach(() => { delete config.urls.eventPage })

    it("points at the shop's own event page instead", () => {
      config.urls.eventPage = 'https://shop.test/events/{id}'
      expect(eventShareUrl(ev())).toBe(`https://shop.test/events/${ID}`)
    })

    it('url-encodes the id inside the template', () => {
      config.urls.eventPage = 'https://shop.test/events/{id}'
      expect(eventShareUrl(ev({ id: 'a/b?c' }))).toBe('https://shop.test/events/a%2Fb%3Fc')
    })

    it('fills in the date, kind and short id', () => {
      config.urls.eventPage = 'https://shop.test/events/{date}-{kind}-{shortId}'
      expect(eventShareUrl(ev())).toBe('https://shop.test/events/2026-12-14-dive-23e16bcd')
      expect(eventShareUrl(ev({ type: 'course', first_day: '2027-01-09' })))
        .toBe('https://shop.test/events/2027-01-09-course-23e16bcd')
    })

    it('fills in a placeholder each time it appears', () => {
      config.urls.eventPage = 'https://shop.test/{kind}/{kind}/{id}'
      expect(eventShareUrl(ev())).toBe(`https://shop.test/dive/dive/${ID}`)
    })
  })
})

describe('eventLinkKind', () => {
  it('names courses and adventures by their kind', () => {
    expect(eventLinkKind(ev({ type: 'course' }))).toBe('course')
    expect(eventLinkKind(ev({ type: 'adventure' }))).toBe('adventure')
  })

  it('calls a boat dive or an outing away a trip', () => {
    expect(eventLinkKind(ev({ is_trip: true }))).toBe('trip')
    expect(eventLinkKind(ev({ is_boat_dive: true }))).toBe('trip')
    expect(eventLinkKind(ev({ dive_outing: 'trip' }))).toBe('trip')
    expect(eventLinkKind(ev({ title: 'Boat dives' }))).toBe('trip')
  })

  it('calls any other dive a dive', () => {
    expect(eventLinkKind(ev())).toBe('dive')
    expect(eventLinkKind(ev({ is_trip: false, is_boat_dive: false, dive_outing: 'local' }))).toBe('dive')
  })
})

describe('eventLinkDate', () => {
  it("takes the start day in the shop's timezone", () => {
    expect(eventLinkDate(ev())).toBe('2026-12-14')
  })

  it("prefers a course's first day over the entry's own start", () => {
    expect(eventLinkDate(ev({ type: 'course', first_day: '2026-12-01' }))).toBe('2026-12-01')
  })
})
