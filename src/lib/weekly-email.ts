import { desc, eq, inArray, sql } from 'drizzle-orm'
import { appUrl } from './app-url'
import { db } from './db'
import { ISSUE, formatDateRange, renderNewsletter, renderSignals, shortName, type Brand, type NewsletterContent, type SignalsContent } from './digest'
import type { Edition } from './editions'
import { readDesign, type EmailDesign } from './email-design'
import { loadExistingWork } from './existing-work'
import { SAMPLE_NEWSLETTER, SAMPLE_SIGNALS } from './email-samples'
import { fullName, takeTitle } from './newsletter-page'
import type { Newsletter } from './overview'
import { leadsTo } from './issue-address'
import { likelyNumber } from './issue-numbers'
import { getPage, getSavedIssue, type SavedIssue } from './page-store'
import { authorNow } from './people'
import { inputs, settings, signals, syntheses, type Synthesis } from './schema'
import { newsStart } from './send-time'
import { ARTICLE_SOURCES } from './source-roles'
import { seriesMark, storyExtras, topicPicture } from './story-pictures'
import { isTopicWeek, needsTopic, type TopicIssue } from './topic-issue'
import { asNewsletter, currentArticle, type Article } from './article-store'

const DESIGN_KEY = 'email_design'

/** One finished email, still without the reader's unsubscribe link */
export interface Letter {
  subject: string
  html: string
  /** Shown as the sender in place of Distill */
  fromName?: string
  replyTo?: string
  /** The page it leads to, when it doesn't hold the whole issue */
  address?: string | null
}

export async function getEmailDesign(): Promise<EmailDesign> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, DESIGN_KEY))
  return readDesign(row?.value)
}

export async function saveEmailDesign(design: EmailDesign): Promise<void> {
  const value = JSON.stringify(design)
  await db
    .insert(settings)
    .values({ key: DESIGN_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/** Types every mail app can show. SVG isn't one, and opened by itself it could run scripts. */
const LOGO = /^data:(image\/(?:png|jpeg|gif));base64,/

/** The logo as a file: mail apps don't show images that are embedded in the page */
export async function getEmailLogo(): Promise<{ type: string; bytes: Buffer } | null> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, 'company_logo_url'))
  const type = row?.value.match(LOGO)?.[1]
  return type ? { type, bytes: Buffer.from(row.value.slice(row.value.indexOf(',') + 1), 'base64') } : null
}

export async function getEmailBrand(base: string): Promise<Brand & { logo: 'none' | 'ready' | 'unsupported' }> {
  const rows = await db.select().from(settings).where(inArray(settings.key, ['company_name', 'company_logo_url']))
  const name = rows.find((r) => r.key === 'company_name')?.value.trim() || process.env.COMPANY_NAME?.trim() || undefined
  const logo = rows.find((r) => r.key === 'company_logo_url')
  const ready = logo !== undefined && LOGO.test(logo.value)
  return {
    companyName: name,
    base,
    // Mail apps keep images for a long time, so a new logo needs a new address
    logoUrl: ready ? `${base}/email-logo?v=${logo.updatedAt.getTime()}` : null,
    logo: ready ? 'ready' : logo?.value ? 'unsupported' : 'none',
  }
}

/** Published pages behind the newsletter. Anything without one, such as an email, is left out. */
export async function publicLinks(newsletter: { items: { market: string[] }[]; also: { market: string[] }[] }): Promise<NewsletterContent['links']> {
  const ids = [...new Set([...newsletter.items, ...newsletter.also].flatMap((story) => story.market))]
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: inputs.id, source: inputs.source, feedUrl: inputs.feedUrl })
    .from(inputs)
    .where(inArray(inputs.id, ids))
  return new Map(
    rows.flatMap(({ id, source, feedUrl }) => {
      if (!ARTICLE_SOURCES.includes(source) || !feedUrl || !/^https?:\/\//.test(feedUrl) || !URL.canParse(feedUrl)) return []
      return [[id, { url: feedUrl, label: new URL(feedUrl).hostname.replace(/^www\./, '') }] as const]
    }),
  )
}

