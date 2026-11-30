import { describe, it, expect } from 'vitest'
import {
  MAX_HTML_LENGTH,
  decodeEntities,
  emailBodyText,
  htmlToText,
  isAttachedEmail,
  parseAttachedEmail,
} from '@/lib/forwarded-email'

describe('htmlToText', () => {
  it('keeps text and links, turns blocks into lines, and drops styles and tags', () => {
    const html =
      '<html><head><title>x</title><style>.a{color:red}</style></head><body>' +
      '<div>Hello&nbsp;there</div><p>Read <a href="https://example.com/a?x=1&amp;y=2">the post</a></p>' +
      '<br/><script>alert(1)</script></body></html>'
    expect(htmlToText(html)).toBe('Hello there\nRead the post <https://example.com/a?x=1&y=2>')
  })

  it('returns nothing for an empty wrapper', () => {
    expect(htmlToText('<!DOCTYPE html><html><head><title></title></head><body><div><br></div></body></html>')).toBe('')
  })

  it('handles comments, upper-case tags, single-quoted and unquoted links, and a <header> in the body', () => {
    const html =
      '<HTML><BODY><!-- a > b --><header>Top</header><P>One</P>' +
      "<a href='https://example.com/q'>q</a> <a href=https://example.com/u>u</a></BODY></HTML>"
    expect(htmlToText(html)).toBe('TopOne\nq <https://example.com/q> u <https://example.com/u>')
  })

  it('drops everything after a script that never closes, and keeps the body when <head> never closes', () => {
    expect(htmlToText('<p>Shown</p><script>var a = "<p>hidden</p>"')).toBe('Shown')
    expect(htmlToText('<head><title>t</title><body><p>Body</p></body>')).toBe('Body')
  })

  it('runs in linear time on hostile markup', () => {
    const cases = [
      ' '.repeat(200_000) + '\n',
      '<script>'.repeat(50_000),
      '<a href="x">'.repeat(30_000),
      '<a '.repeat(50_000),
      '<'.repeat(200_000),
      `<p>${'&amp;'.repeat(50_000)}</p>`,
    ]
    for (const html of cases) {
      const start = performance.now()
      htmlToText(html)
      expect(performance.now() - start).toBeLessThan(500)
    }
  })

  it('reads at most MAX_HTML_LENGTH characters', () => {
    const html = `<p>${'a'.repeat(MAX_HTML_LENGTH)}</p><p>tail</p>`
    expect(htmlToText(html)).not.toContain('tail')
  })
})

describe('decodeEntities', () => {
  it('decodes each entity once, so an escaped entity stays escaped', () => {
    expect(decodeEntities('&amp;lt;b&amp;gt; &lt;i&gt; &quot;x&quot; &#39;y&apos; &#8217; &#x2014; &copy; &#0;')).toBe(
      '&lt;b&gt; <i> "x" \'y\' \u2019 \u2014 &copy; &#0;',
    )
  })
})

describe('emailBodyText', () => {
  it('prefers the text part and falls back to HTML', () => {
    expect(emailBodyText({ text: 'plain', html: '<p>html</p>' })).toBe('plain')
    expect(emailBodyText({ text: '  ', html: '<p>html</p>' })).toBe('html')
    expect(emailBodyText({})).toBe('')
  })
})

describe('isAttachedEmail', () => {
  it('spots attached emails by type or name', () => {
    expect(isAttachedEmail({ content_type: 'message/rfc822' })).toBe(true)
    expect(isAttachedEmail({ content_type: 'Message/RFC822; name="a.eml"' })).toBe(true)
    expect(isAttachedEmail({ content_type: 'application/octet-stream', filename: 'Post.eml' })).toBe(true)
    expect(isAttachedEmail({ content_type: 'image/png', filename: 'photo.png' })).toBe(false)
  })
})

describe('parseAttachedEmail', () => {
  it('reads the sender, subject and body of an .eml', async () => {
    const eml = [
      'From: "Jane Doe via LinkedIn" <newsletters-noreply@linkedin.com>',
      'Subject: =?UTF-8?Q?Budgets_are_broken?=',
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="b"',
      '',
      '--b',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>My network hates spreadsheets.</p>',
      '--b--',
      '',
    ].join('\r\n')
    expect(await parseAttachedEmail(eml)).toEqual({
      from: 'Jane Doe via LinkedIn <newsletters-noreply@linkedin.com>',
      subject: 'Budgets are broken',
      body: 'My network hates spreadsheets.',
    })
  })

  it('returns null for an empty message', async () => {
    expect(await parseAttachedEmail('From: a@example.com\r\n\r\n')).toBeNull()
  })
})
