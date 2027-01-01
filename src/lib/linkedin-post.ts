import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { appUrl } from './app-url'
import { asNewsletter, currentArticle, leadArticle, type Article } from './article-store'
import { getWorkspaceProfile } from './company-config'
import { db } from './db'
import type { EmailDesign } from './email-design'
import { drawCard } from './linkedin-card'
import { FIGURE_MAX, HEX, LINE_MAX, SLOTS_MAX, VOICES, type Voice } from './linkedin-voice'
import { buildLinkedInPrompt, linkedInSystemPrompt } from './llm/linkedin-prompt'
import { getLLMProviderAsync } from './llm/provider-factory'
import type { Newsletter, NewsletterStory } from './overview'
import { draftRun, getPage, getSavedIssue } from './page-store'
import type { Series } from './series'
import { helpPages } from './product-pages'
import { isTopicWeek, plainWords, pointsOf } from './topic-issue'
import { settings, syntheses } from './schema'
import { strategyRules } from './strategy'
import { issueSend, postDates } from './send-time'
import { getStrategy } from './strategy-settings'
import { getWordingRules } from './wording-settings'
import { getEmailDesign, getEmailLogo, publicLinks } from './weekly-email'
import { creditLine, findTags, uniqueTags } from './who-to-tag'

/**
 * LinkedIn posts written from the newsletter, for a person to copy. Distill
 * never posts them. There is one for each posting day until the next issue, and
 * each person has their own, since most are in their own voice.
 */

/** A reason that can be shown to the person using Distill */
export class LinkedInPostError extends Error {}

const ImageSchema = z.object({
  /** The large number, when the story has one */
  figure: z.string().trim().default(''),
  line: z.string().trim().min(1),
  credit: z.string().trim().default(''),
  /** A photo someone could use in place of the card */
  photo: z.string().trim().default(''),
})

const PostSchema = z.object({
  text: z.string(),
  /** The story it is about, counted from 1 as in storiesOf */
  story: z.number().int(),
  /** What that story or point was called. Missing on a post from before it was kept. */
  title: z.string().optional(),
  /** Without a colour, the card is in the company's */
  image: ImageSchema.extend({ line: z.string(), color: z.string().regex(HEX).optional() }),
  /** Published pages behind the stories it uses */
  sources: z.array(z.object({ url: z.string(), label: z.string() })),
  /** The publications and writers behind those stories. Null for a post written before Distill looked for them. */
  tags: z.array(z.object({ name: z.string(), kind: z.enum(['page', 'person']), url: z.string(), found: z.boolean(), at: z.string().optional() })).nullable().default(null),
  /** It tells readers that the whole article is in the first comment */
  linked: z.boolean().optional(),
})
export type Post = z.infer<typeof PostSchema>

const PostsSchema = z.partialRecord(z.enum(VOICES), PostSchema)
export type Posts = z.infer<typeof PostsSchema>
/** more: the posts after the first, in order. Missing from before there could be several. order: the names of the points they take, once someone moved one. */
const SavedSchema = z.object({ synthesisId: z.string(), suggested: z.number().int().optional(), posts: PostsSchema, more: z.array(PostsSchema).default([]), order: z.array(z.string()).optional() })
type Saved = z.infer<typeof SavedSchema>

const slotsOf = (saved: Saved | null): Posts[] => (saved ? [saved.posts, ...saved.more] : [])

/** The same, with one post changed */
function withPost(saved: Saved, slot: number, voice: Voice, post: Post): Saved {
  const [posts, ...more] = Array.from({ length: Math.max(slotsOf(saved).length, slot + 1) }, (_, n) => ({ ...slotsOf(saved)[n], ...(n === slot ? { [voice]: post } : {}) }))
  return { ...saved, posts, more }
}

const AnswerSchema = z.object({
  stories: z.array(z.number().int()).min(1),
  paragraphs: z.array(z.string().trim().min(1)).min(1),
  image: ImageSchema,
})

const keyFor = (userId: string) => `linkedin_post:${userId}`

async function readSaved(userId: string): Promise<Saved | null> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, keyFor(userId)))
  try {
    return SavedSchema.parse(JSON.parse(row?.value ?? 'null'))
  } catch {
    return null
  }
}

