import { describe, expect, it } from 'vitest'
import { hasBearer } from '@/lib/cron-auth'
import { contains } from '@/lib/like'
import { narrativeHtml } from '@/lib/narrative-html'

describe('narrativeHtml', () => {
  it('formats headings, bold and paragraphs', () => {
    expect(narrativeHtml('### Market\n\n**Big** news\n\nMore')).toBe('<h3>Market</h3><p><strong>Big</strong> news</p><p>More')
  })
  it('shows HTML in the text instead of running it', () => {
    const html = narrativeHtml('Hi <img src=x onerror="alert(1)"> <script>x</script>')
    expect(html).not.toMatch(/<(img|script)/)
    expect(html).toContain('&lt;img')
  })
})

describe('contains', () => {
  it('treats % and _ as ordinary characters', () => {
    expect(contains('50%_a\\b')).toBe('%50\\%\\_a\\\\b%')
  })
})

describe('hasBearer', () => {
  const req = (authorization?: string) => new Request('http://x', { headers: authorization ? { authorization } : {} })
  it('accepts only the exact secret', () => {
    expect(hasBearer(req('Bearer s3cret'), 's3cret')).toBe(true)
    expect(hasBearer(req('Bearer s3creT'), 's3cret')).toBe(false)
    expect(hasBearer(req(), 's3cret')).toBe(false)
  })
  it('refuses everything when no secret is set', () => {
    expect(hasBearer(req('Bearer undefined'), undefined)).toBe(false)
  })
})
