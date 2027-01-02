import { formatted, pictured } from './formatted'
import type { LLMSignal } from '@/lib/llm/types'
import { formatRevenue } from '@/lib/revenue'
import { FONTS, SOCIALS, headlineFont, type EmailDesign } from './email-design'
import type { ExistingWork } from './existing-work'
import { paperKit, paperPage } from './newspaper'
import { realStep, type Newsletter, type Overview } from './overview'
import { brightness, textOn } from './text-on'
import type { SeriesMark } from './series'
import type { StoryExtras, StoryPicture } from './story-pictures'
import { ALSO_ID, TAKE_ID, blocksOf, headedParts, isTopicWeek, partIds } from './topic-issue'

/**
 * The weekly emails as HTML. Styles are inline and the layout is a table,
 * because Outlook and Gmail ignore most of anything else.
 */

/**
 * A signal as rendered in the email. Account fields are present only when
 * known accounts sit behind the signal's evidence (see lib/account-impact.ts).
 */
export type DigestSignal = LLMSignal & {
  account_count?: number
  arr_total?: number
  impact_score?: number | null
  /** Work already in hand */
  related_work?: ExistingWork[]
  /** For the link to its page */
  id?: string
}

export interface SignalsContent {
  periodStart: Date
  periodEnd: Date
  inputCount: number
  overview: Overview | null
  signals: DigestSignal[]
  /** Input id to its public page, for the news in the overview */
  links?: NewsletterContent['links']
  /** The documents that next steps in the overview use, by id */
  documents?: Map<string, ExistingWork>
}

export interface NewsletterContent {
  periodStart: Date
  periodEnd: Date
  newsletter: Newsletter
  /** A title of its own, shown in place of the newsletter's name */
  label?: string
  /** Input id to its public page, for the inputs that have one */
  links: Map<string, { url: string; label: string }>
  /** For each story in order, its picture and the page that shows how the product helps */
  extras?: StoryExtras[]
  /** For an issue about one story, the picture under its opening */
  picture?: StoryPicture
  /** The kind of issue it is, over its headline */
  series?: SeriesMark
  /** The author's own few sentences */
  take?: { title: string; text: string; name?: string; photo?: string }
  /** Where past issues are, when they are public */
  archive?: string
  /** The issue on the web page. The email then only opens it and leads there. Without one, the email holds the whole issue. */
  address?: string | null
}

export interface Brand {
  companyName?: string
  logoUrl?: string | null
  /** Where this site is, for the pictures it serves */
  base?: string
}

/** Stands in for each person's own link until the email is sent */
export const UNSUBSCRIBE = '%%UNSUBSCRIBE%%'
/** Stands in for each reader's first name until the newsletter is sent */
export const FIRST_NAME = '%%FIRST_NAME%%'
/** Stands in for the issue's number until its draft is made */
export const ISSUE = '%%ISSUE%%'
/** For a reader whose name isn't known: "Hello there!" */
export const NO_NAME = 'there'

const MONO = "Menlo, Consolas, 'Courier New', monospace"

/** The page behind the email, the sheet on it, and the panels on the sheet */
export const SURFACES = {
  warm: { page: '#ede9e1', sheet: '#f8f6f1', panel: '#ede9e1' },
  cool: { page: '#e6e9ee', sheet: '#f7f8fa', panel: '#e9ecf1' },
  white: { page: '#ffffff', sheet: '#ffffff', panel: '#f3f3f3' },
}
const INK = '#141414'
const BODY = '#44443f'
const QUIET = '#5f5f59'