async function linksFor(newsletter: Newsletter, design: EmailDesign, base: string): Promise<Pick<NewsletterContent, 'links' | 'extras' | 'picture' | 'series'>> {
  // Its links are in the text
  if (isTopicWeek(newsletter)) return { links: new Map(), picture: topicPicture(newsletter.issue, design, base), series: seriesMark(newsletter.issue, design, base) }
  const [links, extras] = await Promise.all([publicLinks(newsletter), storyExtras(newsletter, design, base)])
  return { links, extras }
}

const headlineOf = (newsletter: Newsletter) => (isTopicWeek(newsletter) ? newsletter.issue.headline : newsletter.headline)

/** Where the email of this issue leads, or null when it holds the whole issue */
export const pageOf = (id: string, newsletter: Newsletter, origin = '', design?: EmailDesign): Promise<string | null> => leadsTo(id, headlineOf(newsletter), origin, design)

/** What the author added, and the way to past issues */
async function fromTheAuthor(saved: Pick<SavedIssue, 'take' | 'takeHeading' | 'by'>, base: string): Promise<Pick<NewsletterContent, 'take' | 'archive'>> {
  const { take, takeHeading, by } = saved
  const page = await getPage()
  const author = take && by ? await authorNow(by) : null
  return {
    ...(take ? { take: { title: takeHeading || takeTitle(author?.name ?? page.author), text: take, ...(author ? { name: takeHeading ? author.name : fullName(author.name) } : {}), ...(author?.photo ? { photo: `${base}/headshot/${author.photo}` } : {}) } } : {}),
    ...(page.on ? { archive: page.address || `${base}/news` } : {}),
  }
}

async function signalsContent(run: Synthesis): Promise<SignalsContent> {
  const rows = await db.select().from(signals).where(eq(signals.synthesisId, run.id))
  const { overview } = run
  const [work, links] = await Promise.all([
    loadExistingWork([...rows.flatMap((row) => row.relatedWork ?? []), ...(overview?.items ?? []).flatMap((item) => item.documents ?? [])]),
    overview ? publicLinks(overview) : undefined,
  ])
  return {
    periodStart: run.periodStart,
    periodEnd: run.periodEnd,
    inputCount: run.inputCount,
    overview,
    links,
    documents: work,
    signals: rows.map((row) => ({
      id: row.id,
      statement: row.statement,
      reasoning: row.reasoning,
      evidence: row.evidence,
      suggested_action: row.suggestedAction ?? '',
      themes: row.themes ?? [],
      strength: row.strength,
      related_work: (row.relatedWork ?? []).flatMap((id) => work.get(id) ?? []),
      // Account weighting, only when known accounts are behind the evidence
      ...(row.accountCount > 0 ? { account_count: row.accountCount, arr_total: Number(row.arrTotal), impact_score: row.impactScore } : {}),
    })),
  }
}

function signalsLetter(content: SignalsContent, design: EmailDesign, brand: Brand): Letter {
  const count = content.signals.length
  const name = shortName(brand.companyName)
  return {
    subject: `${name ? `${name} ` : ''}Weekly Signals: ${count} signal${count === 1 ? '' : 's'} (${formatDateRange(content.periodStart, content.periodEnd)})`,
    html: renderSignals(content, design, brand),
  }
}

/** "Weekly" becomes "Acme Weekly". A name that has the company in it stays as it is. */
const companyFirst = (name: string, company = '') => (name && !name.toLowerCase().includes(company.toLowerCase()) ? `${company} ${name}` : name)

/** Who it is from, which series it belongs to, and what it is about: "Acme Weekly | Tech : Why not build it?" */
function subjectOf(name: string, series: string | undefined, headline: string): string {
  const about = [series, headline].filter(Boolean).join(' : ')
  return [name, about].filter((part, i, all) => part && all.indexOf(part) === i).join(' | ')
}

