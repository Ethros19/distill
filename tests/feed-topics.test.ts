import { describe, expect, it } from 'vitest'
import { countTopics, describeTopics, readFeedTopics, topicsOf, wantsStory } from '@/lib/feed-topics'

describe('topicsOf', () => {
  it('reads plain labels and labels with attributes, and drops empty ones', () => {
    expect(topicsOf({ categories: ['Tech', { _: ' Hotels &\n Resorts ', $: { domain: 'x' } }, '', { $: {} }, null] })).toEqual(['Tech', 'Hotels & Resorts'])
    expect(topicsOf({})).toEqual([])
  })
})

describe('wantsStory', () => {
  const only = { mode: 'only' as const, names: ['Technology', 'Business'] }
  const except = { mode: 'except' as const, names: ['partner content'] }
  it('takes everything when no topics are chosen', () => {
    expect(wantsStory(null, [])).toBe(true)
    expect(wantsStory(undefined, ['Politics'])).toBe(true)
  })
  it('takes only stories on a chosen topic, whatever the capitals', () => {
    expect(wantsStory(only, ['Politics', 'technology'])).toBe(true)
    expect(wantsStory(only, ['Politics'])).toBe(false)
    expect(wantsStory(only, [])).toBe(false)
  })
  it('leaves out only the chosen topics', () => {
    expect(wantsStory(except, ['Industry News', 'Partner Content'])).toBe(false)
    expect(wantsStory(except, ['Industry News'])).toBe(true)
    expect(wantsStory(except, [])).toBe(true)
  })
})

describe('countTopics', () => {
  it('counts stories, not labels, and merges capitals', () => {
    expect(countTopics([{ categories: ['AI', 'ai'] }, { categories: ['ai', 'Events'] }, {}])).toEqual([
      { name: 'ai', count: 2 },
      { name: 'Events', count: 1 },
    ])
  })
})

describe('readFeedTopics', () => {
  it('accepts a choice or none', () => {
    expect(readFeedTopics(null)).toBeNull()
    expect(readFeedTopics({ mode: 'only', names: [' Tech ', 'tech'] })).toEqual({ mode: 'only', names: ['tech'] })
  })
  it.each([[{ mode: 'only', names: [] }], [{ mode: 'some', names: ['a'] }], [{ mode: 'only', names: [1] }], [{ mode: 'only', names: ['  '] }], ['Tech'], [undefined], [{ mode: 'only', names: ['x'.repeat(101)] }]])('refuses %j', (value) => {
    expect(readFeedTopics(value)).toBeUndefined()
  })
})

it('says what is taken', () => {
  expect(describeTopics({ mode: 'only', names: ['Technology', 'Business'] })).toBe('Only Technology and Business')
  expect(describeTopics({ mode: 'except', names: ['partner content'] })).toBe('Everything except partner content')
})
