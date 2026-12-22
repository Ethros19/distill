import { describe, it, expect } from 'vitest'
import { overviewToMarkdown, parseOverview } from '@/lib/overview'
import { buildOverviewPrompt, readableText } from '@/lib/llm/overview-prompt'

const input = (id: string, extra = {}) => ({ id, summary: `Summary ${id}`, type: 'observation', themes: [], urgency: 1, source: 'rss', ...extra })
const item = (market: string[], inside: string[] = []) => ({ title: 'T', what: 'W', why: 'Y', action: '', market, inside })

describe('parseOverview', () => {
  it('drops made-up sources, and anything left without a market source', () => {
    const text = JSON.stringify({
      bottom_line: 'B',
      items: [item(['m1', 'nope'], ['i1', 'm1']), item(['i1']), item([])],
      also: [{ text: 'A', market: ['m1'] }, { text: 'No source', market: [] }],
    })
    const overview = parseOverview(`Here it is: ${text}`, [input('m1')], [input('i1')])
    expect(overview.items).toEqual([item(['m1'], ['i1'])])
    expect(overview.also).toHaveLength(1)
    expect(overview.marketRead).toBe(1)
  })
})

describe('buildOverviewPrompt', () => {
  it('reads newsletters in full, without their links', () => {
    const content = `First story\n\nhttps://track.example/abc\n${'More detail. '.repeat(10)}Last story`
    const prompt = buildOverviewPrompt({ market: [input('m1', { source: 'email', content })], inside: [] })
    expect(prompt).toContain('Last story')
    expect(prompt).not.toContain('track.example')
    expect(readableText('a  b\u200b\n\n\nc')).toBe('a b\nc')
  })
})

it('renders Markdown and leaves out an empty next step', () => {
  const md = overviewToMarkdown({ bottomLine: 'B', items: [item(['m1'])], also: [], marketRead: 1 })
  expect(md).toContain('### 1. T')
  expect(md).not.toContain('Next step')
})
