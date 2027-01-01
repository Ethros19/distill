import { NO_NAME, SURFACES, esc, textOn } from './digest'
import { FONTS, headlineFont, type EmailDesign } from './email-design'
import { formatted } from './formatted'
import { fullName, pageDefaults, sharedTopics, takeTitle, topicsOf, type PageSettings, type PublishedIssue, type PublishedTopic, type Source } from './newsletter-page'
import { ALSO_ID, TAKE_ID, blocksOf, headedParts, partIds, plainWords, type Block } from './topic-issue'

/**
 * The newsletter's public pages. Each is one file with its styles inside and
 * no script, so a company can show it under its own address by passing
 * requests on, and every link stays under that address.
 */

export interface NewsView {
  page: PageSettings
  /** The address readers see, without a slash at the end */
  base: string
  name: string
  company: string
  /** How often it comes, in weeks */
  every: 1 | 2
  look: EmailDesign['look']
  /** Addresses under base */
  logo: string | null
  photo: string | null
}

const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** What someone typed: blank lines make paragraphs */
const typed = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')
const a = (url: string, label: string) => `<a href="${esc(url)}">${esc(label)}</a>`
const sourceLine = (sources: Source[]) => (sources.length > 0 ? `<p class="src">Source: ${sources.map((s) => a(s.url, s.label)).join(', ')}</p>` : '')
/** Safe inside a script tag */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

