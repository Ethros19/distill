import { describe, expect, it } from 'vitest'
import { EmailDesignSchema } from '@/lib/email-design'
import { buildInvite, type Invite } from '@/lib/invite'

const build = (patch: Partial<Invite> = {}, look: object = {}) =>
  buildInvite(
    { to: 'sam+a@acme.example', name: 'Sam Reader', role: 'user', invitedBy: 'Ana Lima', company: 'Acme', signals: false, origin: 'https://distill.example', ...patch },
    EmailDesignSchema.parse({ look }),
    { companyName: 'Acme', base: 'https://distill.example', logoUrl: null },
  )

describe('the invite', () => {
  it('says who added them, and signs them in with their own address', () => {
    const { subject, html, text } = build()
    expect(subject).toBe('Ana Lima added you to Acme on Distill')
    for (const part of [html, text]) {
      expect(part).toContain('Hello Sam,')
      expect(part).toContain('https://distill.example/login?email=sam%2Ba%40acme.example')
      expect(part).toContain('send you a code each time you sign in')
    }
  })

  it('explains what each role can do, and nothing it can not', () => {
    const has = (role: Invite['role']) => ['Ask in Chat', 'Review the newsletter', 'Add people', 'nothing to sign in to'].map((step) => build({ role }).text.includes(step))
    expect(has('user')).toEqual([true, false, false, false])
    expect(has('contentAdmin')).toEqual([true, true, false, false])
    expect(has('accountAdmin')).toEqual([true, true, true, false])
    expect(has('emailOnly')).toEqual([false, false, false, true])
  })

  it('gives someone who only gets the email a way to stop it, and no sign-in link', () => {
    const { subject, html, text } = build({ role: 'emailOnly', signals: true, unsubscribe: 'https://distill.example/unsubscribe?id=1&edition=signals' })
    expect(subject).toBe('Ana Lima added you to the weekly Signals email from Acme')
    expect(html).toContain('href="https://distill.example/unsubscribe?id=1&amp;edition=signals"')
    expect(html + text).not.toContain('/login')
  })

  it('mentions Signals only to people who get it', () => {
    expect(build({ signals: true }).text).toContain("don't forward it")
    expect(build().text).not.toContain('Signals email')
  })

  it('keeps names as text, and out of the subject line breaks', () => {
    const { subject, html } = build({ invitedBy: 'Ana\r\nBcc: x@y.example', name: '<b>Sam</b>' })
    expect(subject).not.toMatch(/[\r\n]/)
    expect(html).toContain('Hello &lt;b&gt;Sam&lt;/b&gt;,')
    expect(build({ name: 'sam@acme.example' }).text).toMatch(/^Hello,/)
  })
})
