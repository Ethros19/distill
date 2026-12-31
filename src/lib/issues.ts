import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { appUrl } from './app-url'
import { db } from './db'
import type { EmailDesign } from './email-design'
import { allExtras, asNewsletter, getExtra } from './extra-store'
import type { NewsView } from './news-html'
import { applyEdit, sharedTopics, topicsOf, type Headline, type IssueEdit, type PageSettings, type Picture, type PublishedIssue } from './newsletter-page'
import { allEdits, lastEdit, type Known, type LastEdit } from './last-edit'
import { slugOf } from './issue-address'
import { NEXT_ID } from './next-id'
import { newsStart } from './send-time'
import { readNext, type Next } from './next-store'
import { allSavedIssues, draftRun, getPage, getSavedIssue, photoVersion, saveIssue, type SavedIssue } from './page-store'
import { seriesMark, storyExtras, topicPicture, type StoryExtras } from './story-pictures'
import { isTopicWeek, type TopicIssue } from './topic-issue'
import { authorNow } from './people'
import { inputs, syntheses, type Synthesis } from './schema'
import { ARTICLE_SOURCES } from './source-roles'
import { getEmailBrand, getEmailDesign, publicLinks } from './weekly-email'

/**
 * Issues on the public page. Everything here comes from the newsletter, which
 * is written to be published, and from the titles of published articles. The
 * rest of a synthesis, with its calls and customers, is never read.
 */

const SHOWN = 9
const TITLE_MAX = 90

interface Article {
  id: string
  title: string
  stream: string | null
  feedUrl: string | null
}

const host = (url: string | null) => (url && URL.canParse(url) ? new URL(url).hostname : '')
const tidy = (title: string) => {
  const line = title.replace(/\s+/g, ' ').trim()
  return line.length <= TITLE_MAX ? line : `${line.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`
}

/**
 * A newsletter covers many stories under the title of one, so its title can be
 * about something else. A story then goes by its own title.
 */
function titleFor({ title, what, text, market }: Story, byId: Map<string, Article>): string {
  const about = topicsOf(`${title ?? ''} ${what ?? ''} ${text ?? ''}`)
  const shared = (candidate: string) => sharedTopics(topicsOf(candidate), about)
  const best = market.flatMap((id) => byId.get(id)?.title ?? []).sort((a, b) => shared(b) - shared(a))[0]
  if (best === undefined) return ''
  return tidy(shared(best) >= 2 ? best : (title ?? '').replace(/\.$/, ''))
}

interface Story {
  title?: string
  what?: string
  /** A story told in one sentence has no title */
  text?: string
  market: string[]
  help?: string
}

/** A short list to show what was read: the stories that were used, among some that weren't */
export function pickHeadlines(articles: Article[], stories: Story[]): Headline[] {
  const byId = new Map(articles.map((a) => [a.id, a]))
  const seen = new Set<string>()
  const fresh = (title: string) => title.length > 11 && !/^https?:/.test(title) && !seen.has(title.toLowerCase()) && !!seen.add(title.toLowerCase())
  const cited = new Set(stories.flatMap((s) => s.market))
  const used: Headline[] = []
  for (const story of stories) {
    // One line for each story, however many articles it came from
    const title = titleFor(story, byId)
    if (used.length < SHOWN - 3 && fresh(title)) used.push({ title, mark: story.help ? 'help' : 'in' })
  }

  // Others from the topics this issue drew on most, and from as many publications as possible
  const weight = new Map<string | null, number>()
  for (const { market } of stories) for (const stream of new Set(market.map((id) => byId.get(id)?.stream ?? null))) weight.set(stream, (weight.get(stream) ?? 0) + 1)
  const main = Math.max(0, ...weight.values())
  const rank = ({ stream }: Article) => (!stream || !weight.has(stream) ? 2 : weight.get(stream)! * 2 >= main ? 0 : 1)
  const pool = articles.filter((a) => !cited.has(a.id))
  const others: Headline[] = []
  const hosts = new Set<string>()
  for (const [level, repeat] of [[0, false], [0, true], [1, false], [1, true], [2, false], [2, true]] as const) {
    for (const a of pool) {
      if (used.length + others.length >= SHOWN) break
      if (rank(a) !== level || (!repeat && hosts.has(host(a.feedUrl)))) continue
      const title = tidy(a.title)
      if (!fresh(title)) continue
      hosts.add(host(a.feedUrl))
      others.push({ title })
    }
  }

  const mixed: Headline[] = []
  while (used.length > 0 || others.length > 0) {
    if (others.length > 0) mixed.push(others.shift()!)
    if (used.length > 0) mixed.push(used.shift()!)
  }
  return mixed
}