function newsletterLetter(content: NewsletterContent, design: EmailDesign, brand: Brand): Letter {
  const { name, senderName, replyTo } = design.newsletter
  return {
    subject: subjectOf(content.label ?? companyFirst(name, shortName(brand.companyName)), content.series?.name, headlineOf(content.newsletter)),
    html: renderNewsletter(content, design, brand),
    fromName: senderName || brand.companyName,
    ...(replyTo ? { replyTo } : {}),
    address: content.address,
  }
}

/** Both emails for one weekly run. A week without market news has no newsletter, and neither has one that waits for someone to choose its topic. */
export async function buildLetters(run: Synthesis, origin: string): Promise<{ signals: Letter; newsletter: Letter | null }> {
  const [design, brand, content] = await Promise.all([getEmailDesign(), getEmailBrand(appUrl() ?? origin), signalsContent(run)])
  const newsletter = run.overview?.newsletter
  return {
    signals: signalsLetter(content, design, brand),
    newsletter: newsletter && !needsTopic(newsletter)
      ? newsletterLetter({ newsletter, periodStart: newsStart(run, design.newsletter), periodEnd: run.periodEnd, ...(await linksFor(newsletter, design, appUrl() ?? origin)), ...(await fromTheAuthor(await getSavedIssue(run.id), appUrl() ?? origin)), address: await pageOf(run.id, newsletter, origin, design) }, design, brand)
      : null,
  }
}

/** The email that an article leads. design: one to try, in place of the saved one. */
export async function buildArticleLetter({ id, label, createdAt }: Article, issue: TopicIssue, origin: string, trying?: EmailDesign): Promise<Letter> {
  const base = appUrl() ?? origin
  const newsletter = asNewsletter(issue)
  const [design, brand, author] = await Promise.all([trying ?? getEmailDesign(), getEmailBrand(base), getSavedIssue(id).then((saved) => fromTheAuthor(saved, base))])
  const day = new Date(createdAt)
  return newsletterLetter({ newsletter, label, periodStart: day, periodEnd: day, ...(await linksFor(newsletter, design, base)), ...author, address: await pageOf(id, newsletter, origin, design) }, design, brand)
}

/** One email with the newest real content, or a sample before there is any. For previews and tests. */
export async function buildLatest(edition: Edition, design: EmailDesign, base: string): Promise<Letter & { sample: boolean }> {
  const [brand, [run]] = await Promise.all([
    getEmailBrand(base),
    db
      .select()
      .from(syntheses)
      .where(edition === 'newsletter' ? sql`jsonb_typeof(${syntheses.overview} -> 'newsletter') = 'object'` : undefined)
      .orderBy(desc(syntheses.createdAt))
      .limit(1),
  ])
  if (edition === 'signals') {
    return { ...signalsLetter(run ? await signalsContent(run) : SAMPLE_SIGNALS, design, brand), sample: !run }
  }
  const newsletter = run?.overview?.newsletter
  const article = await currentArticle(newsletter)
  const number = await likelyNumber(article?.broadcastId)
  const numbered = (letter: Letter) => ({ ...letter, html: letter.html.replaceAll(ISSUE, `Issue ${number}`) })
  if (article) return { ...numbered(await buildArticleLetter(article, article.issue, base, design)), sample: false }
  const content = newsletter
    ? { newsletter, periodStart: newsStart(run, design.newsletter), periodEnd: run.periodEnd, ...(await linksFor(newsletter, design, base)), ...(await fromTheAuthor(await getSavedIssue(run.id), base)), address: await pageOf(run.id, newsletter, base, design) }
    : { ...SAMPLE_NEWSLETTER, extras: await storyExtras(SAMPLE_NEWSLETTER.newsletter, design, base) }
  return { ...numbered(newsletterLetter(content, design, brand)), sample: !newsletter }
}
