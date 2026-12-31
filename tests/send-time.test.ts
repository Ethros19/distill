import { describe, expect, it } from 'vitest'
import { closeSend, closeUsual, isSendHour, nextSend, sendLabel } from '@/lib/send-time'

const next = (now: string) => nextSend(new Date(now))?.toISOString() ?? null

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
  const usual = (time: string, weekly: string | null = null, now = '2027-01-01T00:00:00Z') => closeUsual(new Date(time), weekly, new Date(now))?.toISOString() ?? null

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