type Run = Pick<Synthesis, 'id' | 'periodStart' | 'periodEnd' | 'createdAt'> & {
  newsletter: NonNullable<NonNullable<Synthesis['overview']>['newsletter']>
  /** Only for an extra issue */
  label?: string
}

/** Only the part of a synthesis that is meant to be published */
const RUN = {
  id: syntheses.id,
  periodStart: syntheses.periodStart,
  periodEnd: syntheses.periodEnd,
  createdAt: syntheses.createdAt,
  newsletter: sql<Run['newsletter']>`${syntheses.overview} -> 'newsletter'`,
}
const hasNewsletter = sql`jsonb_typeof(${syntheses.overview} -> 'newsletter') = 'object'`

/** One that isn't in a draft yet */
function runOf({ issue }: Next): Run {
  const at = new Date()
  return { id: NEXT_ID, periodStart: at, periodEnd: at, createdAt: new Date(issue.savedAt), newsletter: asNewsletter(issue) }
}

async function getRun(id: string): Promise<Run | null> {
  if (id === NEXT_ID) {
    const next = await readNext()
    return next && runOf(next)
  }
  const [run] = await db.select(RUN).from(syntheses).where(and(eq(syntheses.id, id), hasNewsletter)).limit(1)
  if (run) return run
  const extra = await getExtra(id)
  if (!extra?.issue?.headline) return null
  const createdAt = new Date(extra.createdAt)
  return { id, periodStart: createdAt, periodEnd: createdAt, createdAt, label: extra.label, newsletter: asNewsletter(extra.issue) }
}

const pictureOf = ({ picture }: StoryExtras = {}): { picture?: Picture } => (picture ? { picture: { kind: picture.kind, path: picture.src, alt: picture.alt } } : {})

/** What a person wrote, which stays whatever happens to the page */
const written = ({ take, takeHeading, by }: SavedIssue): SavedIssue => (take ? { take, ...(takeHeading ? { takeHeading } : {}), ...(by ? { by } : {}) } : {})

/** Everything read for this issue, newest first */
const articlesFor = (run: Run, { newsletter: rhythm }: EmailDesign): Promise<Article[]> =>
  db
    // One added by hand can start with anything, so its first line isn't shown as a title
    .select({ id: inputs.id, title: sql<string>`case when ${inputs.source} = 'rss' or ${inputs.feedSourceId} is not null then split_part(${inputs.rawContent}, chr(10), 1) else '' end`, stream: inputs.stream, feedUrl: inputs.feedUrl })
    .from(inputs)
    .where(and(inArray(inputs.source, ARTICLE_SOURCES), eq(inputs.status, 'processed'), gte(inputs.createdAt, newsStart(run, rhythm)), lt(inputs.createdAt, run.periodEnd)))
    .orderBy(desc(inputs.createdAt))

const takeOf = async (saved: SavedIssue) => (saved.take ? { take: saved.take, ...(saved.by ? { takeBy: await authorNow(saved.by) } : {}) } : {})

/** The same for an issue about one story */
async function freezeTopic(run: Run, issue: TopicIssue, design: EmailDesign, at: string, saved: SavedIssue): Promise<PublishedIssue> {
  const picture = topicPicture(issue, design, '')
  const series = seriesMark(issue, design, '')
  // An extra issue doesn't come from one week's reading, so it doesn't say how much was read
  const articles = run.label ? [] : await articlesFor(run, design)
  const { headline, intro, story, nearby, moment, links, signoff } = issue
  // One line for each article behind it
  const stories = issue.sources.map((s) => ({ title: s.title, market: [s.id] }))
  return {
    slug: await slugOf(run.id, headline),
    at,
    ...(run.label ? { label: run.label } : {}),
    ...(series ? { series } : {}),
    headline,
    intro,
    ...(await takeOf(saved)),
    items: [],
    also: [],
    topic: { story, nearby, moment, links, signoff, ...(picture ? { picture: { kind: picture.kind, path: picture.src, alt: picture.alt } } : {}), ...(saved.take && saved.takeHeading ? { takeHeading: saved.takeHeading } : {}) },
    read: { count: articles.length, headlines: run.label ? [] : pickHeadlines(articles, stories) },
  }
}

