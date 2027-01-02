import { esc } from '../digest'
import { formatted, type Look } from '../formatted'
import { FIRST_NAME_WORDS } from '../newsletter-page'
import { heightOf, inTwo } from './balance'
import type { News, Picture, Story as Told } from './news'
import type { TeamNote } from './notes'
import { DESK, INK, PAPER, SERIF, SOFT } from './ink'
import { amount, trendOf, type Ticker } from './ticker'
import { coverLine, dateLine, type Edition } from './when'
import type { ProjectDate } from './work'
import type { WorkLine, WorkSection } from './work-lines'

/** An article from a paper that is kept has a name, which marks its place on the page */
type Story = Told & { id?: string }

/** The paper as an email: tables only, so that every mail app shows the columns */

export interface Paper {
  name: string
  edition: Edition
  /** How many have gone out with this one */
  number?: number
  /** The company's short name, when it is known */
  company?: string
  news: News
  /** What people told the team */
  notes?: (TeamNote & { id?: string })[]
  /** A stream's name, for the sections */
  subjectOf: (stream: string | null) => string
  ticker: Ticker | null
  /** The line of its graph, drawn. An email can only show one as a picture. */
  line?: Buffer | null
  work: { moved: WorkSection[]; waiting: WorkSection[]; dated: ProjectDate[]; undated: ProjectDate[] } | null
  /** What is missing from this one, such as figures that didn't arrive */
  missing: string[]
}

export interface Attached {
  id: string
  png: Buffer
}

export interface Printed {
  subject: string
  html: string
  pictures: Attached[]
  /** The names of the articles that are in it. A paper that is too long for an email loses some. */
  articles: string[]
}

const MAX_LINES = 6
/** The line that says where a story is from */
const SOURCE_HEIGHT = 20
const MAX_PROJECTS = 10

