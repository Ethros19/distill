import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))

import { FIRST_NAME, ISSUE, UNSUBSCRIBE, renderNewsletter, type NewsletterContent } from '@/lib/digest'
import { EmailDesignSchema } from '@/lib/email-design'
import { asNewsletter } from '@/lib/article-store'
import { inTones, printWhole } from '@/lib/paper/pictures'
import { printed, toned } from '@/lib/print-response'
import type { TopicIssue } from '@/lib/topic-issue'

const id = 'a'.repeat(32)
const issue: TopicIssue = { headline: 'Why not <build> it?', preview: '', intro: 'Hello! A question we hear.', story: '## The first day\n\nShe [built](https://news.example/a) it.\n\n## The year after\n\nIt came late.', nearby: `## Closer to home\n\n![A dancer](/product-picture/${id})`, moment: '', links: '', signoff: 'Thanks!', topic: 'T', questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: 's' }
const day = new Date('2027-01-05T12:00:00Z')
const html = (patch: Partial<NewsletterContent> = {}, set: object = {}, look: object = { color: '#d6fd28' }) =>
  renderNewsletter(
    { newsletter: asNewsletter(issue), periodStart: day, periodEnd: day, links: new Map(), series: { name: 'Money', color: '#ffcc00', icon: 'https://d.example/icon' }, picture: { kind: 'photo', src: `https://d.example/product-picture/${id}`, alt: 'A "desk"' }, ...patch },
    EmailDesignSchema.parse({ look, newsletter: { style: 'newspaper', name: 'The Weekly', welcome: 'News for planners.', buttonLabel: 'Go', buttonUrl: 'https://acme.example', closing: 'Bye.', ...set } }),
    { companyName: 'Acme', base: 'https://d.example' },
  )
const inOrder = (page: string, texts: string[]) => texts.map((text) => page.indexOf(text)).every((at, i, all) => at > (all[i - 1] ?? -1))

/** A mail app asking for a picture */
const asked = (query = '') => new Request(`https://d.example/picture${query}`)