/** The issue as readers of the email get it, with the same parts switched on */
async function freeze(run: Run, design: EmailDesign, at: string, saved: SavedIssue): Promise<PublishedIssue> {
  const { newsletter } = run
  if (isTopicWeek(newsletter)) return freezeTopic(run, newsletter.issue, design, at, saved)
  const { newsletter: set } = design
  const shown = newsletter.items.slice(0, set.stories).map((item) => ({ ...item, help: set.help ? item.help : undefined }))
  const also = set.also ? newsletter.also : []
  const [links, extras, articles] = await Promise.all([
    publicLinks({ items: shown, also }),
    storyExtras({ items: shown }, design, ''),
    articlesFor(run, design),
  ])
  const sources = (ids: string[]) => (set.sources ? ids.flatMap((id) => links.get(id) ?? []) : [])
  return {
    slug: await slugOf(run.id, newsletter.headline),
    at,
    headline: newsletter.headline,
    intro: newsletter.intro,
    ...(await takeOf(saved)),
    items: shown.map(({ title, what, why, help, market }, i) => ({
      title,
      what,
      ...(set.why ? { why } : {}),
      ...(help ? { help, ...(extras[i]?.page ? { helpPage: extras[i].page } : {}) } : {}),
      ...pictureOf(extras[i]),
      sources: sources(market),
    })),
    also: also.map(({ text, market }) => ({ text, sources: sources(market) })),
    read: { count: articles.length, headlines: pickHeadlines(articles, [...shown, ...also]) },
  }
}

/** Puts an issue on the page, from this moment on. One that readers can already see stays there when its email is scheduled. False when there is no such newsletter. */
export async function publishIssue(id: string, at = new Date().toISOString(), scheduled = false): Promise<boolean> {
  const [run, saved, design] = await Promise.all([getRun(id), getSavedIssue(id), getEmailDesign()])
  if (!run) return false
  // Someone put this one on the page and corrected it before the email went out
  if (saved.page?.editedAt) return true
  const stays = scheduled && saved.page !== undefined && !saved.page.scheduled
  const from = stays ? saved.page!.at : at
  // Its corrections were kept when it came off
  const page = saved.edited ? { ...saved.edited, at: from } : await freeze(run, design, from, saved)
  await saveIssue(id, { ...written(saved), page: { ...page, ...(scheduled && !stays ? { scheduled } : {}) } })
  return true
}

/** Puts an issue on the page by hand, under the day it was written, so older ones added later stay in order */
export async function publishByHand(id: string): Promise<boolean> {
  const [run, saved] = await Promise.all([getRun(id), getSavedIssue(id)])
  if (saved.deleted) return false
  if (saved.edited) {
    await saveIssue(id, { ...written(saved), page: saved.edited })
    return true
  }
  return run ? publishIssue(id, saved.page && !saved.page.scheduled ? saved.page.at : run.createdAt.toISOString()) : false
}

/** Takes an issue off the page. By hand, it stays off. Its corrections are kept either way. */
export async function unpublishIssue(id: string, byHand: boolean): Promise<void> {
  const saved = await getSavedIssue(id)
  const { page = saved.edited } = saved
  await saveIssue(id, { ...written(saved), ...(byHand ? { off: true } : {}), ...(page?.editedAt ? { edited: page } : {}), ...(isLive(page) ? { slug: page.slug } : saved.slug ? { slug: saved.slug } : {}) })
}

const isLive = (page: PublishedIssue | undefined, now = Date.now()): page is PublishedIssue => page !== undefined && Date.parse(page.at) <= now