const CSS = `*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 var(--text);overflow-x:clip;overflow-wrap:break-word;-webkit-text-size-adjust:100%}
h1,h2,h3,p,ul{margin:0}ul{padding:0;list-style:none}
h1,h2,h3{font-family:var(--head);font-weight:var(--weight);letter-spacing:var(--track);line-height:1.1;text-wrap:balance}
h1{font-size:clamp(36px,5.2vw,62px);line-height:1}h2{font-size:clamp(27px,3.2vw,38px)}h3{font-size:21px;line-height:1.25}
a{color:inherit;text-underline-offset:3px}:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.w{max-width:1160px;margin:auto;padding-inline:clamp(18px,4vw,40px)}
.site{border-bottom:1px solid var(--line)}.site .w{display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:68px}
.site a{display:inline-flex;align-items:center;gap:12px;min-height:44px;text-decoration:none;font-weight:600}.site img{display:block;height:36px;width:auto;max-width:160px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border:0;border-radius:6px;background:var(--mark);color:var(--markink);font:600 17px var(--text);text-align:center;text-decoration:none;cursor:pointer}
.hero{display:grid;grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);gap:clamp(28px,5vw,72px);align-items:center;padding-block:clamp(36px,6vw,76px)}
.hero.one{grid-template-columns:minmax(0,46rem)}
.lead{font-size:20px;line-height:1.5;color:var(--soft);margin-top:20px;max-width:40ch}
form{display:flex;flex-wrap:wrap;gap:8px;margin-top:26px;max-width:460px}
label{flex:1 0 100%;font-size:16px;font-weight:600}
input:is([type=email],[name=firstName]){flex:1 1 200px;min-height:48px;padding:0 14px;border:1px solid var(--ink);border-radius:6px;background:var(--card);color:inherit;font:17px var(--text)}
.trap{position:absolute;left:-9999px}
.small{font-size:14px;color:var(--soft);margin-top:12px}
.read h2{font-size:26px;line-height:1.15}.read p{font-size:16px;color:var(--soft);margin:8px 0 12px}
.read ul{list-style:disc;padding-left:22px;line-height:1.35;color:var(--soft)}.read li{padding:6px 0}
.read strong{color:var(--ink);font-weight:600}.read mark{background:var(--mark);color:var(--markink);font-weight:600;padding:2px 5px;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.go{display:inline-flex;align-items:center;min-height:44px;margin-top:10px;font-weight:600;font-size:18px}
.read a{text-decoration:none}.read a :is(strong,mark){-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:background .15s,color .15s,box-shadow .15s}.read a:hover :is(strong,mark){background:var(--ink);color:var(--bg)}.read a:hover strong{box-shadow:0 0 0 4px var(--ink)}
.latest{background:var(--card);border-block:1px solid var(--line);padding-block:clamp(36px,5vw,64px)}
.latest .w{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:clamp(24px,5vw,72px)}
.shot{display:block;margin-bottom:20px}.shot img{display:block;width:100%;height:auto;border-radius:6px}.latest .btn{margin-top:24px}.latest li{border-top:1px solid var(--line);font-weight:500}.latest li a{display:block;padding:14px 0;text-decoration:none;transition:background .15s,color .15s,box-shadow .15s}.latest li a:hover{background:var(--ink);color:var(--bg);box-shadow:-12px 0 var(--ink),12px 0 var(--ink)}.latest li:last-child{border-bottom:1px solid var(--line)}
.date{font-size:15px;color:var(--soft);margin-bottom:10px}.under{margin-top:16px;color:var(--soft)}
.how{display:grid;grid-template-columns:200px minmax(0,1fr);gap:clamp(24px,5vw,64px);padding-block:clamp(40px,6vw,76px);align-items:start}
.how.one{grid-template-columns:minmax(0,1fr)}.how img{width:200px;height:200px;object-fit:cover;border-radius:6px;display:block}
.how p{margin-top:16px;max-width:64ch;color:var(--soft)}.how strong{color:var(--ink)}
.past{padding-bottom:64px}.past h2{margin-bottom:22px}.past a:not(.go){display:grid;grid-template-columns:170px minmax(0,1fr);gap:20px;padding:20px 0;border-top:1px solid var(--line);text-decoration:none}
.past a:hover h3{text-decoration:underline}.past span{color:var(--soft);font-size:15px}
.archive{padding-block:clamp(32px,5vw,60px) 64px}.archive .btn{margin-top:28px}
.month{display:grid;grid-template-columns:200px minmax(0,1fr);gap:clamp(16px,3vw,40px);margin-top:44px;border-top:2px solid var(--ink);padding-top:20px}.month h2{font-size:22px;line-height:1.3}
.archive li.issue{display:grid;grid-template-columns:110px minmax(0,1fr);gap:20px;padding:20px 0;border-top:1px solid var(--line)}.archive li.issue:first-child{border-top:0;padding-top:0}.archive li.issue>span{color:var(--soft);font-size:15px;line-height:1.75}
.archive li li{padding:4px 0;font-size:16px;line-height:1.4;color:var(--soft)}.archive li ul{margin-top:6px}
.archive li a{text-decoration:none;-webkit-box-decoration-break:clone;box-decoration-break:clone;transition:background .15s,color .15s,box-shadow .15s}.archive li a:hover{background:var(--ink);color:var(--bg);box-shadow:0 0 0 4px var(--ink)}
.series{display:flex;align-items:center;gap:12px;font-weight:600;font-size:18px;line-height:1.25;color:var(--ink);margin-bottom:18px}.series img{flex:none;width:44px;height:44px}
.past span .series,.archive span .series{margin:8px 0 0;gap:8px;font-size:15px}.past .series img,.archive .series img{width:24px;height:24px}
.foot{border-top:1px solid var(--line);font-size:15px;color:var(--soft)}.foot .w{display:flex;flex-wrap:wrap;gap:8px 28px;padding-block:28px}
article,.message{max-width:740px;margin:auto;padding:clamp(32px,5vw,60px) 18px}article h1{font-size:clamp(32px,4.8vw,52px);line-height:1.05}article .lead{max-width:none}
.by{display:flex;gap:12px;align-items:center;margin-top:24px;font-size:15px;line-height:1.4}.by img{flex:none;width:44px;height:44px;border-radius:50%;object-fit:cover}
.take{background:var(--mark);color:var(--markink);padding:24px 26px;border-radius:6px;margin-top:32px}.take p{margin-top:10px}.who{display:flex;gap:16px;align-items:center}.who img{flex:none;width:64px;height:64px;border-radius:50%;object-fit:cover}.take .who p{margin-top:2px;font-size:15px}
.take h4{margin:18px 0 0;font-size:18px;line-height:1.3}.take ul,.take ol{margin:10px 0 0;padding-left:24px}.take ul{list-style:disc}.take li{margin-top:4px}.take blockquote{margin:14px 0 0;padding-left:16px;border-left:3px solid}.take pre,.take code{font:15px/1.5 ui-monospace,Menlo,Consolas,monospace;background:color-mix(in srgb,var(--markink) 10%,transparent);border-radius:4px}.take pre{margin:14px 0 0;padding:12px 14px;white-space:pre-wrap}.take code{padding:1px 5px}.take>img,.take :is(p,li,blockquote) img{display:block;max-width:100%;height:auto;border-radius:6px;margin-top:16px}.take hr{margin:18px 0 0;border:0;border-top:1px solid}
.story{padding:28px 0;border-top:1px solid var(--line)}.story:first-of-type,.take+.story{margin-top:32px}.story p{margin-top:10px}.story h2{font-size:25px;line-height:1.18}.story img{display:block;max-width:100%;height:auto;border-radius:6px;margin-block:16px}.src{font-size:15px;color:var(--soft)}
.prose :is(ul,ol){margin:12px 0 0;padding-left:24px}.prose ul{list-style:disc}.prose li{margin-top:8px}.prose h3{margin-top:18px}.prose pre{white-space:pre-wrap}.prose blockquote{margin:14px 0 0;padding-left:16px;border-left:3px solid var(--line)}.story-picture{margin-top:28px}.story-picture img{display:block;width:100%;height:auto;border-radius:6px}
.fix{border-left:4px solid var(--ink);padding-left:18px;margin-top:28px;font-size:16px}
.end{border-top:1px solid var(--line);padding-top:28px}.more{margin-top:48px}.more h2{font-size:25px}.more li{padding:12px 0}
@media(max-width:800px){.side{display:contents}.shot{order:-1;margin:0}.hero,.latest .w,.how{grid-template-columns:minmax(0,1fr)}.how img{width:120px;height:120px}.past a:not(.go),.archive li.issue{grid-template-columns:minmax(0,1fr);gap:4px}.month{grid-template-columns:minmax(0,1fr);gap:8px}}`

