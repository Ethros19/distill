import { describe, expect, it } from 'vitest'
import { closeSend, closeUsual, dayLabel, isIssueWeek, isSendHour, newsStart, nextIssue, nextSend, postDates, sendLabel, startChoices, type Rhythm } from '@/lib/send-time'

const weekly: Rhythm = { every: 1, start: '' }
const next = (now: string, rhythm = weekly) => nextSend(new Date(now), rhythm)?.toISOString() ?? null

describe('when the weekly emails go out', () => {
  it('is Tuesday 9am in New York, in winter and summer', () => {
    expect(isSendHour(new Date('2026-12-29T14:00:30Z'))).toBe(true)
    expect(isSendHour(new Date('2026-12-29T13:00:30Z'))).toBe(false)
    expect(isSendHour(new Date('2027-07-06T13:00:30Z'))).toBe(true)
    expect(isSendHour(new Date('2027-07-06T14:00:30Z'))).toBe(false)
    expect(isSendHour(new Date('2026-12-28T14:00:00Z'))).toBe(false)
  })

  it("offers Tuesday from Monday's draft until it goes out", () => {
    expect(next('2026-12-28T07:00:00Z')).toBe('2026-12-29T14:00:00.000Z')
    expect(next('2026-12-28T23:10:00Z')).toBe('2026-12-29T14:00:00.000Z')
    expect(next('2026-12-29T13:59:00Z')).toBe('2026-12-29T14:00:00.000Z')
    expect(next('2027-07-05T15:00:00Z')).toBe('2027-07-06T13:00:00.000Z')
  })

  it('offers nothing when a newer draft is written first', () => {
    for (const now of ['2026-12-29T14:00:00Z', '2026-12-23T12:00:00Z', '2026-12-27T20:00:00Z', '2026-12-28T06:59:00Z']) expect(next(now)).toBeNull()
  })

  it('says it in words', () => {
    expect(sendLabel(new Date('2026-12-29T14:00:00Z'))).toMatch(/^Tuesday,? 29 December at 9am New York time$/)
  })
})

describe('two issues close together', () => {
  const at = new Date('2027-01-06T09:00:00Z')
  const usual = (time: string, sent: string | null = null, now = '2027-01-01T00:00:00Z') => closeUsual(new Date(time), sent, weekly, new Date(now))?.toISOString() ?? null

  it('names the closest one that is less than a day away, before or after', () => {
    const sends = [{ name: 'Far', at: '2027-01-08T09:00:00Z' }, { name: 'Before', at: '2027-01-05T14:00:00Z' }, { name: 'After', at: '2027-01-06T12:00:00Z' }]
    expect(closeSend(at, sends)?.name).toBe('After')
    expect(closeSend(at, sends.slice(0, 2))?.name).toBe('Before')
    expect(closeSend(at, sends.slice(0, 1))).toBeNull()
    expect(closeSend(at, [{ name: 'A day', at: '2027-01-07T09:00:00Z' }])).toBeNull()
  })

  it("knows the weekly issue's usual time", () => {
    expect(usual('2027-01-06T09:00:00Z')).toBe('2027-01-05T14:00:00.000Z')
    expect(usual('2027-01-04T14:30:00Z')).toBe('2027-01-05T14:00:00.000Z')
    expect(usual('2027-01-05T14:00:00Z')).toBe('2027-01-05T14:00:00.000Z')
    expect(usual('2027-01-07T09:00:00Z')).toBeNull()
  })

  it("doesn't expect one that has been and gone, or a second one in a week", () => {
    expect(usual('2027-01-06T09:00:00Z', null, '2027-01-06T08:00:00Z')).toBeNull()
    expect(usual('2027-01-06T09:00:00Z', '2027-01-04T18:00:00Z')).toBeNull()
    // One that went out late in the week before still leaves Monday's to come
    expect(usual('2027-01-04T16:00:00Z', '2026-12-31T14:00:00Z')).toBe('2027-01-05T14:00:00.000Z')
    expect(usual('2027-01-06T09:00:00Z', '2026-12-29T14:00:00Z')).toBe('2027-01-05T14:00:00.000Z')
  })
})