/** An issue the public can see now, to change. Null for any other: the email decides what those say. */
export async function liveIssue(id: string): Promise<PublishedIssue | null> {
  const { page } = await getSavedIssue(id)
  return isLive(page) ? page : null
}

/** Corrects an issue that is on the page. The email that went out stays as it was. was: when the copy being changed was last changed. */
export async function editIssue(id: string, edit: IssueEdit, was: string | null): Promise<{ editedAt: string } | 'gone' | 'changed'> {
  const saved = await getSavedIssue(id)
  if (!isLive(saved.page)) return 'gone'
  if ((saved.page.editedAt ?? null) !== was) return 'changed'
  const editedAt = new Date().toISOString()
  await saveIssue(id, { ...saved, page: { ...applyEdit(saved.page, edit), editedAt } })
  return { editedAt }
}

/** Keeps the page in step with a newsletter that was sent, scheduled or cancelled, in Distill or in Resend */
export async function followBroadcast(id: string, broadcast: { status: string; scheduled_at: string | null; sent_at: string | null }): Promise<void> {
  const { page, off } = await getSavedIssue(id)
  const time = (value: string | null) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null)
  if (broadcast.status === 'draft' || broadcast.status === 'canceled') {
    if (page?.scheduled) await unpublishIssue(id, false)
  } else if (off) {
    return
  } else if (broadcast.status === 'scheduled') {
    const at = time(broadcast.scheduled_at)
    if (at && (!page || (page.scheduled && page.at !== at))) await publishIssue(id, at, true)
  } else if (['queued', 'sending', 'sent'].includes(broadcast.status)) {
    const at = time(broadcast.sent_at) ?? new Date().toISOString()
    if (!page) await publishIssue(id, at)
    else if (page.scheduled && Date.parse(page.at) > Date.now()) await saveIssue(id, { ...(await getSavedIssue(id)), page: { ...page, at, scheduled: undefined } })
  }
}

/** What the public can see now, newest first */
export async function publicIssues(now = Date.now()): Promise<PublishedIssue[]> {
  return [...(await allSavedIssues()).values()].flatMap(({ page }) => (page && Date.parse(page.at) <= now ? [page] : [])).sort((a, b) => b.at.localeCompare(a.at))
}

export interface IssueRow {
  id: string
  headline: string
  /** What an extra issue is called */
  label?: string
  /** When it went on the page, or when it was written */
  date: string
  state: 'live' | 'scheduled' | 'off'
  /** Someone took it off, so sending it doesn't put it back */
  removed?: boolean
  /** Its page was deleted, so the Web page tab leaves it out */
  deleted?: boolean
  slug?: string
  /** Missing when that isn't known */
  last?: LastEdit
}

/** Recent newsletters, the one that waits for Monday, and every one on the page */
export async function listIssues(now = Date.now()): Promise<IssueRow[]> {
  const [runs, saved, extras, next, edits] = await Promise.all([recentRuns(), allSavedIssues(), allExtras(), readNext(), allEdits()])
  const labels = new Map(extras.map((e) => [e.id, e.label]))
  const rows = new Map<string, IssueRow>(runs.filter((r) => !r.unwritten).map((r) => [r.id, { id: r.id, headline: r.headline, date: r.createdAt.toISOString(), state: 'off' }]))
  if (next) rows.set(NEXT_ID, { id: NEXT_ID, headline: next.issue.headline, date: next.issue.savedAt, state: 'off' })
  for (const { id, issue, createdAt } of extras) if (issue?.headline) rows.set(id, { id, headline: issue.headline, date: createdAt, state: 'off' })
  for (const [id, { page, edited, off, deleted }] of saved) {
    if (edited) rows.set(id, { id, headline: edited.headline, date: edited.at, state: 'off' })
    if (page) rows.set(id, { id, headline: page.headline, date: page.at, slug: page.slug, state: Date.parse(page.at) <= now ? 'live' : 'scheduled' })
    const row = rows.get(id)
    if (row && off && !page) row.removed = true
    if (row && deleted && !page) row.deleted = true
  }
  const known = new Map<string, Known>([
    ...runs.map((r) => [r.id, { issue: r.issue, writtenAt: r.rewrittenAt ?? r.createdAt.toISOString() }] as const),
    ...extras.map((e) => [e.id, { issue: e.issue, writtenAt: e.createdAt }] as const),
    ...(next ? [[NEXT_ID, { issue: next.issue, writtenAt: next.issue.writtenAt }] as const] : []),
  ])
  const lastOf = (id: string): LastEdit | undefined => {
    const { page, edited } = saved.get(id) ?? {}
    const correctedAt = (page ?? edited)?.editedAt
    const about = known.get(id)
    // An old one that is only on the page doesn't say when it was written
    const writtenAt = about?.writtenAt ?? correctedAt ?? edits.get(id)?.at
    return writtenAt ? lastEdit(edits.get(id), { ...about, writtenAt, correctedAt }) : undefined
  }
  return [...rows.values()].map((row) => ({ ...row, ...(labels.has(row.id) ? { label: labels.get(row.id) } : {}), last: lastOf(row.id) })).sort((a, b) => b.date.localeCompare(a.date))
}