async function save(userId: string, saved: Saved): Promise<void> {
  const value = JSON.stringify(saved)
  await db
    .insert(settings)
    .values({ key: keyFor(userId), value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/** A story cut from the email keeps its number, but isn't written about */
type Numbered = Omit<Newsletter, 'items'> & { items: (NewsletterStory & { cut?: boolean })[] }

/** Enough of a long story to write a post from */
const STORY_CHARS = 4_000

/** A single topic has its points in place of stories. The person's own opinion stays theirs, so it isn't passed on. */
function withTopic(newsletter: Newsletter): Newsletter {
  if (!isTopicWeek(newsletter)) return newsletter
  const { headline, intro } = newsletter.issue
  return { ...newsletter, headline, intro: plainWords(intro), items: pointsOf(newsletter.issue).map(({ title, text, market }, i) => ({ title, what: plainWords(text).slice(0, STORY_CHARS), why: '', market, written: i })), also: [], cut: [] }
}

interface Latest {
  id: string
  /** The synthesis or article it is */
  runId: string
  /** In the week that it goes out */
  at: Date
  newsletter: Numbered
}

/** When readers get an article: with its email, or from the day it was published without one */
async function articleAt({ id, sentAt, goesAt, approvedAt }: Article): Promise<Date> {
  const [lead, { page }, { newsletter: rhythm }] = await Promise.all([leadArticle(), getSavedIssue(id), getEmailDesign()])
  const at = sentAt ?? goesAt ?? approvedAt ?? (lead?.id === id ? undefined : page?.at)
  return at ? new Date(at) : issueSend(new Date(), rhythm)
}

/** What the newsletter is now: its article, or the stories as they were written, whatever order the email has them in, so a saved post keeps its story. One that was written again counts as a new one. */
async function latest(): Promise<Latest | null> {
  const chosen = { id: syntheses.id, createdAt: syntheses.createdAt, trigger: syntheses.trigger, overview: syntheses.overview }
  let [run] = await db
    .select(chosen)
    .from(syntheses)
    .where(sql`jsonb_typeof(${syntheses.overview} -> 'newsletter') = 'object'`)
    .orderBy(desc(syntheses.createdAt))
    .limit(1)
  const article = await currentArticle(run?.overview?.newsletter)
  if (article) {
    const newsletter = withTopic(asNewsletter(article.issue))
    return { id: `${article.id}:topic-${article.issue.writtenAt}`, runId: article.id, at: await articleAt(article), newsletter }
  }
  // A synthesis that was run by hand doesn't take the place of the issue about one story
  if (run && run.trigger !== 'cron') {
    const issueRun = await draftRun()
    const [other] = issueRun && issueRun !== run.id ? await db.select(chosen).from(syntheses).where(eq(syntheses.id, issueRun)).limit(1) : []
    if (isTopicWeek(other?.overview?.newsletter)) run = other
  }
  const written = run?.overview?.newsletter
  if (!written) return null
  const newsletter = withTopic(written)
  const items = [...newsletter.items, ...(newsletter.cut ?? []).map((item) => ({ ...item, cut: true }))].sort((a, b) => (a.written ?? 0) - (b.written ?? 0))
  // Numbers mean something else once the issue has another format or topic
  const topic = isTopicWeek(newsletter) ? `topic-${newsletter.issue.writtenAt}` : undefined
  return { id: [run.id, newsletter.rewrittenAt, topic].filter(Boolean).join(':'), runId: run.id, at: run.createdAt, newsletter: { ...newsletter, items } }
}

/** The kind of issue it is, when it has one */
const seriesOf = ({ issue, format }: Pick<Newsletter, 'issue' | 'format'>, series: Series[]) => (format === 'topic' ? series.find((s) => s.id === issue?.series) : undefined)

/** What leads people from a post to the whole issue */
export interface IssueLink {
  /** For the first comment. Null until the issue has an address, which it gets when it is sent or published. */
  comment: string | null
  /** When the page goes up, if it isn't there yet */
  from: string | null
}

/** Null when the web page is off, or someone took this issue off it */
async function linkTo({ runId, newsletter }: { runId: string; newsletter: Numbered }): Promise<IssueLink | null> {
  const [page, { page: issue, off }] = await Promise.all([getPage(), getSavedIssue(runId)])
  const home = page.address || (appUrl() ? `${appUrl()}/news` : '')
  if (!page.on || !home || (off && !issue)) return null
  if (!issue) return { comment: null, from: null }
  const points = isTopicWeek(newsletter) ? newsletter.items.length : 0
  return {
    comment: `${points > 1 ? `This is one of ${points} points in \u201c${issue.headline}\u201d. Read them all:` : `From \u201c${issue.headline}\u201d. Read the whole article:`}\n${home}/${issue.slug}\n\nGet the next one by email:\n${home}`,
    from: Date.parse(issue.at) > Date.now() ? issue.at : null,
  }
}

/** The point each post takes: in the order someone put them in, or else as in the issue. None is taken twice while another is left. */
function pointsFor(titles: string[], order: string[], posts: number): number[] {
  const chosen = Array.from({ length: posts }, (_, n) => (n < order.length ? titles.indexOf(order[n]) + 1 : 0))
  const kept = chosen.map((point, n) => (chosen.indexOf(point) === n ? point : 0))
  const left = titles.map((_, i) => i + 1).filter((point) => !kept.includes(point))
  return kept.map((point, n) => point || left.shift() || chosen[n] || (n % titles.length) + 1)
}

/** How many posts there are, with the day for each, or null for more than there are days. Those that were written stay when there are fewer. */
function daysOf({ at, newsletter: written }: Latest, newsletter: EmailDesign['newsletter'], saved: Saved | null): (Date | null)[] {
  const dates = postDates(at, newsletter.postDays, newsletter)
  const posts = isTopicWeek(written) && newsletter.theme && newsletter.points ? newsletter.points : dates.length
  return Array.from({ length: Math.max(1, posts, slotsOf(saved).length) }, (_, n) => dates[n] ?? null)
}

/** Someone can add, move or rename points after a post was written, so it is found by its point's name. 0 when that name is gone. */
function placed(posts: Posts, titles: string[]): Posts {
  const place = ({ title, story }: Post) => (title === undefined ? (titles[story - 1] === undefined ? 0 : story) : titles.indexOf(title) + 1)
  return Object.fromEntries(Object.entries(posts).map(([voice, post]) => [voice, { ...post, story: place(post) }]))
}

/** In the order the prompt numbers them */
const storiesOf = ({ items, also }: Numbered) => [
  ...items.map(({ title, market, cut = false }) => ({ title, market, cut })),
  ...also.map(({ text, market }) => ({ title: text, market, cut: false })),
]

export interface LinkedInPosts {
  /** The newsletter the posts are written from. Null when there isn't one yet. */
  synthesisId: string | null
  /** Titles to choose from. A story's number is its place here, from 1. */
  stories: string[]
  /** The numbers of those that were cut from the newsletter, so not to choose */
  cut: number[]
  /** The issue makes points about a single topic, and each post takes one */
  points: boolean
  /** One for each posting day until the next issue, with the day it is for. Always at least one. suggested: the point it takes, or the story Distill picked once it was asked. */
  plan: { date: string | null; suggested: number | null; posts: Posts }[]
  /** For each story, a first comment that links to the product. Kept out of the post, and null where the product doesn't fit. */
  comments: (string | null)[]
  /** Leads to the whole issue. Null when it isn't public. */
  issueLink: IssueLink | null
  /** The name of the series the issue belongs to, if any */
  series: string | null
  /** What the cards are in, unless someone picks another: the series' own colour, or the company's */
  brandColor: string
  companyName: string | null
  /** The company's page, when it is in the email settings */
  companyPage: string | null
}

/** Posts from an earlier newsletter are left out */
export async function getLinkedInPosts(userId: string): Promise<LinkedInPosts> {
  const [run, saved, { companyName }, design] = await Promise.all([latest(), readSaved(userId), getWorkspaceProfile(), getEmailDesign()])
  const current = run && saved?.synthesisId === run.id ? saved : null
  const [pages, issueLink] = run ? await Promise.all([helpPages(run.newsletter), linkTo(run)]) : [[], null]
  const series = run && seriesOf(run.newsletter, design.newsletter.series)
  const stories = run ? storiesOf(run.newsletter) : []
  const suggested = current?.suggested
  const days = run ? daysOf(run, design.newsletter, current) : [null]
  const slots = slotsOf(current)
  const points = isTopicWeek(run?.newsletter)
  const takes = points ? pointsFor(stories.map((s) => s.title), current?.order ?? [], days.length) : []
  return {
    synthesisId: run?.id ?? null,
    stories: stories.map((s) => s.title),
    cut: stories.flatMap((s, i) => (s.cut ? [i + 1] : [])),
    points,
    plan: days.map((date, n) => ({
      date: date?.toISOString() ?? null,
      suggested: points ? takes[n] : n === 0 && suggested && !stories[suggested - 1]?.cut ? suggested : null,
      posts: points ? placed(slots[n] ?? {}, stories.map((s) => s.title)) : slots[n] ?? {},
    })),
    comments: run ? storiesOf(run.newsletter).map((_, i) => (pages[i] ? `${run.newsletter.items[i].help}\n\nSee how it works: ${pages[i].url}` : null)) : [],
    issueLink,
    series: series?.name ?? null,
    brandColor: series?.color ?? design.look.color,
    companyName: companyName ?? null,
    companyPage: design.newsletter.socials.linkedin || null,
  }
}

export function parsePost(answer: string): z.infer<typeof AnswerSchema> {
  return AnswerSchema.parse(JSON.parse(answer.match(/\{[\s\S]*\}/)?.[0] ?? 'null'))
}

/** About the story asked for, or the strongest one that no other post in this voice is about. About a point when the issue makes those. slot: its place in the plan, from 0. */
export async function writeLinkedInPost(userId: string, voice: Voice, choice?: { synthesisId: string; story: number }, slot = 0): Promise<{ post: Post; suggested: number | null }> {
  const run = await latest()
  if (!run) throw new LinkedInPostError("There isn't a newsletter yet. The next synthesis that starts an issue writes one.")
  const stories = storiesOf(run.newsletter)
  // Numbers only mean something within one newsletter
  if (choice && (choice.synthesisId !== run.id || !stories[choice.story - 1])) throw new LinkedInPostError('A newer newsletter has been written. Reload the page and choose a story again.')
  if (choice && stories[choice.story - 1].cut) throw new LinkedInPostError('That story was cut from the newsletter. Choose another one.')

  if (slot >= SLOTS_MAX) throw new LinkedInPostError('Reload the page and try again.')
  const before = await readSaved(userId)
  const others = before?.synthesisId === run.id ? slotsOf(before).flatMap((posts, n) => (n !== slot && posts[voice]) || []) : []
  // A story gets its second post only once each has had one, or when someone asks for it
  const told = new Set(others.map((post) => post.story))
  const left = stories.some((s, i) => !s.cut && !told.has(i + 1))
  const points = isTopicWeek(run.newsletter)
  const skipped = (n: number) => stories[n - 1].cut || (!points && !choice && left && told.has(n))

  const [{ companyName }, provider, strategy, wording, link, { newsletter: { series: all } }, found] = await Promise.all([
    getWorkspaceProfile(),
    getLLMProviderAsync(),
    getStrategy(),
    getWordingRules(),
    linkTo(run),
    getEmailDesign(),
    // The story chosen comes first, in case there are more articles than are looked up
    findTags([...(choice ? stories[choice.story - 1].market : []), ...stories.filter((s) => !s.cut).flatMap((s) => s.market)]),
  ])
  const tagsOf = ({ market }: { market: string[] }) => market.flatMap((id) => found.get(id) ?? [])
  const order = (before?.synthesisId === run.id && before.order) || []
  const about = choice?.story ?? (points ? pointsFor(stories.map((s) => s.title), order, Math.max(order.length, slot + 1))[slot] : undefined)
  const answer = parsePost(
    await provider.generateText({ system: linkedInSystemPrompt(voice, link ? (points ? stories.length : 0) : undefined) + strategyRules(strategy) + wording, prompt: buildLinkedInPrompt(run.newsletter, { companyName, story: about, credits: stories.map((s) => creditLine(tagsOf(s))), skip: skipped, points, earlier: others.map((post) => post.text) }), quality: 'best' }),
  )
  const used = (points ? [about!] : [...new Set([...(choice ? [choice.story] : []), ...answer.stories])]).filter((n) => stories[n - 1] && !skipped(n))
  if (used.length === 0) throw new Error('The post named no story from the newsletter')
  const links = [...(await publicLinks({ items: [], also: used.map((n) => ({ text: '', market: stories[n - 1].market })) })).values()]
  const saved = await readSaved(userId)
  // The last colour chosen for this voice, also from an earlier week, unless this kind of issue has its own
  const ownColor = seriesOf(run.newsletter, all)?.color && saved?.synthesisId !== run.id
  const color = ownColor ? undefined : [slotsOf(saved)[slot], ...slotsOf(saved)].find((posts) => posts?.[voice])?.[voice]?.image.color
  const post: Post = {
    text: answer.paragraphs.join('\n\n'),
    story: used[0],
    title: stories[used[0] - 1].title,
    image: { ...answer.image, figure: answer.image.figure.slice(0, FIGURE_MAX), line: answer.image.line.slice(0, LINE_MAX), color },
    sources: [...new Map(links.map((l) => [l.url, l])).values()],
    tags: uniqueTags(used.flatMap((n) => tagsOf(stories[n - 1]))),
    ...(link ? { linked: true } : {}),
  }

  const current = saved?.synthesisId === run.id ? saved : null
  const suggested = points || choice || slot > 0 ? current?.suggested : used[0]
  await save(userId, withPost({ posts: {}, more: [], ...current, synthesisId: run.id, suggested }, slot, voice, post))
  return { post, suggested: suggested ?? null }
}

/** Put a post, with its point, on another day. The days stay as they are, and those between move up or down by one. */
export async function moveLinkedInPost(userId: string, synthesisId: string, from: number, to: number): Promise<void> {
  const [run, saved, { newsletter }] = await Promise.all([latest(), readSaved(userId), getEmailDesign()])
  if (!run || run.id !== synthesisId || !isTopicWeek(run.newsletter)) throw new LinkedInPostError('A newer newsletter has been written. Reload the page and try again.')
  const current = saved?.synthesisId === run.id ? saved : null
  const count = daysOf(run, newsletter, current).length
  if (from >= count || to >= count) throw new LinkedInPostError('Reload the page and try again.')
  const titles = storiesOf(run.newsletter).map((s) => s.title)
  const all = pointsFor(titles, current?.order ?? [], count).map((point, n) => ({ title: titles[point - 1], posts: slotsOf(current)[n] ?? {} }))
  all.splice(to, 0, ...all.splice(from, 1))
  // An empty one at the end would count as a post that was written
  const last = all.findLastIndex(({ posts }) => Object.keys(posts).length > 0)
  const [posts = {}, ...more] = all.slice(0, last + 1).map((one) => one.posts)
  await save(userId, { ...current, synthesisId, posts, more, order: all.map((one) => one.title) })
}

/** Keep someone's edits. Refused once a newer newsletter has replaced the one they were written from, or another post was moved to this place. */
export async function editLinkedInPost(userId: string, synthesisId: string, voice: Voice, edit: { text: string; figure: string; line: string; color?: string; title?: string }, slot = 0): Promise<void> {
  const saved = await readSaved(userId)
  const post = slotsOf(saved)[slot]?.[voice]
  if (!saved || !post || saved.synthesisId !== synthesisId || (edit.title !== undefined && edit.title !== post.title)) throw new LinkedInPostError("Your changes weren't saved because this post was replaced. Copy your text, then reload the page.")
  const { text, figure, line, color } = edit
  await save(userId, withPost(saved, slot, voice, { ...post, text, image: { ...post.image, figure, line, color } }))
}

/** The card for a saved post, as a PNG. Null when there is no post. */
export async function drawLinkedInImage(userId: string, voice: Voice, slot = 0): Promise<ArrayBuffer | null> {
  const saved = await readSaved(userId)
  const post = slotsOf(saved)[slot]?.[voice]
  if (!post) return null
  const [{ companyName }, { look, newsletter: { series: all } }, logo, run] = await Promise.all([getWorkspaceProfile(), getEmailDesign(), getEmailLogo(), latest()])
  // As the issue is now, since its series can change after the post was written
  const series = run?.id === saved?.synthesisId ? run && seriesOf(run.newsletter, all) : null
  const card = { ...post.image, color: post.image.color ?? series?.color ?? look.color, companyName, ...(series ? { series } : {}) }
  if (look.logo && logo) {
    try {
      return await drawCard({ ...card, logo: `data:${logo.type};base64,${logo.bytes.toString('base64')}` })
    } catch (error) {
      console.error('[linkedin-post] logo could not be drawn, leaving it out:', error instanceof Error ? error.message : error)
    }
  }
  return drawCard(card)
}
