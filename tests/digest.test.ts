import { existsSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { FIRST_NAME, UNSUBSCRIBE, renderNewsletter, renderSignals, type DigestSignal, type NewsletterContent, type SignalsContent } from '@/lib/digest'
import { EmailDesignSchema, SOCIALS, readDesign } from '@/lib/email-design'

const periodStart = new Date('2026-03-17T09:00:00Z')
const periodEnd = new Date('2026-03-24T09:00:00Z')
const design = (patch: object = {}) => EmailDesignSchema.parse(patch)
const brand = { companyName: 'Acme & Co', logoUrl: 'https://distill.example/email-logo?v=1', base: 'https://distill.example' }

const darkMode: DigestSignal = {
  statement: 'Users want dark mode',
  reasoning: 'Asked for <b>twice</b>.',
  evidence: ['1', '2'],
  suggested_action: 'Add a toggle',
  themes: ['user_interface'],
  strength: 3,
  account_count: 2,
  arr_total: 165_000,
  impact_score: 12.5,
  related_work: [
    { kind: 'linear', title: 'ACME-1: Dark mode', url: 'https://linear.app/acme/issue/ACME-1' },
    { kind: 'document', title: 'Dark mode <plan>', url: 'https://docs.example/plan' },
  ],
  id: 'sig-1',
}
const slowLogin: DigestSignal = { statement: 'Login is slow', reasoning: 'Reports.', evidence: ['3'], suggested_action: '', themes: [], strength: 5 }
const signals: SignalsContent = {
  periodStart,
  periodEnd,
  inputCount: 10,
  overview: {
    bottomLine: 'A busy week.',
    items: [{ title: 'A rival raised prices', what: 'It did.', why: 'Dana asked about it.', action: 'Call Dana', market: ['m'], inside: ['c'] }],
    also: [{ text: 'A small fact.', market: ['m'] }],
    marketRead: 4,
  },
  signals: [slowLogin, darkMode],
}
const newsletter: NewsletterContent = {
  periodStart,
  periodEnd,
  newsletter: {
    headline: 'A week of price rises',
    intro: 'Hello.',
    items: [
      { title: 'Prices go up', what: 'It happened.', why: 'You may pay more.', market: ['m1', 'm2'] },
      { title: 'Second story', what: 'So did this.', why: 'Also useful.', market: [] },
    ],
    also: [{ text: 'A small fact.', market: [] }],
  },
  links: new Map([['m1', { url: 'https://news.example/a_(b)?x=1&y=2', label: 'news.example' }]]),
}

describe('renderSignals', () => {
  it('holds the overview and every signal by default, most important first', () => {
    const html = renderSignals(signals, design(), brand)
    for (const text of ['Mar 17', 'Mar 24, 2026', 'Internal only', 'A busy week.', 'Dana asked', 'Call Dana', 'A small fact.', '2 signals from 10 inputs', '2 accounts · $165K ARR', 'Add a toggle', 'ACME-1', 'user interface', 'Acme &amp; Co', UNSUBSCRIBE]) {
      expect(html).toContain(text)
    }
    expect(html.indexOf('Users want dark mode')).toBeLessThan(html.indexOf('Login is slow'))
  })

  it('escapes what the AI and customers wrote', () => {
    expect(renderSignals(signals, design(), brand)).toContain('&lt;b&gt;twice&lt;/b&gt;')
  })

  it.each([
    ['overview', { overview: false }, 'A busy week.'],
    ['nextSteps', { nextSteps: false }, 'Call Dana'],
    ['also', { also: false }, 'A small fact.'],
    ['reasoning', { reasoning: false }, 'Reports.'],
    ['accounts', { accounts: false }, 'ARR'],
    ['actions', { actions: false }, 'Add a toggle'],
    ['work', { work: false }, 'ACME-1'],
    ['themes', { themes: false }, 'user interface'],
    ['no signals', { limit: null }, 'Users want dark mode'],
    ['the top one', { limit: 1 }, 'Login is slow'],
  ])('leaves out %s when it is off', (_name, patch, text) => {
    expect(renderSignals(signals, design(), brand)).toContain(text)
    expect(renderSignals(signals, design({ signals: patch }), brand)).not.toContain(text)
  })

  it('links to Distill, each signal, the news and work already done', () => {
    const [story] = signals.overview!.items
    const html = renderSignals(
      {
        ...signals,
        overview: { ...signals.overview!, items: [{ ...story, documents: ['d1', 'gone'] }] },
        links: new Map([['m', { url: 'https://news.example/a', label: 'news.example' }]]),
        documents: new Map([['d1', { kind: 'document', title: 'Price answer', url: 'https://docs.example/price' }]]),
      },
      design(),
      { ...brand, companyName: 'Acme - Event Finance' },
    )
    for (const text of [
      'href="https://distill.example/dashboard" style="color:#6b3800;font-weight:bold;text-decoration:underline;">Log in to Distill</a></p>',
      'href="https://distill.example/dashboard/signals/sig-1"',
      'href="https://news.example/a"',
      'href="https://linear.app/acme/issue/ACME-1"',
      'href="https://docs.example/plan"',
      'Dark mode &lt;plan&gt;',
      'href="https://docs.example/price"',
      'Read all this and more on <a',
      '>Acme Distill</a>',
    ]) expect(html).toContain(text)
    expect(html.match(/Already written:/g)).toHaveLength(2)
  })

  it('shows no next step where the AI wrote that there is none', () => {
    const [story] = signals.overview!.items
    expect(renderSignals({ ...signals, overview: { ...signals.overview!, items: [{ ...story, action: '(none)' }] } }, design(), brand)).not.toContain('Next step')
  })

  it('works without an overview', () => {
    expect(renderSignals({ ...signals, overview: null }, design(), brand)).toContain('Login is slow')
  })
})

describe('renderNewsletter', () => {
  it('leads to the web page with a line for each story, and leaves the stories there', () => {
    const address = 'https://acme.example/news/prices'
    const html = renderNewsletter({ ...newsletter, address }, design(), brand)
    for (const text of [`href="${address}"`, `href="${address}#story-prices-go-up"`, `href="${address}#story-second-story"`, `href="${address}#also"`, 'Prices go up', 'Second story']) expect(html).toContain(text)
    for (const text of ['It happened.', 'You may pay more.', 'A small fact.', 'news.example']) expect(html).not.toContain(text)
    // Without a page it has everything
    expect(renderNewsletter({ ...newsletter, address: null }, design(), brand)).toContain('It happened.')
  })

  it('shows a face beside a personal take, and nothing in its place without one', () => {
    const take = { title: "Bo's take", text: 'Mine.', name: 'Bo <Li>' }
    const html = renderNewsletter({ ...newsletter, take: { ...take, photo: 'https://d.example/headshot/x' } }, design(), brand)
    expect(html).toMatch(/<img src="https:\/\/d\.example\/headshot\/x" alt="" width="64" height="64"/)
    expect(html).toContain('Bo &lt;Li&gt;')
    expect(renderNewsletter({ ...newsletter, take }, design(), brand)).not.toContain('width="64"')
  })

  it("leaves room for each reader's first name in a personal take", () => {
    expect(renderNewsletter({ ...newsletter, take: { title: 'Our take', text: 'Hi {first name}, thanks.' } }, design(), brand)).toContain(`Hi ${FIRST_NAME}, thanks.`)
  })

  it('links published sources only, and never mentions signals', () => {
    const html = renderNewsletter(newsletter, design(), brand)
    expect(html.match(/Source:/g)).toHaveLength(1)
    expect(html).toContain('href="https://news.example/a_(b)?x=1&amp;y=2"')
    expect(html).toContain(brand.logoUrl)
    expect(html).not.toMatch(/signal|internal|Distill/)
  })

  it.each([
    ['Hello! This week we look at prices.', 'This week we look at prices.'],
    ['Hi there, this week is short.', 'This week is short.'],
    ['Prices rose. Hello again!', 'Prices rose. Hello again!'],
    ['Hiring slowed, and prices rose.', 'Hiring slowed, and prices rose.'],
    ['Hello.', 'Hello.'],
  ])('greets by name once: %s', (intro, rest) => {
    const html = renderNewsletter({ ...newsletter, newsletter: { ...newsletter.newsletter, intro } }, design(), brand)
    expect(html).toContain(`>Hello ${FIRST_NAME}! ${rest}</p>`)
  })

  it.each([
    ['Prices **rose**.', /! Prices <strong>rose<\/strong>\.<\/p>/],
    ['- one\n- two', /!<\/p><ul [^>]*><li [^>]*>one/],
    ['```\ncode\n```', /!<\/p><pre /],
    ['', /!<\/p>/],
  ])('greets before an opening with formatting: %s', (intro, shown) => {
    const html = renderNewsletter({ ...newsletter, newsletter: { ...newsletter.newsletter, intro } }, design(), brand)
    expect(html.slice(html.indexOf(`>Hello ${FIRST_NAME}`))).toMatch(new RegExp(`^>Hello [^!]*${shown.source}`))
  })

  it('adds what the company typed, safely', () => {
    const html = renderNewsletter(
      newsletter,
      design({
        look: { color: '#ffee00', font: 'serif', logo: false },
        newsletter: { name: 'The Acme Weekly', welcome: 'Hi <all>\n\nSecond', closing: 'Bye', buttonLabel: 'Book', buttonUrl: 'acme.example/demo', socials: { linkedin: 'linkedin.com/company/acme' }, address: '1 Main St\nLondon', footer: 'Thanks <3' },
      }),
      brand,
    )
    for (const text of ['The Acme Weekly', 'Hi &lt;all&gt;', 'Second', 'Bye', 'https://acme.example/demo', 'https://linkedin.com/company/acme', '1 Main St<br>London', 'Thanks &lt;3', 'src="https://distill.example/email/linkedin.png" alt="LinkedIn"', 'Georgia']) {
      expect(html).toContain(text)
    }
    expect(html).not.toContain('email-logo')
    expect(html).not.toContain('instagram.png')
    // Yellow can't be read as text on white, or under white text
    expect(html).not.toMatch(/[^-]color:#ffee00/)
    expect(html).toContain('background:#ffee00')
    expect(html).toContain('background:#141414;color:#ffffff')
  })

  it('puts a line between the opening message and the introduction, and each story in its own panel', () => {
    const plain = renderNewsletter(newsletter, design(), brand)
    const html = renderNewsletter(newsletter, design({ newsletter: { welcome: 'Every week' } }), brand)
    const between = html.slice(html.indexOf('Every week'), html.indexOf('Hello.'))
    expect(between).toContain('border-top:1px solid')
    expect(plain.slice(0, plain.indexOf('Hello.'))).not.toContain('border-top:1px solid')
    expect(plain.match(/class="panel"/g)).toHaveLength(3)
  })

  it('says how the company helps on that story only, unless it is turned off', () => {
    const [first, second] = newsletter.newsletter.items
    const helped = { ...newsletter, newsletter: { ...newsletter.newsletter, items: [{ ...first, help: 'We draft <b>quotes</b>.' }, second] } }
    const html = renderNewsletter(helped, design(), brand)
    expect(html.match(/How we help/g)).toHaveLength(1)
    expect(html).toContain('We draft &lt;b&gt;quotes&lt;/b&gt;.')
    expect(renderNewsletter(helped, design({ newsletter: { help: false } }), brand)).not.toContain('How we help')
    expect(html).not.toContain('See how it works')
    const linked = renderNewsletter({ ...helped, extras: [{ page: 'https://acme.example/q?a=1&b=2' }, { page: 'https://acme.example/unused' }] }, design(), brand)
    expect(linked.match(/See how it works/g)).toHaveLength(1)
    expect(linked).toContain('href="https://acme.example/q?a=1&amp;b=2"')
  })

  it.each(['drawn', 'photo'] as const)('puts each picture inside its own story: a %s one under the heading, the product under how we help', (kind) => {
    const [first, second] = newsletter.newsletter.items
    const content = { ...newsletter, newsletter: { ...newsletter.newsletter, items: [first, { ...second, help: 'We help.' }] } }
    const html = renderNewsletter({ ...content, extras: [{ picture: { kind, src: 'https://d.example/a.png', alt: 'A "b"' } }, { page: 'https://acme.example/q', picture: { kind: 'product', src: 'https://d.example/p', alt: 'Quotes' } }] }, design(), brand)
    const [, one, two] = html.split('class="panel"')
    expect(one).toMatch(/<\/h2><img src="https:\/\/d.example\/a.png" alt="A &quot;b&quot;" width="544"/)
    expect(two.indexOf('We help.')).toBeLessThan(two.indexOf('<a href="https://acme.example/q" style="text-decoration:none;"><img src="https://d.example/p"'))
    expect(two).toContain('d.example/p')
    expect(one).not.toContain('d.example/p')
  })

  it('leaves out what is turned off, and a button without a link', () => {
    const html = renderNewsletter(newsletter, design({ newsletter: { stories: 1, why: false, sources: false, also: false, buttonLabel: 'Book' } }), brand)
    expect(html).not.toMatch(/Second story|Why it matters|Source:|A small fact|Book/)
  })
})

describe('email design', () => {
  it('has a picture for every social link', () => {
    for (const { key } of SOCIALS) expect(existsSync(`public/email/${key}.png`), key).toBe(true)
  })
  it.each(['javascript:alert(1)', 'not a link', 'https://'])('refuses %s as a link', (buttonUrl) => {
    expect(EmailDesignSchema.safeParse({ newsletter: { buttonUrl } }).success).toBe(false)
  })
  it('refuses a colour that could carry other styles', () => {
    expect(EmailDesignSchema.safeParse({ look: { color: 'red;background:url(x)' } }).success).toBe(false)
  })
  it('falls back to defaults for missing or broken settings', () => {
    const error = console.error
    console.error = () => {}
    for (const saved of [undefined, 'nope', '{"look":{"color":"bad"}}']) expect(readDesign(saved)).toEqual(design())
    console.error = error
    expect(readDesign('{"look":{"font":"serif"}}').look).toMatchObject({ font: 'serif', logo: true })
  })
  it('gives the same result when saved settings are read again', () => {
    const once = design({ newsletter: { buttonUrl: 'acme.example' } })
    expect(design(once)).toEqual(once)
  })
})