/** The one that is being worked on, or the newest weekly one */
export const newestIssue = (rows: IssueRow[], draft: string | null): IssueRow | undefined => rows.find((r) => r.id === draft) ?? rows.find((r) => !r.label && r.id !== NEXT_ID) ?? rows[0]

/** Newsletters written lately, newest first. unwritten: its topic hasn't been chosen, so there is nothing to read yet. */
const recentRuns = () => db.select({ id: syntheses.id, createdAt: syntheses.createdAt, rewrittenAt: sql<string | null>`${syntheses.overview} #>> '{newsletter,rewrittenAt}'`, issue: sql<Known['issue']>`case when ${syntheses.overview} #>> '{newsletter,format}' = 'topic' then ${syntheses.overview} #> '{newsletter,issue}' end`, unwritten: sql<boolean>`coalesce(${syntheses.overview} #>> '{newsletter,format}' = 'topic' and ${syntheses.overview} #> '{newsletter,issue}' is null, false)`, headline: sql<string>`case when ${syntheses.overview} #>> '{newsletter,format}' = 'topic' then coalesce(${syntheses.overview} #>> '{newsletter,issue,headline}', ${syntheses.overview} #>> '{newsletter,headline}') else ${syntheses.overview} #>> '{newsletter,headline}' end` }).from(syntheses).where(hasNewsletter).orderBy(desc(syntheses.createdAt)).limit(12)

/** What readers would notice. The rest, such as its address and how much was read, may differ. */
const contentOf = ({ headline, intro, take, takeBy, items, also, topic, series }: PublishedIssue) => JSON.stringify([headline, intro, take, takeBy, items, also, topic, series])

export interface PageBehind {
  /** The newsletter the page should lead with */
  headline: string
  /** The copy on the page is from before the newsletter changed */
  changed: boolean
  /** It is on the page. When it isn't, it goes on once it is sent. */
  onPage: boolean
  /** Newer ones on the page that were never the newsletter, and come off */
  extra: { id: string; headline: string }[]
}

/** The copy on the page is from before the issue changed. One corrected by hand is meant to differ. */
async function hasChanged(id: string, own: SavedIssue): Promise<boolean> {
  if (!own.page || own.page.editedAt) return false
  const [run, design] = await Promise.all([getRun(id), getEmailDesign()])
  return run !== null && contentOf(JSON.parse(JSON.stringify(await freeze(run, design, own.page.at, own)))) !== contentOf(own.page)
}

/** Of these issues, the ones that readers of the page see an older version of */
export async function changedOnPage(ids: string[]): Promise<{ id: string; headline: string }[]> {
  const found: { id: string; headline: string }[] = []
  for (const id of ids) {
    const own = await getSavedIssue(id)
    if (isLive(own.page) && (await hasChanged(id, own))) found.push({ id, headline: own.page.headline })
  }
  return found
}

/** Once its email went out, an issue that was already on the page says the same */
export async function matchSent(id: string): Promise<void> {
  const own = await getSavedIssue(id)
  if (isLive(own.page) && (await hasChanged(id, own))) await publishIssue(id, own.page.at)
}