describe('a newsletter that looks like a newspaper', () => {
  it('is only for those who choose it', () => {
    expect(EmailDesignSchema.parse({}).newsletter.style).toBe('modern')
    expect(html({}, { style: 'modern' })).not.toContain('class="mast"')
  })

  it('has everything that the modern one has, in the same order', () => {
    const page = html({ take: { title: 'My take', text: 'I **like** it.', name: 'Ana Li', photo: 'https://d.example/headshot/x' } })
    expect(inOrder(page, ['>The Weekly</div>', 'News for planners.', 'Money</td>', 'Why not &lt;build&gt; it?', `Hello ${FIRST_NAME}!`, 'The first day', 'The year after', 'My take', 'Ana Li', 'Closer to home', 'Thanks!', 'https://acme.example', 'Bye.', UNSUBSCRIBE])).toBe(true)
    expect(page).toContain('href="https://news.example/a"')
    expect(page).not.toContain('<build>')
    // The greeting that was written into the text doesn't come after the reader's own
    expect(page).not.toContain('Hello! A')
    // The opening starts with a large letter
    expect(page).toMatch(/float:left[^>]*>A<\/span> question we hear\./)
  })

  it('has the formatting of the opening, with a large letter only where it starts with plain words', () => {
    const opening = (intro: string) => html({ newsletter: asNewsletter({ ...issue, intro }) })
    expect(opening('A **bold** [link](https://news.example/z).\n\nMore.\n\n- one')).toMatch(/float:left[^>]*>A<\/span> <strong>bold<\/strong> <a href="https:\/\/news.example\/z"[\s\S]*<li [^>]*>one<\/li>/)
    for (const intro of ['**Bold** start.', '- one', 'Short.\n\n- one', '```\ncode\n```', '“Quoted” start.', '']) expect(opening(intro)).not.toContain('float:left')
  })

  it('starts the next paragraph under the large letter', () => {
    const page = html({ newsletter: asNewsletter({ ...issue, intro: 'A short line.\n\nThe next one.\n\nThe last.' }) })
    expect(page).toMatch(/<p style="clear:both;[^>]*>The next one/)
    expect(page.match(/<p style="clear:both/g)).toHaveLength(1)
  })

  it('leads to the web page with a line for each part', () => {
    const address = 'https://www.acme.example/news/why-not'
    const page = html({ address, take: { title: 'My take', text: 'I like it.' } })
    expect(inOrder(page, ['Read it on acme.example', 'In this issue', `${address}#story-the-first-day`, `${address}#story-the-year-after`, `${address}#take`, 'Closer to home', `${address}#story-closer-to-home`, 'Thanks!'])).toBe(true)
    for (const text of ['It came late', 'I like it']) expect(page).not.toContain(text)
  })

  it('keeps what comes after the story when it leads to the web page, with its pictures', () => {
    const address = 'https://www.acme.example/news/why-not'
    const photo = (n: string) => `/product-picture/${n.repeat(32)}`
    const nearby = `## Closer to home\n\n![A hall](${photo('b')})\n\nA venue [tried](https://news.example/v) it.\n\nThen it broke.\n\n## Before you build\n\nAsk first.`
    const page = html({ address, newsletter: asNewsletter({ ...issue, nearby, moment: `## A play\n\n![A dancer](${photo('c')})\n\nWe went.\n\nIt was long.`, links: '## Worth a click\n\n- [Roses](https://news.example/r)' }) })
    expect(inOrder(page, ['In this issue', `${address}#story-before-you-build`, '>Closer to home</h2>', `<a href="${address}#story-closer-to-home"`, `https://d.example${photo('b')}/tones`, 'https://news.example/v', 'Read the rest', '>A play</h2>', `https://d.example${photo('c')}/tones`, 'It was long.', '>Worth a click</h2>', 'https://news.example/r', 'Thanks!'])).toBe(true)
    // The rest of a second story is on the web page, and a part is in the list or below it, never both
    for (const text of ['Then it broke.', 'Ask first.']) expect(page).not.toContain(text)
    expect(page.match(/Closer to home/g)).toHaveLength(1)
  })

  it('prints pictures in dots, but not a screen of the product', () => {
    const page = html({ take: { title: 'My take', text: 'x', photo: 'https://d.example/headshot/x' } })
    expect([...page.matchAll(/src="([^"]+)"/g)].map(([, src]) => src)).toEqual(['https://d.example/icon', `https://d.example/product-picture/${id}/tones`, 'https://d.example/headshot/x/print', `https://d.example/product-picture/${id}/tones`])
    const story = { title: 'One', what: 'W', why: 'Y', help: 'H', market: [] }
    const survey = html({ newsletter: { headline: 'H', intro: 'I', items: [story], also: [{ text: 'A fact.', market: [] }] }, extras: [{ page: 'https://acme.example/p', picture: { kind: 'product', src: 'https://d.example/screen', alt: 's' } }] })
    expect(survey).toContain('src="https://d.example/screen"')
    for (const text of ['Why it matters:', 'How we help:', 'See how it works', 'Also worth knowing', 'A fact.']) expect(survey).toContain(text)
  })

  it('has its pictures in colour for those who choose that', () => {
    const page = html({ take: { title: 'My take', text: 'x', photo: 'https://d.example/headshot/x' } }, { pictureInk: 'color' })
    expect([...page.matchAll(/src="([^"]+)"/g)].map(([, src]) => src)).toEqual(['https://d.example/icon', `https://d.example/product-picture/${id}`, 'https://d.example/headshot/x', `https://d.example/product-picture/${id}`])
  })

  it('sets the text in the plain font and the headlines in the other, as chosen', () => {
    const page = html({}, {}, {})
    expect(page).toMatch(/<h1[^>]*Georgia/)
    expect(page).toMatch(/class="mast"[^>]*Georgia/)
    expect([...page.matchAll(/<(?:p|li|td valign="middle")[^>]*font:[^>]*>/g)].filter(([tag]) => tag.includes('Georgia')).map(([tag]) => tag)).toEqual([expect.stringContaining('bold 18px')])
    const mixed = html({}, {}, { font: 'verdana', headlineFont: 'palatino' })
    expect(mixed).toMatch(/<h1[^>]*Palatino/)
    expect(mixed).toMatch(/<p [^>]*Verdana/)
    expect(mixed).not.toMatch(/px\/[\d.]+ Georgia/)
  })

  it("has the company's colour where the company comes up, and nowhere else", () => {
    const volt = (page: string) => [...page.matchAll(/<(\w+)[^>]*background:#d6fd28[^>]*>([^<]*)/g)].map(([, tag, words]) => `${tag} ${words}`.trim())
    const address = 'https://www.acme.example/news/why-not'
    const named = { newsletter: asNewsletter({ ...issue, intro: 'Why Acme? Acmes and Acme.' }), address }
    expect(volt(html(named, { welcome: 'Acme brings you news.' }))).toEqual(['span Acme', 'span Acme', 'a Read it on acme.example', 'div'])
    // Once in a take, and never inside a link
    expect(volt(html({ take: { title: 'Acme and us', text: '[Acme](https://acme.example) is Acme, so Acme.' } }))).toEqual(['span Acme', 'div'])
    expect(volt(html({}, { closing: '', buttonLabel: '' }))).toEqual([])
  })

  it('finds any name, and only as a word of its own', () => {
    const marked = (companyName: string, intro: string) => {
      const page = renderNewsletter({ newsletter: asNewsletter({ ...issue, intro }), periodStart: day, periodEnd: day, links: new Map() }, EmailDesignSchema.parse({ look: { color: '#d6fd28' }, newsletter: { style: 'newspaper' } }), { companyName, base: 'https://d.example' })
      return page.match(/<span style="[^"]*background:#d6fd28[^>]*>[^<]*<\/span>[^<]{0,6}/)?.[0].replace(/<[^>]*>/g, '|')
    }
    expect(marked('A+B (Co.)', 'We like A+B (Co.) here.')).toBe('|A+B (Co.)| here.')
    expect(marked('R&D', 'With R&D now.')).toBe('|R&amp;D| now.')
    expect(marked('amp', 'This & that amp.')).toBe('|amp|.')
    expect(marked('Éa', 'In Éab, Éa.')).toBe('|Éa|.')
    expect(marked('$&', 'Costs $& more.')).toBe('|$&amp;| more.')
  })

  it('can be read on a dark colour too', () => {
    const page = html({ address: 'https://acme.example/x' }, {}, { color: '#112233' })
    expect(page).toMatch(/background:#112233;color:#ffffff[^>]*>Read it on/)
    expect(page).toMatch(/background:#fbf8ef;color:#1b1a17[^>]*>Go</)
  })

  it('is printed on the background that was chosen, with its pictures', () => {
    const take = { title: 'My take', text: `x\n\n![A hall](/product-picture/${'b'.repeat(32)})`, photo: 'https://d.example/headshot/x' }
    const cool = html({ take }, {}, { background: 'cool' })
    expect(cool).toContain('<body style="margin:0;padding:0;background:#dfe4eb;')
    expect(cool).toContain('bgcolor="#f5f7fa"')
    expect(cool).not.toMatch(/#fbf8ef|#e9e4d6/)
    const prints = [...cool.matchAll(/src="([^"]+\/(?:tones|print)[^"]*)"/g)].map(([, src]) => src)
    expect(prints).toHaveLength(4)
    for (const src of prints) expect(src).toMatch(/\/(tones|print)\?paper=cool$/)
    expect(html({ take }, {}, { background: 'white' })).toContain('bgcolor="#ffffff"')
  })

  it('is laid out for a phone, with columns only where the screen is wide', () => {
    const page = html()
    expect(page).toContain('@media (min-width: 621px)')
    expect(page).not.toContain('max-width: 6')
    expect(page.match(/class="col[^"]*"/g)).toHaveLength(2)
    expect([...page.matchAll(/<td class="col[^>]*>/g)].every(([tag]) => tag.includes('display:block'))).toBe(true)
  })

  it('has its number under the name, next to who it is from', () => {
    expect(html()).toMatch(new RegExp(`<td valign="middle"[^>]*>${ISSUE}</td><td align="right"[^>]*>Acme</td></tr>`))
    expect(html({}, { style: 'modern' })).toContain(`>${ISSUE} | Acme</span>`)
  })

  it('fits a name of any length', () => {
    const size = (name: string) => Number(/class="mast"[^>]*font:bold (\d+)px/.exec(html({}, { name }))![1])
    expect(size('Distilled')).toBe(50)
    expect(size('The Quarterly Planner')).toBeLessThan(31)
    expect(html({}, { name: 'A name that is much too long for one line' })).not.toMatch(/class="mast"[^>]*nowrap/)
  })
})

describe('a picture in dots', () => {
  const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#808080' } }).png().toBuffer()

  it('keeps its shape, and has only ink and paper in it', async () => {
    const { data, info } = await sharp(await printWhole(await photo(600, 200))).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([1288, 429])
    const colours = new Set<string>()
    for (let at = 0; at < data.length; at += 3) colours.add(data.subarray(at, at + 3).toString('hex'))
    expect([...colours].every((c) => ['1b1a17', 'fbf8ef'].includes(c))).toBe(true)
  })

  it('can have smooth tones in place of dots, so that words stay sharp', async () => {
    const bars = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#fff"/><rect width="100" height="100" fill="#000"/><rect x="100" width="100" height="100" fill="#808080"/></svg>')
    const { data, info } = await sharp(await inTones(bars)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([300, 100])
    const at = (x: number) => data.subarray((50 * 300 + x) * 3, (50 * 300 + x) * 3 + 3).toString('hex')
    expect([at(50), at(250)]).toEqual(['1b1a17', 'fbf8ef'])
    // One even grey, where dots would be black beside cream
    expect(new Set([120, 130, 141, 152, 163].map(at)).size).toBe(1)
    expect(at(150)).not.toBe(at(50))
  })

  it('is on the paper that its address names, and on cream for any other', async () => {
    const halves = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#fff"/><rect width="150" height="100" fill="#000"/></svg>')
    const coloursOf = async (answer: Response) => {
      const { data } = await sharp(Buffer.from(await answer.arrayBuffer())).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      return new Set(Array.from({ length: data.length / 3 }, (_, i) => data.subarray(i * 3, i * 3 + 3).toString('hex')))
    }
    for (const [query, paper] of [['', 'fbf8ef'], ['?paper=cool', 'f5f7fa'], ['?paper=white', 'ffffff'], ['?paper=toString', 'fbf8ef']]) {
      for (const print of [printed, toned]) expect(await coloursOf(await print(halves, asked(query)))).toContain(paper)
    }
  })

  it('never grows without end', async () => {
    const { height } = await sharp(await printWhole(await photo(20, 4000))).metadata()
    expect(height).toBe(2576)
  })

  it('answers that there is none for a file that is broken', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await printed(Buffer.from('no picture'), asked())).status).toBe(404)
    const good = await printed(await photo(300, 300), asked())
    expect([good.status, good.headers.get('content-type')]).toEqual([200, 'image/png'])
  })
})
