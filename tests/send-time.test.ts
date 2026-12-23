import { describe, expect, it } from 'vitest'
import { isSendHour, nextSend, sendLabel } from '@/lib/send-time'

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