const link = (href: string, words: string, extra = '') => `<a href="${esc(href)}" style="color:${INK};text-decoration:none;border-bottom:1px solid #b9b2a2;${extra}">${esc(words)}</a>`
const p = (html: string, extra = '') => `<p style="margin:0 0 11px;font:16px/1.5 ${SERIF};color:${INK};${extra}">${html}</p>`
const TEXT = `font:16px/1.5 ${SERIF};color:${INK}`
const LIST = `margin:0 0 11px;padding:0 0 0 24px;${TEXT}`
/** What a person formatted. Every style is on the element itself, as mail apps need. */
const LOOK: Look = {
  heading: 'h4',
  firstName: FIRST_NAME_WORDS,
  base: null,
  styles: {
    p: `margin:0 0 11px;${TEXT}`,
    heading: `margin:0 0 6px;font:bold 18px/1.3 ${SERIF};color:${INK}`,
    ul: LIST,
    ol: LIST,
    li: 'margin:0 0 4px',
    a: `color:${INK};text-decoration:underline`,
    blockquote: `margin:0 0 11px;padding:0 0 0 12px;border-left:3px solid ${INK}`,
    hr: `border:0;border-top:1px solid ${INK};margin:0 0 11px`,
  },
}
/** The words of a story, each paragraph as it is printed. Built piece by piece: nothing in them can become code. */
const words = (paragraphs: string[], rich?: boolean) => paragraphs.map((text) => (rich ? formatted(text, LOOK) : p(esc(text))))
/** The first letter large, when it starts with plain words */
const withInitial = (html: string) => html.replace(/^(<p [^>]*>)(\p{L})/u, (_, tag: string, initial: string) => `${tag}<span style="float:left;font:bold 58px/46px ${SERIF};padding:5px 7px 0 0">${initial}</span>`)
const small = (html: string, extra = '') => `<p style="margin:0;font:italic 14px/1.4 ${SERIF};color:${SOFT};${extra}">${html}</p>`
const h = (text: string, size = 22) => `<h3 style="margin:0 0 8px;font:bold ${size}px/1.18 ${SERIF};color:${INK}">${esc(text)}</h3>`
const row = (html: string, pad = '20px 28px') => `<tr><td class="pad" style="padding:${pad}">${html}</td></tr>`
const rule = (weight = 1) => `<tr><td class="pad" style="padding:0 28px"><div style="border-top:${weight}px solid ${INK};font-size:0;line-height:0">&nbsp;</div></td></tr>`
const table = (attributes: string, html: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ${attributes}>${html}</table>`

/** Side by side, or one across the page when there is only one. runsOn: the second goes on where the first stops, so a phone shows no line between them. */
function columns(blocks: string[], runsOn = false): string {
  const rows: string[] = []
  for (let i = 0; i < blocks.length; i += 2) {
    const [left, right] = [blocks[i], blocks[i + 1]]
    rows.push(
      right === undefined
        ? row(left)
        : row(table('', `<tr><td class="col" width="50%" valign="top" style="padding-right:18px;border-right:1px solid ${INK}">${left}</td><td class="col${runsOn ? '' : ' col2'}" width="50%" valign="top" style="padding-left:18px">${right}</td></tr>`)),
    )
  }
  return rows.join(rule())
}

const change = (value: number, before: number, currency?: string) => (value === before ? 'no change' : `${value > before ? '&#9650;' : '&#9660;'} ${esc(amount(Math.abs(value - before), currency))}`)

function tickerStrip({ figures }: Ticker): string {
  const width = `${(100 / figures.length).toFixed(1)}%`
  const cells = figures.map(
    ({ label, value, before, currency }, i) =>
      `<td class="tk" width="${width}" align="center" style="padding:11px 2px 12px;${i > 0 ? 'border-left:1px solid #5b574e;' : ''}color:${PAPER}"><div style="font:14px/1.2 ${SERIF};color:#d9d3c4;white-space:nowrap">${esc(label)}</div><div style="font:bold 25px/1.25 ${SERIF};color:${PAPER}">${esc(amount(value, currency))}</div><div style="font:14px/1.2 ${SERIF};color:${PAPER};white-space:nowrap">${before === null || before === undefined ? '&nbsp;' : change(value, before, currency)}</div></td>`,
  )
  return `<tr><td class="pad" style="padding:0 28px">${table(`style="background:${INK}"`, `<tr class="tkr">${cells.join('')}</tr>`)}</td></tr>`
}

type Graph = NonNullable<Ticker['chart']>
const shortDate = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

/** One row of a graph: its name, how it moves, and the drawing with a word on the highest point. No numbers on the rest: they are for the shape. */
function strip(title: string, values: number[], currency: string | undefined, drawing: string): string {
  const top = Math.max(...values)
  const peak = values.lastIndexOf(top)
  const n = values.length
  // Three days wide, so the amount fits above a narrow column
  const from = Math.max(0, Math.min(peak - 1, n - 3))
  const wide = Math.min(3, n)
  const gap = (span: number) => (span > 0 ? `<td colspan="${span}"></td>` : '')
  const align = peak === from ? 'left' : peak === from + wide - 1 && wide > 1 && peak !== from + 1 ? 'right' : 'center'
  const says = top > 0 ? `<tr>${gap(from)}<td colspan="${wide}" align="${align}" style="font:13px/1.4 ${SERIF};color:${INK};white-space:nowrap">${esc(amount(top, currency))}</td>${gap(n - from - wide)}</tr>` : ''
  const trend = trendOf(values)
  const words = trend ? `${amount(trend.now, currency)} a day in the last ${trend.days} days, ${amount(trend.before, currency)} in the ${trend.days} before` : ''
  return `${table('', `<tr><td style="font:bold 17px/1.3 ${SERIF};color:${INK}">${esc(title)}</td></tr>${words ? `<tr><td style="font:italic 14px/1.4 ${SERIF};color:${SOFT}">${esc(words)}</td></tr>` : ''}`)}${table(`style="table-layout:fixed;border-bottom:1px solid ${INK};font-size:0;line-height:0"`, `${says}${drawing}`)}`
}

function bars(days: string[], values: number[], tall: number, currency?: string): string {
  const top = Math.max(...values)
  const cells = values.map((value, i) => {
    const height = value > 0 ? Math.max(2, Math.round((value / top) * tall)) : 0
    return `<td title="${esc(`${shortDate(days[i])}: ${amount(value, currency)}`)}" style="padding:0 1px">${height > 0 ? `<div style="height:${height}px;background:${INK}"></div>` : ''}</td>`
  })
  return `<tr valign="bottom" style="height:${tall}px">${cells.join('')}</tr>`
}

/** Under the figures, the way a share price has its trade below it: a line, and bars for the same dates. Without a drawing of the line, bars for both. */
function graph({ title, currency, note, days, below }: Graph, line: string | null): string {
  const dates = days.map((d) => d.day)
  const values = days.map((d) => d.value)
  const every = Math.ceil(days.length / 5)
  const ticks = dates.flatMap((day, i) => (i % every === 0 ? [`<td colspan="${Math.min(every, dates.length - i)}" style="font:13px/1.8 ${SERIF};color:${SOFT};white-space:nowrap">${shortDate(day)}</td>`] : []))
  const says = (i: number) => `${amount(values[i], currency)} on ${shortDate(dates[i])}`
  const alt = `Line graph, ${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}. Highest: ${says(values.lastIndexOf(Math.max(...values)))}. Last: ${says(values.length - 1)}.`
  const drawing = line ? `<tr><td colspan="${days.length}"><img src="cid:${line}" alt="${esc(alt)}" width="100%" style="display:block;width:100%;height:auto;border:0;font:italic 14px/1.4 ${SERIF};color:${SOFT}"></td></tr>` : bars(dates, values, 96, currency)
  return [
    strip(title, values, currency, drawing),
    below ? `<div style="font-size:0;line-height:0;height:14px">&nbsp;</div>${strip(below.title, below.values, below.currency, bars(dates, below.values, 40, below.currency))}` : '',
    table('style="table-layout:fixed"', `<tr>${ticks.join('')}</tr>`),
    note ? small(esc(note), 'margin-top:4px') : '',
  ].join('')
}

const CELL = `font:16px/1.3 ${SERIF};color:${INK};border-bottom:1px solid ${INK};vertical-align:top`

function figureTable({ title, currency, rows }: NonNullable<Ticker['table']>): string {
  const lines = rows.map(({ label, note, value }) => `<tr><td style="${CELL};padding:6px 0">${esc(label)}</td><td align="right" style="${CELL};padding:6px 6px;color:${SOFT}">${esc(note ?? '')}</td><td align="right" width="62" style="${CELL};padding:6px 0">${esc(amount(value, currency))}</td></tr>`)
  return `${h(title)}<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:14px">${lines.join('')}</table>`
}