/** As wide as a panel's text */
const PICTURE_WIDTH = 544
const pictureStyle = `display:block;width:100%;max-width:${PICTURE_WIDTH}px;height:auto;margin:14px 0 18px;border:0;border-radius:14px;font-size:14px;color:${QUIET};`

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function formatDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${start.toLocaleDateString('en-US', opts)} - ${end.toLocaleDateString('en-US', { ...opts, year: 'numeric' })}`
}

export { textOn }

/** What the newsletter opens with */
export interface Opening {
  series?: SeriesMark
  headline: string
  /** The same words in every issue */
  welcome: string
  greeting: string
  /** Formatted text from the editor */
  intro: string
  /** Goes before the address of a picture in it */
  base: string
  picture?: StoryPicture
  /** Where the rest is, when it isn't in the email */
  more?: { url: string; label: string }
}

export type Kit = ReturnType<typeof kit>

export function kit({ look }: EmailDesign) {
  const light = brightness(look.color)
  // A pale brand colour is fine as a block, but can't be read as text
  const ink = light < 0.14 ? look.color : INK
  const onColor = textOn(look.color)
  const surface = SURFACES[look.background]
  const face = look.headlineFont && look.headlineFont !== look.font ? `font-family:${headlineFont(look).css};` : ''
  const p = (html: string, style = '') => `<p style="margin:0 0 12px;font-size:16px;line-height:1.55;color:${BODY};${style}">${html}</p>`
  const block = (background: string, html: string) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-collapse:separate;"><tr><td class="panel" bgcolor="${background}" style="padding:22px 16px 12px;background:${background};border-radius:16px;">${html}</td></tr></table>`
  const h1 = (text: string) => `<h1 class="title" style="${face}margin:0 0 14px;font-size:27px;line-height:1.18;letter-spacing:-0.01em;color:${INK};">${esc(text)}</h1>`
  const h2 = (text: string) => `<h2 style="${face}margin:0 0 10px;font-size:21px;line-height:1.3;color:${INK};">${esc(text)}</h2>`
  const typed = (text: string, style = '') => text.split(/\n\s*\n/).filter((part) => part.trim()).map((part) => p(esc(part).replace(/\n/g, '<br>'), style)).join('')
  const series = ({ name, icon }: SeriesMark) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr>${icon ? `<td width="48" style="width:48px;padding:0 12px 0 0;"><img src="${esc(icon)}" alt="" width="48" height="48" style="display:block;width:48px;height:48px;border:0;"></td>` : ''}<td valign="middle" style="font-size:18px;line-height:1.25;font-weight:bold;color:${INK};">${esc(name)}</td></tr></table>`
  const button = (url: string, label: string) =>
    `<p style="margin:6px 0 14px;"><a class="button" href="${esc(url)}" style="display:block;padding:15px 28px;background:${look.color};color:${onColor};font-size:18px;line-height:1.3;font-weight:bold;text-align:center;text-decoration:none;border-radius:30px;">${esc(label)}</a></p>`
  /** As wide as the panel's text. The width is for Outlook, which ignores the style. */
  const picture = ({ src, alt }: StoryPicture, url?: string) => {
    const img = `<img src="${esc(src)}" alt="${esc(alt)}" width="${PICTURE_WIDTH}" style="${pictureStyle}">`
    return url ? `<a href="${esc(url)}" style="text-decoration:none;">${img}</a>` : img
  }
  const line = `<div style="margin:4px 0 16px;border-top:1px solid #d3cfc6;font-size:0;line-height:0;">&nbsp;</div>`
  const labelled = (label: string, text: string, after = '') => p(`<strong style="color:${ink};">${label}:</strong> ${esc(text)}${after}`)
  /** Straight on the sheet, lined up with the text inside the panels */
  const open = (html: string) => `<div class="open" style="padding:8px 16px 10px;">${html}</div>`
  const panel = (html: string) => block(surface.panel, html)
  const rich = (markdown: string, base: string) =>
    formatted(markdown, {
      heading: 'h3',
      firstName: FIRST_NAME,
      base,
      pictureWidth: PICTURE_WIDTH,
      styles: {
        heading: `${face}margin:16px 0 8px;font-size:18px;line-height:1.35;color:${INK};`,
        p: `margin:0 0 12px;font-size:16px;line-height:1.55;color:${BODY};`,
        a: `color:${ink};text-decoration:underline;`,
        ul: 'margin:0 0 12px;padding:0 0 0 22px;',
        ol: 'margin:0 0 12px;padding:0 0 0 22px;',
        li: `margin:0 0 6px;font-size:16px;line-height:1.55;color:${BODY};`,
        blockquote: `margin:0 0 12px;padding:2px 0 0 16px;border-left:3px solid ${ink};`,
        pre: `margin:0 0 12px;padding:12px 14px;background:${surface.sheet};border-radius:10px;font-family:${MONO};font-size:14px;line-height:1.5;color:${INK};white-space:pre-wrap;`,
        code: `padding:1px 5px;background:${surface.sheet};border-radius:4px;font-family:${MONO};font-size:14px;color:${INK};`,
        img: pictureStyle,
        hr: 'margin:4px 0 16px;border:0;border-top:1px solid #d3cfc6;',
      },
    })
  /** In the first line, or on its own before a list, a heading or a picture */
  const greeted = (greeting: string, html: string) => (html.startsWith('<p ') ? html.replace(/^<p [^>]*>/, (tag) => `${tag}${esc(greeting)} `) : p(esc(greeting)) + html)
  return {
    ink,
    onColor,
    /** The headline font, where it isn't the text's */
    face,
    surface,
    p,
    a: (url: string, label: string) => `<a href="${esc(url)}" style="color:${ink};text-decoration:underline;">${esc(label)}</a>`,
    /** What someone typed: blank lines make paragraphs */
    typed,
    /** Formatted text from the editor */
    formatted: rich,
    /** The headline of the whole email. A larger one is set in page() for wide screens. */
    h1,
    h2,
    /** The icon of the issue's series with its name, the same in every issue of it */
    series,
    /** Someone's own words, with their face beside the heading. Outlook shows the photo square. */
    take: ({ title, name, photo }: Omit<NonNullable<NewsletterContent['take']>, 'text'>, html: string) => {
      const heading = `<h2 style="${face}margin:0;font-size:21px;line-height:1.3;color:${INK};">${esc(title)}</h2>${name ? `<p style="margin:2px 0 0;font-size:14px;line-height:1.4;color:${QUIET};">${esc(name)}</p>` : ''}`
      const portrait = photo ? `<td width="64" style="width:64px;padding:0 16px 14px 0;"><img src="${esc(photo)}" alt="" width="64" height="64" style="display:block;width:64px;height:64px;border:0;border-radius:50%;"></td>` : ''
      return panel(`<table role="presentation" cellpadding="0" cellspacing="0"><tr>${portrait}<td valign="middle" style="padding:0 0 ${photo ? 14 : 10}px;">${heading}</td></tr></table>${html}`)
    },
    /** The one thing to do, in the brand colour. As wide as a phone, so a thumb finds it. */
    button,
    /** The company's own button, on the block in its colour */
    cta: (url: string, label: string) =>
      `<p style="margin:0 0 14px;"><a class="button" href="${esc(url)}" style="display:block;padding:14px 28px;background:${onColor};color:${onColor === INK ? '#ffffff' : look.color};font-size:17px;line-height:1.3;font-weight:bold;text-align:center;text-decoration:none;border-radius:30px;">${esc(label)}</a></p>`,
    /** Lines that each lead somewhere, tall enough to tap */
    contents: (lines: { title: string; url: string }[]) =>
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines.map(({ title, url }) => `<tr><td style="border-top:1px solid #d3cfc6;"><a href="${esc(url)}" style="display:block;padding:13px 0;font-size:17px;line-height:1.4;font-weight:bold;color:${ink};text-decoration:none;">${esc(title)}</a></td></tr>`).join('')}</table>`,
    small: (html: string) => p(html, `font-size:14px;color:${QUIET};`),
    labelled,
    /** Where the company itself comes up */
    helps: labelled,
    picture,
    line,
    open,
    panel,
    /** across: it is laid out to fill the page */
    section: ((title, html) => panel(h2(title) + html)) as (title: string, html: string, across?: boolean) => string,
    /** The one block in the brand colour */
    bold: (html: string) => block(look.color, html),
    opening: ({ series: mark, headline, welcome, greeting, intro, base, picture: pic, more }: Opening) =>
      open(
        (mark ? series(mark) : '') +
          h1(headline) +
          // Kept apart from what is new
          (welcome ? typed(welcome, `font-size:18px;color:${INK};`) + line : '') +
          greeted(greeting, rich(intro, base)) +
          (pic ? picture(pic, more?.url) : '') +
          (more ? button(more.url, more.label) : ''),
      ),
    /** Stories that may go side by side where there is room */
    columns: (panels: string[]) => panels.join('\n'),
  }
}

