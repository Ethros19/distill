import { describe, it, expect } from 'vitest'
import { emailBodyText, htmlToText, isAttachedEmail, parseAttachedEmail } from '@/lib/forwarded-email'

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