function workLines(lines: WorkLine[], hidden: number, most = MAX_LINES): string {
  const shown = lines.slice(0, most).map(({ text, items }) => p(`${esc(text)} <span style="font-size:13px">${items.map(({ id, url }) => link(url, id, 'white-space:nowrap')).join(' ')}</span>`, 'margin-bottom:7px'))
  const more = lines.length - most
  return [
    ...shown,
    ...(hidden > 0 ? [p(hidden === 1 ? '1 security fix' : `${hidden} security fixes`, 'margin-bottom:7px')] : []),
    ...(more > 0 ? [small(`and ${more} more`)] : []),
  ].join('')
}

const progress = (done: number) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${INK};margin-top:6px"><tr>${done > 0 ? `<td width="${done}%" style="background:${INK};height:8px;font-size:0;line-height:0">&nbsp;</td>` : ''}${done < 100 ? '<td style="height:8px;font-size:0;line-height:0">&nbsp;</td>' : ''}</tr></table>`

function projects(dated: ProjectDate[], undated: ProjectDate[], today: string): string {
  const due = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
  const late = dated.filter((d) => d.due! < today).length
  const head = ['Project', 'Due', 'Done'].map((t, i) => `<th align="${i ? 'right' : 'left'}" ${i ? `width="${i === 1 ? 104 : 60}"` : ''} style="${CELL};padding:9px 0;font-weight:bold">${t}</th>`).join('')
  const all = [...dated, ...undated]
  const rows = all.slice(0, MAX_PROJECTS).map(({ name, url, due: day, done }) => `<tr><td style="${CELL};padding:9px 0">${link(url, name, 'border-bottom:0')}${progress(done)}</td><td align="right" style="${CELL};padding:9px 0${day ? '' : `;color:${SOFT}`}">${day ? esc(due(day)) : 'No date'}</td><td align="right" style="${CELL};padding:9px 0">${done}%</td></tr>`)
  const n = dated.length
  const says = late === 0 ? '' : late === n ? (n === 1 ? 'Its date has passed.' : `All ${n} dates have passed.`) : `${late} of ${n} dates ${late === 1 ? 'has' : 'have'} passed.`
  return row(
    `${says ? small(says, 'margin:0 0 10px;text-align:center;font-size:17px') : ''}<table width="100%" cellpadding="0" cellspacing="0"><tr>${head}</tr>${rows.join('')}</table>${all.length > MAX_PROJECTS ? small(`and ${all.length - MAX_PROJECTS} more`, 'margin-top:10px') : ''}`,
    '16px 28px 26px',
  )
}

