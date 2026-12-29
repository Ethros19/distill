import { describe, expect, it, vi } from 'vitest'
import { fitToRead } from '@/lib/reading-room'
import { buildOverviewPrompt } from '@/lib/llm/overview-prompt'
import type { SynthesisInput } from '@/lib/llm/types'

const item = (id: string, stream: string | undefined, chars: number): SynthesisInput => ({ id, stream, summary: 'x'.repeat(chars), type: 'observation', themes: [], urgency: 1, source: 'rss' })

describe('fitToRead', () => {
  it('leaves nothing out of a normal week', () => {
    const week = Array.from({ length: 400 }, (_, i) => item(`${i}`, i % 2 ? 'ai' : undefined, 350))
    expect(fitToRead(week)).toEqual(week)
  })

  it('shares the room between topics when there is too much', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const flood = Array.from({ length: 50 }, (_, i) => item(`ai${i}`, 'ai', 100))
    const read = fitToRead([...flood, item('law1', 'law', 100), item('law2', 'law', 100), item('none', undefined, 100)], 600)
    expect(read.map((i) => i.id)).toEqual(['ai0', 'ai1', 'ai2', 'law1', 'law2', 'none'])
  })

  it('passes over one that is too long for one that still fits', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(fitToRead([item('long', 'ai', 900), item('short', 'ai', 50)], 100).map((i) => i.id)).toEqual(['short'])
  })
})

it('reads a long newsletter to its end', () => {
  const content = `${'News. '.repeat(3500)}The last story.`
  expect(buildOverviewPrompt({ market: [{ ...item('a', undefined, 10), source: 'email', content }] })).toContain('The last story.')
})