describe('an issue every 2 weeks', () => {
  const rhythm: Rhythm = { every: 2, start: '2027-01-04' }
  const day = (at: Date) => at.toISOString().slice(0, 10)

  it('has one in every other week, from Monday to Sunday, before the start too', () => {
    const has = (at: string) => isIssueWeek(new Date(at), rhythm)
    expect(['2027-01-04T00:00:00Z', '2027-01-10T23:59:00Z', '2027-01-18T07:00:00Z', '2026-12-21T07:00:00Z', '2028-01-03T07:00:00Z'].map(has)).toEqual([true, true, true, true, true])
    expect(['2027-01-03T23:59:00Z', '2027-01-11T07:00:00Z', '2027-01-17T23:59:00Z', '2026-12-28T07:00:00Z'].map(has)).toEqual([false, false, false, false])
    expect(isIssueWeek(new Date('2027-01-11T07:00:00Z'), { every: 1, start: '2027-01-04' })).toBe(true)
  })

  it('says which Monday starts the next one', () => {
    expect(nextIssue(new Date('2026-12-31T16:00:00Z'), rhythm).toISOString()).toBe('2027-01-04T07:00:00.000Z')
    expect(dayLabel(nextIssue(new Date('2027-01-04T07:00:00Z'), rhythm))).toBe('Monday 18 January')
    expect(day(nextIssue(new Date('2027-01-04T07:00:00Z'), { every: 1, start: '' }))).toBe('2027-01-11')
  })

  it('still offers the Tuesday after, when the usual one was missed', () => {
    expect(next('2027-01-04T08:00:00Z', rhythm)).toBe('2027-01-05T14:00:00.000Z')
    expect(next('2027-01-06T08:00:00Z', rhythm)).toBe('2027-01-12T14:00:00.000Z')
    expect(next('2027-01-13T08:00:00Z', rhythm)).toBeNull()
  })

  it('only expects the regular issue in a week that has one', () => {
    const usual = (at: string) => closeUsual(new Date(at), null, rhythm, new Date('2027-01-01T00:00:00Z'))
    expect(usual('2027-01-06T09:00:00Z')).not.toBeNull()
    expect(usual('2027-01-13T09:00:00Z')).toBeNull()
  })

  it('covers two weeks of news, except in the first one', () => {
    const from = (monday: string) => day(newsStart({ periodStart: new Date(Date.parse(monday) - 7 * 86400_000), periodEnd: new Date(monday) }, rhythm))
    expect(from('2027-01-04T07:00:00Z')).toBe('2026-12-28')
    expect(from('2027-01-18T07:00:00Z')).toBe('2027-01-04')
    expect(from('2027-01-11T07:00:00Z')).toBe('2027-01-04')
  })

  it('has six posting days with three a week, all before the next issue', () => {
    const dates = (at: string, days = [2, 3, 4], r = rhythm) => postDates(new Date(at), days, r).map(day)
    expect(dates('2027-01-04T07:05:00Z')).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-12', '2027-01-13', '2027-01-14'])
    expect(dates('2027-01-06T12:00:00Z', [1, 0])).toEqual(['2027-01-04', '2027-01-10', '2027-01-11', '2027-01-17'])
    // One from before the change only has the days until the first
    expect(dates('2026-12-28T10:00:00Z')).toEqual(['2026-12-29', '2026-12-30', '2026-12-31'])
    expect(dates('2027-01-04T07:05:00Z', [2, 3, 4], { every: 1, start: '' })).toHaveLength(3)
  })

  it('offers the next two Tuesdays to start with', () => {
    expect(startChoices(new Date('2026-12-31T16:00:00Z')).map((c) => c.start)).toEqual(['2027-01-04', '2027-01-11'])
    expect(startChoices(new Date('2026-12-31T16:00:00Z'))[0].label).toBe('Tuesday 5 January')
    expect(startChoices(new Date('2027-01-05T15:00:00Z')).map((c) => c.start)).toEqual(['2027-01-11', '2027-01-18'])
  })
})