/** Gmail cuts an email off at 102 KB, and hides the rest behind a link */
const MAX_HTML = 96_000

/** One story less, the least important first. Null when there is nothing left to take out. */
function shorter({ news, ...paper }: Paper): Paper | null {
  const { stories, also } = news
  if (stories.length > 0) return { ...paper, news: { ...news, stories: stories.slice(0, -1) } }
  if (also.length > 0) return { ...paper, news: { ...news, also: [] } }
  return news.second ? { ...paper, news: { ...news, second: null } } : null
}

/** The paper, with as many of its stories as an email can hold. marks: says in the page where each article is, and where the first one goes, for the screen it is changed on. */
export function renderPaper(paper: Paper, { marks = false } = {}): Printed {
  let shown = paper
  // Measured as it is sent, without the marks
  for (let less = shorter(shown); less && Buffer.byteLength(print(shown, false).html) > MAX_HTML; less = shorter(less)) shown = less
  return print(shown, marks)
}

/** Every word in it from an article, the AI or Linear is escaped here */
function print(paper: Paper, marks: boolean): Printed {
  const { name, edition, number, company, news, notes = [], subjectOf, ticker, line, work, missing } = paper
  const pictures: Attached[] = line && ticker?.chart ? [{ id: 'graph', png: line }] : []
  const mark = ({ id }: { id?: string }, tag: string, html: string) => (marks && id ? html.replace(`<${tag}`, `<${tag} data-article="${esc(id)}"`) : html)
  /** about: says what it shows when nobody else does */
  const picture = (pic: Picture | null, about: string) => {
    if (!pic) return ''
    const id = `picture-${pictures.length + 1}`
    pictures.push({ id, png: pic.png })
    return `<img src="cid:${id}" alt="${esc(pic.alt || about)}" width="100%" style="display:block;width:100%;height:auto;border:0${pic.credit ? '' : ';margin-bottom:13px'}">${pic.credit ? small(esc(pic.credit), 'margin:5px 0 13px;font-size:13px') : ''}`
  }
  /** One that a person wrote here has none */
  const source = ({ url, publication }: Story) => (url ? small(link(url, publication)) : '')
  /** alone: across the page, with the picture beside the words instead of blown up above them */
  const report = (s: Story, alone: boolean) => {
    const told = `${h(s.headline)}${words(s.paragraphs, s.rich).join('')}${source(s)}`
    if (!alone || !s.picture) return mark(s, 'div', `<div>${picture(s.picture, s.headline)}${told}</div>`)
    return mark(s, 'table', table('', `<tr><td class="col" width="50%" valign="top" style="padding-right:18px">${picture(s.picture, s.headline)}</td><td class="col" width="50%" valign="top" style="padding-left:18px">${told}</td></tr>`))
  }

  const { lead, second, stories, also }: { lead: (Story & NonNullable<News['lead']>) | null; second: Story | null; stories: Story[]; also: (News['also'][number] & { id?: string })[] } = news
  const front: string[] = []
  if (lead) {
    const { paragraphs, forUs, rich } = lead
    const body = (some: string[]) => withInitial(words(some, rich).join(''))
    const forWhom = `For ${company ?? 'us'}:`
    const end = (forUs ? p(`<b>${esc(forWhom)}</b> ${esc(forUs)}`) : '') + source(lead)
    const [left, right] = inTwo(paragraphs, (forUs ? heightOf(`${forWhom} ${forUs}`) : 0) + (lead.url ? SOURCE_HEIGHT : 0), rich)
    const rows = [
      row(`<h1 class="lead" style="margin:0 auto 12px;max-width:560px;text-align:center;font:bold 40px/1.1 ${SERIF};letter-spacing:-.5px;color:${INK}">${esc(lead.headline)}</h1>${lead.standfirst ? `<p style="margin:0 auto;max-width:520px;text-align:center;font:italic 18px/1.4 ${SERIF};color:${SOFT}">${esc(lead.standfirst)}</p>` : ''}`, '24px 28px 16px'),
      lead.picture ? row(picture(lead.picture, lead.headline), '0 28px 0') : '',
      paragraphs.length > 1 || (paragraphs.length > 0 && forUs) ? columns([body(left), words(right, rich).join('') + end], true) : paragraphs.length > 0 || end ? row(body(paragraphs) + end) : '',
    ]
    front.push(...rows.filter(Boolean).map((html) => mark(lead, 'tr', html)))
  }

  const sections: { title: string; html: string }[] = []
  const add = (title: string, blocks: string[]) => {
    const real = blocks.filter(Boolean)
    if (real.length > 0) sections.push({ title, html: columns(real) })
  }
  if (notes.length > 0) {
    const told = notes.map((n) => mark(n, 'div', `<div style="margin-bottom:20px">${h(n.headline, 19)}${p(esc(n.text), 'margin-bottom:6px')}${small(n.url ? link(n.url, n.from) : esc(n.from))}</div>`))
    // About as long on the left as on the right, and in order down each
    const long = (some: typeof notes) => some.reduce((sum, n) => sum + n.text.length + 2 * n.headline.length, 0)
    const uneven = (at: number) => Math.abs(long(notes.slice(0, at)) - long(notes.slice(at)))
    const half = told.map((_, i) => i).slice(1).reduce((best, at) => (uneven(at) < uneven(best) ? at : best), 1)
    add(company ? `Inside ${company}` : 'From your calls and emails', told.length > 1 ? [told.slice(0, half).join(''), told.slice(half).join('')] : [`<div style="max-width:480px;margin:0 auto">${told[0]}</div>`])
  }
  if (ticker) add('The numbers', [`${ticker.table && ticker.table.rows.length > 0 ? figureTable(ticker.table) : ''}${ticker.lines.map((l) => p(esc(l))).join('')}`])
  if (work) {
    add('The work', work.moved.map((s) => h(s.finished ? 'Finished' : s.state) + workLines(s.lines, s.hidden)))
    add('Waiting for you', work.waiting.map((s) => h(s.state) + workLines(s.lines, s.hidden, MAX_LINES + 2)))
  }
  // The second story is already on the front
  const subjects = [...new Set([...stories, ...also].map((s) => s.stream))]
  for (const stream of subjects) {
    const short = also.filter((a) => a.stream === stream)
    const reports = stories.filter((s) => s.stream === stream)
    const odd = (reports.length + (short.length > 0 ? 1 : 0)) % 2 === 1
    add(subjectOf(stream), [
      ...reports.map((s, i) => report(s, odd && short.length === 0 && i === reports.length - 1)),
      short.length > 0 ? `${h('In short', 19)}${short.map((a) => mark(a, 'p', p(`${esc(a.text)} <i style="font-size:14px">${link(a.url, a.publication)}</i>`))).join('')}` : '',
    ])
  }
  if (work && work.dated.length + work.undated.length > 0) sections.push({ title: 'Project dates', html: projects(work.dated, work.undated, edition.day) })

  const banner = (title: string, i: number) => `<tr><td class="pad" style="padding:10px 28px 0"><div id="part-${i}" style="background:${INK};color:${PAPER};text-align:center;font:bold 21px/1 ${SERIF};padding:11px 8px">${esc(title)}</div></td></tr>`
  const inside = sections.length > 1 ? row(`<div style="text-align:center;font:15px/1.7 ${SERIF};color:${INK}"><i>In this paper:</i> ${sections.map(({ title }, i) => `&nbsp; <a href="#part-${i}" style="color:${INK};white-space:nowrap">${esc(title)}</a>`).join(' ')}</div>`, '10px 28px') + rule() : ''
  const date = dateLine(edition.day)
  // A long name still has to fit on one line
  const big = Math.min(73, Math.floor(1190 / name.length))
  const phone = Math.min(41, Math.floor(620 / name.length))
  const headline = lead?.headline ?? date
  const sources = ['your feeds', ...(notes.length > 0 ? ['your calls and emails'] : []), ...(work ? ['Linear'] : []), ...(ticker ? [ticker.source] : [])]
  const made = `Made by Distill from ${sources.length > 1 ? `${sources.slice(0, -1).join(', ')} and ${sources.at(-1)}` : sources[0]}. An AI wrote it, so check a story at its source before you act on it.`

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>${esc(`${name}, ${date}`)}</title>
<style>@media (max-width:620px){.col{display:block!important;width:100%!important;border-right:0!important;padding:0!important;box-sizing:border-box}.col2{border-top:1px solid ${INK};padding-top:18px!important;margin-top:18px}.pad{padding-left:18px!important;padding-right:18px!important}.mast{font-size:${phone}px!important;letter-spacing:-1px!important}.tkr{display:block!important;font-size:0}.tk{display:inline-block!important;width:33.33%!important;box-sizing:border-box;border-left:0!important}.lead{font-size:29px!important}}</style></head>
<body style="margin:0;background:${DESK}"><div style="display:none;max-height:0;overflow:hidden">${esc(lead?.standfirst || date)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 0"><table role="presentation" width="700" cellpadding="0" cellspacing="0" style="width:100%;max-width:700px;background:${PAPER}">
${row(`<div class="mast" style="text-align:center;font:bold ${big}px/1 ${SERIF};letter-spacing:-2px;white-space:nowrap;color:${INK}">${esc(name)}</div>`, '30px 28px 16px')}
${rule(3)}
${row(table('', `<tr><td style="font:15px/1 ${SERIF};color:${INK}">${esc(date)}</td>${number ? `<td align="right" style="font:15px/1 ${SERIF};color:${INK};white-space:nowrap">Issue ${number}</td>` : ''}</tr>`), '7px 28px')}
${rule()}
${ticker ? tickerStrip(ticker) + row(small(esc(`${ticker.source} ${coverLine(edition)}`), 'text-align:center'), '7px 28px 0') + (ticker.chart ? row(graph(ticker.chart, line ? 'graph' : null), '16px 28px 12px') + rule() : '') : ''}
${marks ? '<tr data-front><td style="padding:0"></td></tr>' : ''}${front.join('')}
${second ? rule(3) + row(report(second, true)) : ''}
${front.length > 0 || second ? rule() : ''}
${inside}
${sections.map(({ title, html: body }, i) => banner(title, i) + body).join('\n')}
${rule(3)}
${row(small([made, ...missing].map(esc).join('<br>'), 'text-align:center'), '14px 28px 26px')}
</table></td></tr></table></body></html>`
  return { subject: `${name}: ${headline}`, html, pictures, articles: [lead, second, ...stories, ...also, ...notes].flatMap((a) => a?.id ?? []) }
}