async function compare(sent: boolean): Promise<(PageBehind & { id: string }) | null> {
  const [runs, saved, draft] = await Promise.all([recentRuns(), allSavedIssues(), draftRun()])
  const at = draft ? runs.findIndex((r) => r.id === draft) : 0
  if (at < 0 || !runs[at]) return null
  const { id, headline } = runs[at]
  // The draft only ever moves to a newer week, so nothing after it has been sent
  const extra = runs.slice(0, at).flatMap((r) => (saved.get(r.id)?.page ? [{ id: r.id, headline: saved.get(r.id)!.page!.headline }] : []))
  const own = saved.get(id) ?? {}
  // Someone chose to have the others instead
  if (own.off) return null
  // Once it is sent, the page keeps what readers got
  const changed = !sent && (await hasChanged(id, own))
  return changed || extra.length > 0 ? { id, headline: own.page?.headline ?? headline, changed, onPage: Boolean(own.page), extra } : null
}

/** How the page differs from the newsletter, or null when they match. sent: it went out or is scheduled, so it can't change any more. */
export async function pageBehind(sent: boolean): Promise<PageBehind | null> {
  const found = await compare(sent)
  if (!found) return null
  const { headline, changed, onPage, extra } = found
  return { headline, changed, onPage, extra }
}

/** Makes the page match the newsletter. Its address and date stay. Never puts on one that hasn't been sent. */
export async function rebuildPage(sent: boolean): Promise<void> {
  const found = await compare(sent)
  if (!found) return
  const { page } = await getSavedIssue(found.id)
  if (found.changed && page) await publishIssue(found.id, page.at, page.scheduled)
  // Not "by hand", so they still go on if they are sent one day
  for (const { id } of found.extra) await unpublishIssue(id, false)
}

/** An issue as it is, or as it would be, on the page. The current newsletter when no id is given. */
export async function draftIssue(id?: string): Promise<PublishedIssue | null> {
  const wanted = id ?? (await draftRun()) ?? (await recentRuns())[0]?.id
  if (!wanted) return null
  // What waits for Monday has its take beside it, and can't be on the page yet
  const [run, saved, design] = await Promise.all([getRun(wanted), wanted === NEXT_ID ? readNext().then((next): SavedIssue => (next ? { take: next.take, takeHeading: next.takeHeading, by: next.by } : {})) : getSavedIssue(wanted), getEmailDesign()])
  return saved.page ?? saved.edited ?? (run ? freeze(run, design, new Date().toISOString(), saved) : null)
}

/** What goes on the page once the email is approved, with changes that the page doesn't have yet. Null when it won't be there. settled: its email went out or is scheduled. */
export async function comingIssue(which: string | Next, settled = false): Promise<PublishedIssue | null> {
  const design = await getEmailDesign()
  const now = new Date().toISOString()
  if (typeof which !== 'string') return freeze(runOf(which), design, now, { take: which.take, takeHeading: which.takeHeading, by: which.by })
  const [run, saved] = await Promise.all([getRun(which), getSavedIssue(which)])
  const { page, edited, off } = saved
  if (page && (settled || page.editedAt)) return page
  if (off && !page) return null
  return edited ?? (run && !(run.newsletter.format === 'topic' && !run.newsletter.issue) ? freeze(run, design, page?.at ?? now, saved) : null)
}

/** Where readers find the page */
export const pageAddress = (page: PageSettings, origin: string) => page.address || `${appUrl() ?? origin}/news`

/** Everything around the issues. Changes that aren't saved yet can be tried. */
export async function newsView(origin: string, trying?: { page: PageSettings; name: string; color: string }): Promise<NewsView> {
  const [saved, design, brand, photo] = await Promise.all([trying?.page ?? getPage(), getEmailDesign(), getEmailBrand(origin), photoVersion()])
  const company = saved.company || (brand.companyName ?? '')
  return {
    page: saved,
    base: pageAddress(saved, origin),
    name: (trying?.name ?? design.newsletter.name) || (company ? `${company} newsletter` : 'Newsletter'),
    company,
    every: design.newsletter.every,
    look: { ...design.look, ...(trying ? { color: trying.color } : {}) },
    logo: design.look.logo && brand.logoUrl ? `logo?v=${new URL(brand.logoUrl).searchParams.get('v')}` : null,
    photo: photo ? `photo?v=${photo}` : null,
  }
}