function shell(view: NewsView, { title, description, path = '', head = '', index = true }: { title: string; description: string; path?: string; head?: string; index?: boolean }, body: string): string {
  const { look, base, company, page, logo } = view
  const { page: bg, sheet } = SURFACES[look.background]
  const titles = headlineFont(look)
  const url = `${base}${path}`
  const brand = `${logo ? `<img src="${esc(`${base}/${logo}`)}" alt="">` : ''}<span>${esc(company || view.name)}</span>`
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${esc(url)}">` : '<meta name="robots" content="noindex">'}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}">
${head}<style>:root{color-scheme:light;--bg:${bg};--card:${sheet === bg ? '#f3f3f3' : sheet};--ink:#141414;--soft:#4a4a45;--line:rgba(0,0,0,.16);--mark:${look.color};--markink:${textOn(look.color)};--text:${FONTS[look.font].css};--head:${titles.css};--weight:${titles.serif ? 700 : 800};--track:${titles.serif ? '-.01em' : '-.03em'}}
${CSS}</style>
</head>
<body>
<header class="site"><div class="w"><a href="${esc(page.homepage || base)}">${brand}</a></div></header>
<main>
${body}
</main>
<footer class="foot"><div class="w">${company ? `<span>${esc(company)}</span>` : ''}${path ? a(base, view.name) : ''}<span>Every email has an unsubscribe link</span>${page.privacyUrl ? a(page.privacyUrl, 'Privacy') : ''}</div></footer>
</body>
</html>`
}

function signUp({ base, page, every }: NewsView): string {
  const defaults = pageDefaults(page, every)
  return `<form method="post" action="${esc(`${base}/join`)}"><input type="email" name="email" required maxlength="254" autocomplete="email" aria-label="Your email" placeholder="you@company.com"><span class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off" aria-label="Leave this empty"></span><button class="btn">${esc(page.button || defaults.button)}</button></form>
<p class="small">${esc(page.note || defaults.note)}${page.privacyUrl ? ` ${a(page.privacyUrl, 'Privacy')}` : ''}</p>`
}

/** Which kind of issue it is: its icon and name */
const seriesOf = ({ base }: NewsView, { series }: PublishedIssue, tag = 'p') => (series ? `<${tag} class="series">${series.icon ? `<img src="${esc(`${base}${series.icon}`)}" alt="" width="44" height="44">` : ''}${esc(series.name)}</${tag}>` : '')

/** When it went out, and what some were called until January 2027 */
const dated = ({ at, label }: PublishedIssue) => `${date(at)}${label ? `, ${esc(label)}` : ''}`

/** The headed parts of an issue: its stories, or the blocks of its one story */
function partsOf({ items, topic }: PublishedIssue): { id: string; title: string; text: string }[] {
  const parts = topic ? headedParts(topic) : items.map((i) => ({ title: i.title, text: i.what }))
  const ids = partIds(parts)
  return parts.map((part, n) => ({ ...part, id: ids[n] }))
}

/** Where in the issue the story under this headline is. Empty when no story is clearly the one, so the link opens the issue at its top. */
function placeOf(title: string, issue: PublishedIssue): string {
  // It is all one story
  if (issue.topic) return ''
  const about = topicsOf(title)
  const places = [...partsOf(issue).map(({ id, title, text }) => ({ id, text: `${title} ${text}` })), ...issue.also.map(({ text }) => ({ id: ALSO_ID, text }))]
  const [best] = places.map(({ id, text }) => ({ id, shared: sharedTopics(about, topicsOf(text)) })).sort((x, y) => y.shared - x.shared)
  return best && best.shared >= 2 ? `#${best.id}` : ''
}

/** newest: whether this is the issue that the page leads with */
function readList({ base, company }: NewsView, issue: PublishedIssue, newest: boolean): string {
  const { read, slug } = issue
  if (read.headlines.length === 0) return ''
  const last = newest ? 'the latest' : 'an earlier'
  const helped = read.headlines.filter((h) => h.mark === 'help').length
  const we = company || 'we'
  const helps = helped === 0 ? '' : `<br>The highlighted ${helped === 1 ? 'one is' : 'ones are'} where ${esc(we)} can help.`
  const line = ({ title, mark }: PublishedIssue['read']['headlines'][number]) => {
    if (!mark) return esc(title)
    const tag = mark === 'help' ? 'mark' : 'strong'
    return `<a href="${esc(`${base}/${slug}${placeOf(title, issue)}`)}"><${tag}>${esc(title)}</${tag}></a>`
  }
  return `<div class="read"><h2>For ${last} issue, we read ${read.count.toLocaleString('en')} article${read.count === 1 ? '' : 's'}</h2>
<p><strong>Bold</strong> ones made it into the issue.${helps}</p>
<ul>${read.headlines.map((h) => `<li>${line(h)}</li>`).join('')}</ul>
<a class="go" href="${esc(`${base}/${slug}`)}">Read ${last} issue</a></div>`
}

/** How many past issues the front page lists before it leads to the rest */
const RECENT = 6

/** Too many for the front page, so there is a page with all of them to lead to */
const hasArchive = (issues: PublishedIssue[]) => issues.length > RECENT + 1
const archiveLink = ({ base }: NewsView) => `<a class="go" href="${esc(`${base}/issues`)}">All issues</a>`

/** The front page: what it is, the newest issue, the form to get the next one, past issues, and who makes it */
export function renderPage(view: NewsView, issues: PublishedIssue[]): string {
  const { page, base, name, photo, every } = view
  const defaults = pageDefaults(page, every)
  const intro = page.intro || defaults.intro
  const [latest, ...past] = issues
  // Not every article comes from Distill's reading
  const regular = issues.find((i) => i.read.count > 0)
  const list = regular ? readList(view, regular, regular === latest) : ''
  const who = page.author ? `<p><strong>${esc([page.author, page.role].filter(Boolean).join(', '))}.</strong>${page.bio ? ` ${esc(page.bio)}` : ''}</p>` : page.bio ? typed(page.bio) : ''
  const body = [
    // Until there is something to read, signing up is all there is to do
    `<section class="w hero one"><div><h1>${esc(name)}</h1><p class="lead">${esc(intro)}</p>${latest ? '' : signUp(view)}</div></section>`,
    latest
      ? `<section class="latest"><div class="w"><div>${seriesOf(view, latest)}<p class="date">${latest.label ? esc(latest.label) : 'Latest issue'}, ${date(latest.at)}</p><h2>${esc(latest.headline)}</h2><p class="under">${esc(plainOpening(latest.intro))}</p><a class="btn" href="${esc(`${base}/${latest.slug}`)}">Read this issue</a></div><div class="side">${latest.topic?.picture ? `<a class="shot" href="${esc(`${base}/${latest.slug}`)}">${topicImage(base, latest.topic)}</a>` : ''}<ul>${partsOf(latest).map((i) => `<li>${a(`${base}/${latest.slug}#${i.id}`, i.title)}</li>`).join('')}</ul></div></div></section>`
      : '',
    latest ? `<section class="w hero${list ? '' : ' one'}"><div><h2>Get the next one by email</h2>${signUp(view)}</div>${list}</section>` : '',
    past.length > 0
      ? `<section class="w past"><h2>Past issues</h2>${past.slice(0, RECENT).map((i) => `<a href="${esc(`${base}/${i.slug}`)}"><span>${dated(i)}${seriesOf(view, i, 'b')}</span><h3>${esc(i.headline)}</h3></a>`).join('')}${hasArchive(issues) ? archiveLink(view) : ''}</section>`
      : '',
    `<section class="w how${photo ? '' : ' one'}">${photo ? `<img src="${esc(`${base}/${photo}`)}" alt="${esc(page.author)}" width="200" height="200">` : ''}<div><h2>Who picks the stories</h2>${who}${typed(page.how || defaults.how)}</div></section>`,
  ].join('\n')
  return shell(view, { title: name, description: intro }, body)
}

/** Every issue, newest first, under its month. Each names its stories, which say more than its date does. */
export function renderArchive(view: NewsView, issues: PublishedIssue[]): string {
  const { base, name } = view
  const months = new Map<string, PublishedIssue[]>()
  for (const issue of issues) {
    const month = new Date(issue.at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    months.set(month, [...(months.get(month) ?? []), issue])
  }
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const row = (issue: PublishedIssue) => {
    const { slug, at, label, headline } = issue
    return `<li class="issue"><span>${day(at)}${label ? `, ${esc(label)}` : ''}${seriesOf(view, issue, 'b')}</span><div><h3>${a(`${base}/${slug}`, headline)}</h3><ul>${partsOf(issue).map((i) => `<li>${a(`${base}/${slug}#${i.id}`, i.title)}</li>`).join('')}</ul></div></li>`
  }
  const body = `<section class="w archive"><p class="date">${a(base, name)}</p><h1>All issues</h1>
${issues.length === 0 ? '<p class="lead">There are no issues yet.</p>' : [...months].map(([month, list]) => `<div class="month"><h2>${month}</h2><ul>${list.map(row).join('')}</ul></div>`).join('\n')}
<a class="btn" href="${esc(base)}">Get the next one by email</a></section>`
  return shell(view, { title: `All issues | ${name}`, description: `Every issue of ${name}, newest first.`, path: '/issues' }, body)
}

type Story = PublishedIssue['items'][number]

/** A picture of the product goes under how it helps and any other under the title, as in the email */
function storyParts({ base, company }: NewsView, i: Story): string {
  const product = i.picture?.kind === 'product'
  const image = i.picture ? `<p><img src="${esc(`${base}${i.picture.path}`)}" alt="${esc(i.picture.alt)}" loading="lazy"></p>` : ''
  const help = i.help ? `<p><strong>${esc(helpLabel(company))}:</strong> ${esc(i.help)}${i.helpPage ? ` ${a(i.helpPage, 'See how it works')}` : ''}</p>${product ? image : ''}` : ''
  return `<h2>${esc(i.title)}</h2>${product ? '' : image}<p>${esc(i.what)}</p>${i.why ? `<p><strong>Why it matters:</strong> ${esc(i.why)}</p>` : ''}${help}${sourceLine(i.sources)}`
}

const helpLabel = (company: string) => (company ? `How ${company} helps` : 'How we help')

const takeHeading = ({ page }: NewsView, { takeBy, topic }: PublishedIssue) => topic?.takeHeading || takeTitle(takeBy?.name ?? page.author)

function takeHead(view: NewsView, issue: PublishedIssue): string {
  const { base } = view
  const { takeBy } = issue
  const heading = `<h3>${esc(takeHeading(view, issue))}</h3>`
  if (!takeBy) return heading
  return `<div class="who">${takeBy.photo ? `<img src="${esc(`${base}/headshot/${takeBy.photo}`)}" alt="" width="64" height="64">` : ''}<div>${heading}${fullName(takeBy.name) ? `<p>${esc(takeBy.name)}</p>` : ''}</div></div>`
}

const correctionNote = ({ correction }: PublishedIssue) => (correction ? `<div class="fix"><p><strong>Correction</strong></p>${typed(correction)}</div>` : '')

/** How many other issues one leads to */
const MORE = 3

const topicImage = (base: string, { picture }: PublishedTopic, attributes = '') => (picture ? `<p><img src="${esc(`${base}${picture.path}`)}" alt="${esc(picture.alt)}"${attributes}></p>` : '')

/** One story in blocks, with the take after it and the rest after that, as in the email */
function topicBody({ base }: NewsView, topic: PublishedTopic, take: string): string {
  const block = ({ title, text }: Block, id = '') =>
    `<section class="story prose"${id ? ` id="${esc(id)}"` : ''}>${title ? `<h2>${esc(title)}</h2>` : ''}${formatted(text, { heading: 'h3', firstName: NO_NAME, base })}</section>`
  const ids = partIds(headedParts(topic))
  const linked = (b: Block) => block(b, b.title && ids.shift())
  return [
    topic.picture ? `<div class="story-picture">${topicImage(base, topic)}</div>` : '',
    // In the order of headedParts, which other pages and the email link to
    ...blocksOf(topic.story).map(linked),
    take,
    ...blocksOf(topic.nearby).map(linked),
    ...[topic.moment, topic.links, topic.signoff].flatMap((text) => blocksOf(text).map((b) => block(b))),
  ].join('\n')
}

/** Each paragraph has the look itself, and a picture its style, for a company's own site with styles of its own */
const opening = (intro: string, base: string) =>
  `<div class="lead prose">${formatted(intro, { heading: 'h3', firstName: NO_NAME, base, styles: { img: 'display:block;max-width:100%;height:auto;border-radius:6px;margin-top:20px;' } }).replaceAll('<p>', '<p class="lead">')}</div>`

/** An opening for where nothing can be formatted */
const plainOpening = (intro: string) => plainWords(intro).replace(/\s+/g, ' ')

/** Its series and date, over the headline */
const overHeadline = (view: NewsView, issue: PublishedIssue) =>
  `${seriesOf(view, issue)}<p class="date">${issue.label ? `${esc(issue.label)}, ${date(issue.at)}` : `${a(view.base, view.name)}, ${dated(issue)}`}</p>`

const byline = ({ page, base, photo }: NewsView) =>
  page.author
    ? `<div class="by">${photo ? `<img src="${esc(`${base}/${photo}`)}" alt="" width="44" height="44">` : ''}<span><strong>${esc(page.author)}</strong>${page.role ? `<br>${esc(page.role)}` : ''}</span></div>`
    : ''

/** One issue in full. issues: every one on the page, to lead to a few others. */
export function renderIssue(view: NewsView, issue: PublishedIssue, issues: PublishedIssue[] = []): string {
  const others = issues.filter((i) => i !== issue).slice(0, MORE)
  const { page, base, name, company } = view
  const path = `/${issue.slug}`
  // The email links here too, and the site around it may have a header that stays in view
  const take = issue.take ? `<aside class="take" id="${TAKE_ID}" style="scroll-margin-top:96px">${takeHead(view, issue)}${formatted(issue.take, { heading: 'h4', firstName: NO_NAME, base })}</aside>` : ''
  const ids = partIds(issue.items)
  const stories = issue.items.map((i, n) => `<section class="story" id="${esc(ids[n])}">${storyParts(view, i)}</section>`)
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: issue.headline,
    description: plainOpening(issue.intro),
    ...(issue.series ? { articleSection: issue.series.name } : {}),
    datePublished: issue.at,
    ...(issue.editedAt ? { dateModified: issue.editedAt } : {}),
    mainEntityOfPage: `${base}${path}`,
    ...(page.author ? { author: { '@type': 'Person', name: page.author } } : {}),
    ...(company ? { publisher: { '@type': 'Organization', name: company } } : {}),
  }
  const body = `<article>${overHeadline(view, issue)}<h1>${esc(issue.headline)}</h1>${opening(issue.intro, base)}${byline(view)}${correctionNote(issue)}
${issue.topic ? topicBody(view, issue.topic, take) : [take, ...stories].join('\n')}
${issue.also.length > 0 ? `<section class="story" id="${ALSO_ID}"><h2>Also worth knowing</h2>${issue.also.map((f) => `<p>${esc(f.text)}</p>${sourceLine(f.sources)}`).join('')}</section>` : ''}
<div class="end"><h2>Get the next one by email</h2>${signUp(view)}</div>
${others.length > 0 ? `<nav class="more" aria-label="More issues"><h2>More issues</h2><ul>${others.map((o) => `<li>${a(`${base}/${o.slug}`, o.headline)}</li>`).join('')}</ul>${hasArchive(issues) ? archiveLink(view) : ''}</nav>` : ''}</article>`
  return shell(
    view,
    { title: `${issue.headline} | ${issue.label ?? name}`, description: plainOpening(issue.intro), path, head: `<meta property="og:type" content="article"><script type="application/ld+json">${json(article)}</script>\n` },
    body,
  )
}

/** What typing needs on top of the page's own styles. The editor makes its own tags, so those get the looks that the page gives to others. */
const EDIT_CSS = `h1 div,h3 div{min-height:1em}.lead .ProseMirror>:not(:first-child){margin-top:20px}.lead .ProseMirror :is(h1,h2,h4,h5,h6){font:var(--weight) 21px/1.25 var(--head)}.lead img{display:block;max-width:100%;height:auto;border-radius:6px}
[contenteditable]{outline:0;border-radius:3px;transition:background .15s,box-shadow .15s}[contenteditable=true]{cursor:text}[contenteditable=true]:is(:hover,:focus){background:color-mix(in srgb,currentColor 5%,transparent);box-shadow:0 0 0 8px color-mix(in srgb,currentColor 5%,transparent)}
[data-empty]{position:relative}[data-empty]:before{content:attr(data-label);position:absolute;inset:0 0 auto;opacity:.5;pointer-events:none}
.ProseMirror{position:relative;white-space:break-spaces;overflow-wrap:break-word}.ProseMirror img{cursor:pointer}.ProseMirror-selectednode{outline:3px solid var(--ink);outline-offset:3px}img.ProseMirror-separator{display:inline!important;width:0!important;height:0!important;margin:0!important}
.blank{display:grid}.blank>*{grid-area:1/1}.blank>.hint{opacity:.5;pointer-events:none;z-index:1}.blank .ProseMirror{height:100%}
.story .ProseMirror>h2:not(:first-child){margin-top:28px;padding-top:28px;border-top:1px solid var(--line)}.story .ProseMirror :is(h1,h4,h5,h6){margin-top:18px;font:var(--weight) 21px/1.25 var(--head)}.ProseMirror li>p:first-child{margin-top:0}
.take .ProseMirror :is(h1,h2,h3,h4){margin:18px 0 0;font:bold 18px/1.3 var(--text);letter-spacing:0}
.pic{position:relative;min-height:60px}.pic.none{border:2px dashed var(--line);border-radius:6px;padding:16px}.tools{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.pic:not(.none) .tools{position:absolute;inset:12px 12px auto}
.tool{flex:none;display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border:1px solid rgba(0,0,0,.2);border-radius:6px;background:#fff;color:#141414;font:600 14px var(--text);cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.15)}.tool:focus-within{outline:3px solid var(--ink);outline-offset:2px}.tool:is(:disabled,.off){opacity:.55;cursor:default}.tool input{position:absolute;opacity:0;width:1px;height:1px}.tools span{font-size:14px;background:#fff;color:#141414;border-radius:6px;padding:4px 8px}`

/** The parts of an article that are typed on its page, in the order of renderIssue */
export const EDIT_SLOTS = ['headline', 'intro', 'correction', 'picture', 'story', 'take', 'nearby', 'moment', 'links', 'signoff'] as const

/** The page of an article with room in place of its words, where the editor puts boxes to type in. It has none of the words, so it stays as it is while they change. */
export function renderForEditing(view: NewsView, issue: Pick<PublishedIssue, 'at' | 'label' | 'series'>): string {
  const slot = (tag: string, name: (typeof EDIT_SLOTS)[number], look = '') => `<${tag}${look && ` class="${look}"`} data-slot="${name}"></${tag}>`
  const part = (name: (typeof EDIT_SLOTS)[number]) => slot('section', name, 'story prose')
  const body = `<article><div inert>${overHeadline(view, { ...issue, slug: '', headline: '', intro: '', items: [], also: [], read: { count: 0, headlines: [] } })}</div>${slot('h1', 'headline')}${slot('div', 'intro', 'lead prose')}<div inert>${byline(view)}</div>${slot('div', 'correction')}
${slot('div', 'picture', 'story-picture')}${part('story')}${slot('aside', 'take', 'take')}${part('nearby')}${part('moment')}${part('links')}${part('signoff')}
<div class="end" inert><h2>Get the next one by email</h2>${signUp(view)}</div></article>`
  return shell(view, { title: 'Article', description: '', index: false, head: `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; form-action 'none'">\n` }, body)
    .replace('</style>', `${EDIT_CSS}</style>`)
    .replace('<header class="site">', '<header class="site" inert>')
    .replace('<footer class="foot">', '<footer class="foot" inert>')
}

/** A short answer to something the reader did. The comments tell Cloudflare, which a company's own site may use, not to swap the reader's address for "[email protected]". */
export function renderMessage(view: NewsView, title: string, text: string, form = ''): string {
  return shell(view, { title: `${title} | ${view.name}`, description: text, path: '/join', index: false }, `<div class="message"><h1>${esc(title)}</h1><p class="lead"><!--email_off-->${esc(text)}<!--/email_off--></p>${form}</div>`)
}

/** The longest first name the form takes */
export const NAME_MAX = 60

/** Asked here and not in the first form, where every extra box costs sign-ups */
export const confirmForm = ({ base }: NewsView, token: string) =>
  `<form method="post" action="${esc(`${base}/confirm`)}"><input type="hidden" name="t" value="${esc(token)}"><label for="first-name">First name (optional)</label><input id="first-name" name="firstName" maxlength="${NAME_MAX}" autocomplete="given-name"><button class="btn">Yes, sign me up</button></form>`

/** Plain headings, text and links, to paste into a blog on any site. Its title goes in the blog's own title box. */
export function renderForPasting(view: NewsView, issue: PublishedIssue): string {
  const { page, base, name } = view
  const h2 = (text: string) => `<h2>${esc(text)}</h2>`
  const text = (markdown: string) => blocksOf(markdown).map((b) => (b.title ? h2(b.title) : '') + formatted(b.text, { heading: 'h3', firstName: NO_NAME, base }))
  const { topic } = issue
  return [
    formatted(issue.intro, { heading: 'h3', firstName: NO_NAME, base }),
    correctionNote(issue).replace(' class="fix"', ''),
    ...(topic ? [topicImage(base, topic), ...text(topic.story)] : []),
    issue.take ? h2(takeHeading(view, issue)) + (issue.takeBy?.photo ? `<p><img src="${esc(`${base}/headshot/${issue.takeBy.photo}`)}" alt="${esc(issue.takeBy.name)}" width="96" height="96"></p>` : '') + formatted(issue.take, { heading: 'h3', firstName: NO_NAME, base }) : '',
    ...(topic ? [topic.nearby, topic.moment, topic.links, topic.signoff].flatMap(text) : []),
    ...issue.items.map((i) => storyParts(view, i).replace(' class="src"', '').replace(' loading="lazy"', '')),
    issue.also.length > 0 ? h2('Also worth knowing') + issue.also.map((f) => `<p>${esc(f.text)}</p>${sourceLine(f.sources).replace(' class="src"', '')}`).join('') : '',
    page.on ? `<p>${a(base, `Get ${name} by email`)}</p>` : '',
  ].join('\n')
}

export function renderSitemap({ base }: NewsView, issues: PublishedIssue[]): string {
  const url = (loc: string, at?: string) => `<url><loc>${esc(loc)}</loc>${at ? `<lastmod>${at.slice(0, 10)}</lastmod>` : ''}</url>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${url(base, issues[0]?.at)}${hasArchive(issues) ? url(`${base}/issues`, issues[0].at) : ''}${issues.map((i) => url(`${base}/${i.slug}`, i.editedAt ?? i.at)).join('')}</urlset>`
}