/** Laid out for a phone, since some mail apps drop the rules for wide screens. preview: what an inbox shows after the subject. issue: its number, for one that is counted. */
export function page(design: EmailDesign, brand: Brand, name: string, dates: string, body: string, footer: string, preview = '', issue = ''): string {
  const { font, logo, background } = design.look
  const { page: behind, sheet } = SURFACES[background]
  const image =
    logo && brand.logoUrl
      ? `<td style="padding-right:14px;"><img src="${esc(brand.logoUrl)}" alt="" height="42" style="display:block;height:42px;width:auto;max-width:140px;border:0;"></td>`
      : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
@media (min-width: 601px) {
  .outer { padding: 16px 12px !important; }
  .top { padding: 12px 48px 18px !important; }
  .sheet { padding: 24px 20px 8px !important; border-radius: 24px !important; }
  .open { padding: 12px 28px 14px !important; }
  .panel { padding: 26px 28px 16px !important; border-radius: 20px !important; }
  .title { font-size: 34px !important; }
  .button { display: inline-block !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${behind};-webkit-text-size-adjust:100%;">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</div>\n` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${behind}" style="background:${behind};"><tr><td class="outer" align="center" style="padding:0;">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;border-collapse:separate;font-family:${FONTS[font].css};word-break:break-word;overflow-wrap:anywhere;">
<tr><td class="top" style="padding:16px 28px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
${image}<td style="font-size:17px;line-height:1.3;font-weight:bold;color:${INK};">${esc(name)}<br><span style="font-size:14px;font-weight:normal;color:${QUIET};">${[issue, dates].filter(Boolean).join(' | ')}</span></td>
</tr></table></td></tr>
<tr><td class="sheet" bgcolor="${sheet}" style="padding:16px 12px 4px;background:${sheet};border-radius:0;">
${body}
</td></tr>
<tr><td align="center" style="padding:28px 28px 32px;text-align:center;">
${footer}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`
}

/** The newsletter greets people by name, so a greeting that was written into the text goes */
function withoutGreeting(text: string): string {
  const rest = text.replace(/^\s*(?:hello|hi|hey)(?: (?:there|everyone|everybody|all|readers|friends))?\s*[!,.]\s+(?=\S)/i, '')
  return rest === text ? text : rest.charAt(0).toUpperCase() + rest.slice(1)
}

const unsubscribe = (from: string) => `<a href="${UNSUBSCRIBE}" style="color:${QUIET};text-decoration:underline;">Unsubscribe</a> from this ${from}.`

/** For anyone: takes nothing but the newsletter, links to published sources, and what the company typed in */
export function renderNewsletter({ newsletter, label, periodStart, periodEnd, links, extras = [], take, archive, address, picture: topicPicture, series }: NewsletterContent, design: EmailDesign, brand: Brand): string {
  const set = design.newsletter
  const k = set.style === 'newspaper' ? paperKit(design, brand) : kit(design)
  const sources = (ids: string[]) => {
    const found = set.sources ? ids.flatMap((id) => links.get(id) ?? []) : []
    return found.length > 0 ? k.small(`Source: ${found.map(({ url, label }) => k.a(url, label)).join(', ')}`) : ''
  }

  const button = set.buttonLabel && set.buttonUrl ? k.cta(set.buttonUrl, set.buttonLabel) : ''
  const closing = k.typed(set.closing, `font-size:17px;color:${k.onColor};`)

  const takePanel = take ? k.take(take, k.formatted(take.text, brand.base ?? '')) : ''
  const base = brand.base ?? ''
  const topic = isTopicWeek(newsletter) ? newsletter.issue : null
  const panels = (...markdown: string[]) => markdown.flatMap(blocksOf).map(({ title, text }) => k.panel((title ? k.h2(title) : '') + k.formatted(text, base)))
  const blocks = (...markdown: string[]) => k.columns(panels(...markdown))

  const { headline, intro } = topic ?? newsletter
  const opening = { series, headline, welcome: set.welcome.trim(), greeting: `Hello ${FIRST_NAME}!`, intro: withoutGreeting(intro), base, picture: topicPicture }
  const shown = newsletter.items.slice(0, set.stories)
  const headed = topic ? headedParts(topic) : shown
  const ids = partIds(headed)
  // In an email that leads to the web page, a part after the story keeps its picture, and only its title is listed when it has none
  const inStory = topic ? blocksOf(topic.story).filter(({ title }) => title).length : 0
  const teasers = address && topic ? headedParts(topic).map(({ text }, n) => (n < inStory ? null : pictured(text))) : []
  const shownBelow = teasers.flatMap((teaser, n) => {
    if (!teaser) return []
    const url = `${address}#${ids[n]}`
    return k.panel(`${k.h2(headed[n].title)}<a href="${esc(url)}" style="text-decoration:none;">${k.formatted(teaser.picture, base)}</a>${k.formatted(teaser.words, base)}${k.p(k.a(url, 'Read the rest'))}`)
  })
  const parts = [
    ...headed.map(({ title }, n) => ({ title, id: ids[n] })).filter((_, n) => !teasers[n]),
    ...(take ? [{ title: take.title, id: TAKE_ID }] : []),
    ...(!topic && set.also && newsletter.also.length > 0 ? [{ title: 'Also worth knowing', id: ALSO_ID }] : []),
  ]
  const ending = button || closing ? k.bold(button + closing) : ''

  const body = address ? [
    k.opening({ ...opening, more: { url: address, label: `Read it on ${new URL(address).hostname.replace(/^www\./, '')}` } }),
    parts.length > 0 ? k.section('In this issue', k.contents(parts.map(({ title, id }) => ({ title, url: `${address}#${id}` }))), true) : '',
    topic ? k.columns([...shownBelow, ...panels(topic.moment, topic.links)]) : '',
    topic?.signoff.trim() ? k.open(k.formatted(topic.signoff, base)) : '',
    ending,
  ].join('\n') : topic ? [
    k.opening(opening),
    blocks(topic.story),
    takePanel,
    blocks(topic.nearby, topic.moment, topic.links),
    topic.signoff.trim() ? k.open(k.formatted(topic.signoff, base)) : '',
    ending,
  ].join('\n') : [
    k.opening({ ...opening, series: undefined, picture: undefined }),
    takePanel,
    k.columns(shown.map((item, i) => {
      const { page, picture } = extras[i] ?? {}
      return k.panel(k.h2(item.title) + (picture && picture.kind !== 'product' ? k.picture(picture) : '') + k.p(esc(item.what)) + (set.why ? k.labelled('Why it matters', item.why) : '') + (set.help && item.help ? k.helps('How we help', item.help, page ? ` ${k.a(page, 'See how it works')}` : '') : '') + (picture?.kind === 'product' && item.help ? k.picture(picture, page) : '') + sources(item.market))
    })),
    set.also && newsletter.also.length > 0 ? k.section('Also worth knowing', newsletter.also.map((fact) => k.p(esc(fact.text)) + sources(fact.market)).join(k.line)) : '',
    ending,
  ].join('\n')

  // White pictures on the brand colour. The name shows instead when a mail app blocks pictures.
  const socials = SOCIALS.filter(({ key }) => set.socials[key]).map(
    ({ key, label }) =>
      `<a href="${esc(set.socials[key])}" title="${label}" style="display:inline-block;margin:0 4px 8px;background:${k.ink};border-radius:20px;color:#ffffff;font-size:11px;line-height:40px;text-align:center;text-decoration:none;"><img src="${esc(brand.base ?? '')}/email/${key}.png" alt="${label}" width="40" height="40" style="display:block;border:0;"></a>`,
  )
  const footer = [
    socials.length > 0 ? `<div style="margin:0 0 10px;">${socials.join('')}</div>` : '',
    set.address ? k.small(esc(set.address).replace(/\n/g, '<br>')) : '',
    set.footer ? k.small(esc(set.footer).replace(/\n/g, '<br>')) : '',
    archive ? k.small(k.a(archive, 'Read past issues')) : '',
    k.small(unsubscribe('newsletter')),
  ].join('\n')
  const sheet = set.style === 'newspaper' ? paperPage : page
  const name = label ?? (set.name || brand.companyName || 'Newsletter')
  // An article isn't the news of some days, so it goes by who it is from
  const under = label || topic ? esc(brand.companyName === name ? '' : brand.companyName ?? '') : formatDateRange(periodStart, periodEnd)
  return sheet(design, brand, name, under, body, footer, topic?.preview, ISSUE)
}

/** "Acme" for "Acme - Event Finance" */
export const shortName = (companyName?: string) => companyName?.split(/\s+[-\u2013\u2014|:]\s+/)[0].trim() || undefined

/** "3 accounts · $420K ARR" for a weighted signal, or null. */
function accountLine(signal: DigestSignal): string | null {
  const count = signal.account_count ?? 0
  if (count <= 0) return null
  const accounts = `${count} account${count === 1 ? '' : 's'}`
  const arr = signal.arr_total ?? 0
  return arr > 0 ? `${accounts} · ${formatRevenue(arr)} ARR` : accounts
}

/**
 * Internal only: the overview with what calls added, then the signals, ordered
 * by impact (strength weighted by the accounts and ARR behind them) when known.
 */
export function renderSignals({ periodStart, periodEnd, inputCount, overview, signals, links, documents }: SignalsContent, design: EmailDesign, brand: Brand): string {
  const set = design.signals
  const k = kit(design)
  const sorted = [...signals].sort(
    (a, b) => (b.impact_score ?? b.strength) - (a.impact_score ?? a.strength) || b.strength - a.strength,
  )
  const shown = set.limit === null ? [] : set.limit === 0 ? sorted : sorted.slice(0, set.limit)
  const home = brand.base ? `${brand.base}/dashboard` : null
  const sources = (ids: string[]) => {
    const found = ids.flatMap((id) => links?.get(id) ?? [])
    return found.length > 0 ? k.small(`Source: ${found.map(({ url, label }) => k.a(url, label)).join(', ')}`) : ''
  }
  const listed = (label: string, work: ExistingWork[]) =>
    work.length > 0 ? k.small(`<strong>${label}:</strong> ${work.map(({ title, url }) => (url ? k.a(url, title) : esc(title))).join('; ')}`) : ''

  const brief =
    set.overview && overview?.bottomLine
      ? [
          k.bold(k.p(esc(overview.bottomLine), `font-size:19px;line-height:1.45;color:${k.onColor};`)),
          ...overview.items.map(
            (item, i) =>
              k.panel(
                k.h2(`${i + 1}. ${item.title}`) +
                  k.p(esc(item.what)) +
                  k.labelled('Why it matters', item.why) +
                  (set.nextSteps && realStep(item.action) ? k.labelled('Next step', item.action) + listed('Already written', (item.documents ?? []).flatMap((id) => documents?.get(id) ?? [])) : '') +
                  sources(item.market),
              ),
          ),
          set.also && overview.also.length > 0
            ? k.panel(k.h2('Also worth knowing') + overview.also.map((fact) => k.p(esc(fact.text)) + sources(fact.market)).join(k.line))
            : '',
        ]
      : []

  const found = `${signals.length} signal${signals.length === 1 ? '' : 's'} from ${inputCount} inputs`
  const list =
    set.limit === null
      ? []
      : [
          k.open(
            `<h2 style="${k.face}margin:14px 0 4px;font-size:26px;line-height:1.25;color:${INK};">Internal signals</h2>` +
              k.small(shown.length < signals.length ? `${found}. Showing the top ${shown.length}.` : found),
          ),
          ...shown.map((signal) => {
            const facts = [`Strength ${signal.strength}`, set.accounts ? accountLine(signal) : null, `${signal.evidence.length} input${signal.evidence.length === 1 ? '' : 's'}`]
            return k.panel([
              k.h2(signal.statement),
              k.small(esc(facts.filter(Boolean).join(' · '))),
              set.reasoning ? k.p(esc(signal.reasoning)) : '',
              set.actions && signal.suggested_action
                ? `<div style="margin:0 0 14px;padding:14px 16px 2px;background:${k.surface.sheet};border-radius:12px;">${k.labelled('Action', signal.suggested_action)}</div>`
                : '',
              ...(set.work
                ? [
                    listed('Already written', (signal.related_work ?? []).filter((w) => w.kind === 'document')),
                    listed('Already in Linear', (signal.related_work ?? []).filter((w) => w.kind === 'linear')),
                  ]
                : []),
              set.themes && signal.themes.length > 0 ? k.small(esc(signal.themes.map((t) => t.replace(/_/g, ' ')).join(' · '))) : '',
              home && signal.id ? k.small(k.a(`${home}/signals/${signal.id}`, 'See the evidence in Distill')) : '',
            ].join('\n'))
          }),
        ]

  const body = [
    k.open(
      k.h1('Weekly Signals') +
        `<p style="margin:0 0 14px;padding:12px 16px;background:#fbe3c4;border-radius:12px;font-size:15px;line-height:1.5;color:#6b3800;">Internal only. This holds private customer information, so please don&#39;t forward it.${home ? ` <a href="${esc(home)}" style="color:#6b3800;font-weight:bold;text-decoration:underline;">Log in to Distill</a>` : ''}</p>` +
        k.typed(set.note),
    ),
    ...brief,
    ...list,
  ].join('\n')
  const product = [shortName(brand.companyName), 'Distill'].filter(Boolean).join(' ')
  const footer = [
    home ? k.p(`Read all this and more on ${k.a(home, product)}`, `color:${INK};`) : '',
    k.small(unsubscribe('weekly email')),
  ].join('\n')
  return page(design, brand, brand.companyName || 'Distill', formatDateRange(periodStart, periodEnd), body, footer)
}
