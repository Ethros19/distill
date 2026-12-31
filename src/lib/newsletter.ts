import { createHash } from 'node:crypto'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { Resend, type Contact, type ErrorResponse } from 'resend'
import { appUrl } from './app-url'
import { contentAdmins } from './admins'
import { getWorkspaceProfile, publicAbout } from './company-config'
import { db } from './db'
import { FIRST_NAME, NO_NAME, UNSUBSCRIBE, esc } from './digest'
import { named, sendNotice, sendTestEmail } from './email'
import { getEmailConfig } from './integration-config'
import { followBroadcast, publishIssue, rebuildPage } from './issues'
import { getLLMProviderAsync } from './llm/provider-factory'
import { withEarlier, writeNewsletter, writeOpening, type Newsletter, type NewsletterStory } from './overview'
import { copyEdit, dropEdit } from './last-edit'
import { earlierNews } from './earlier-news'
import { pointsPerIssue } from './email-design'
import { weeksCovered } from './send-time'
import { inTurn, type Series } from './series'
import { pastSeries } from './series-store'
import { NEXT_ID } from './next-id'
import { dropNext, readNext, saveNext, type Next } from './next-store'
import { DRAFT, forgetPage, getPage, getSavedIssue, saveIssue, type SavedIssue } from './page-store'
import { getPerson, renamePerson, type TakeAuthor } from './people'
import { settings, syntheses, type Synthesis } from './schema'
import { getStreams } from './stream-config'
import { chooseGraphics } from './choose-graphics'
import type { Graphic } from './story-graphic'
import { readPicture } from './product-picture'
import { MAX_PICTURES, storyExtras, topicPicture, type StoryPicture } from './story-pictures'
import { getStrategy } from './strategy-settings'
import { MARKDOWN_PARTS, isTopicWeek, needsTopic, plainWords, type Format, type TopicIdea, type TopicIssue, type TopicWords } from './topic-issue'
import type { LoadedIssue } from './issue-file'
import { TopicError, draw, loadArticles, suggestTopics, writeTopicIssue, type Voice } from './topic-writer'
import { getWordingRules } from './wording-settings'
import { buildLetters, getEmailDesign, pageOf, type Letter } from './weekly-email'

/**
 * The newsletter goes out as a Resend broadcast. Distill only ever makes a
 * draft by itself: sending takes a person, here (approveDraft) or in Resend.
 * The readers are a list in Resend, which also handles unsubscribing. Distill
 * shows that list and changes it, and keeps no copy.
 */

const SEGMENT = 'newsletter_segment_id'
/** Resend's own word for a kind of email someone can leave. Nothing to do with what an issue is about. */
const TOPIC = 'newsletter_topic_id'

export const LIST_NAME = 'Distill Newsletter'
/** Resend's limit for a broadcast's name */
const NAME_MAX = 70

/** A reason that can be shown to the person using Distill */
export class NewsletterError extends Error {}

interface Draft {
  broadcastId: string
  synthesisId: string
  /** The stories in it, in order, by where they were written. Missing on a draft from before this was kept. */
  stories?: number[]
  /** Which format it has, and which version of an issue about one story. Missing on a draft from before there was a choice. */
  version?: string
  /** The page its email leads to, when it doesn't hold the whole issue */
  address?: string | null
}

const contentVersion = (newsletter: Newsletter | null | undefined) =>
  isTopicWeek(newsletter) ? `topic:${newsletter.issue.savedAt}` : needsTopic(newsletter) ? 'topic' : 'survey'

/** Also where the email leads, since that changes with the headline and the page's settings */
async function versionOfRun(run: Synthesis | undefined): Promise<string> {
  const newsletter = run?.overview?.newsletter
  const address = newsletter && !needsTopic(newsletter) ? await pageOf(run!.id, newsletter) : null
  return [contentVersion(newsletter), address].filter(Boolean).join(' ')
}

async function read(...keys: string[]): Promise<Record<string, string | undefined>> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, keys))
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

async function save(key: string, value: string): Promise<void> {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

export async function connect(): Promise<{ resend: Resend; from: string }> {
  const { apiKey, from } = await getEmailConfig()
  if (!apiKey) throw new NewsletterError('Add a Resend API key on the Integrations page first.')
  if (!from) throw new NewsletterError('Add a sender address on the Integrations page first.')
  return { resend: new Resend(apiKey), from }
}

type Reply<T> = { data: T; error: null } | { data: null; error: ErrorResponse }

/** Resend reports problems in its reply. Waits and tries again when it says to slow down. Null when there is no such thing. */
export async function find<T>(request: () => Promise<Reply<T>>): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await request()
    if (!error) return data
    if (error.name === 'not_found' || error.statusCode === 404) return null
    if (error.name === 'rate_limit_exceeded' && attempt < 5) {
      await new Promise((done) => setTimeout(done, attempt * 500))
      continue
    }
    if (error.name === 'restricted_api_key') {
      throw new NewsletterError("Distill's Resend key can only send emails. Create one with Full access in Resend, and save it on the Integrations page.")
    }
    throw new NewsletterError(`Resend said: ${error.message}`)
  }
}

export async function call<T>(request: () => Promise<Reply<T>>): Promise<T> {
  const data = await find(request)
  if (data === null) throw new NewsletterError("Resend couldn't find that. Reload the page and try again.")
  return data
}

/** The list in Resend, made on first use, or again if it was deleted there */
export async function ensureSegment(resend: Resend): Promise<string> {
  const id = (await read(SEGMENT))[SEGMENT]
  if (id && (await find(() => resend.segments.get(id)))) return id
  try {
    const made = await call(() => resend.segments.create({ name: LIST_NAME }))
    await save(SEGMENT, made.id)
    return made.id
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    throw new NewsletterError(`Couldn't make a "${LIST_NAME}" list. ${reason} You can choose one of your existing Resend lists instead.`)
  }
}

/** What people leave when they unsubscribe, so they keep the company's other emails */
async function ensureTopic(resend: Resend): Promise<string> {
  const id = (await read(TOPIC))[TOPIC]
  if (id && (await find(() => resend.topics.get(id)))) return id
  const [{ newsletter }, { companyName }] = await Promise.all([getEmailDesign(), getWorkspaceProfile()])
  const name = (newsletter.name || (companyName ? `${companyName} newsletter` : 'Newsletter')).slice(0, 50)
  // Public, so it is named on the unsubscribe page. The client has no option for that.
  const made = await call(() =>
    resend.post<{ id: string }>('/topics', { name, description: 'Market news', default_subscription: 'opt_in', visibility: 'public' }),
  )
  await save(TOPIC, made.id)
  return made.id
}

async function listContacts(resend: Resend, segmentId: string): Promise<Contact[]> {
  const all: Contact[] = []
  for (let after: string | undefined; ; after = all.at(-1)!.id) {
    const page = await call(() => resend.contacts.list({ segmentId, limit: 100, ...(after ? { after } : {}) }))
    all.push(...page.data)
    if (!page.has_more || page.data.length === 0) return all
  }
}

export interface NewReader {
  email: string
  firstName?: string
  lastName?: string
}

/** Never says anything about their subscription: someone who unsubscribed in Resend stays unsubscribed */
async function addContact(resend: Resend, segmentId: string, { email, firstName, lastName }: NewReader): Promise<void> {
  // A name left blank keeps the one Resend may already have
  const name = { firstName: firstName || undefined, lastName: lastName || undefined }
  if (await find(() => resend.contacts.segments.add({ email, segmentId }))) {
    if (name.firstName || name.lastName) await call(() => resend.contacts.update({ email, ...name }))
    return
  }
  await call(() => resend.contacts.create({ email, ...name, segments: [{ id: segmentId }] }))
}

/** Someone who confirmed that they want the newsletter. 'left' when they once unsubscribed from everything the company sends: only they can undo that. */
export async function joinList(email: string, firstName = ''): Promise<'joined' | 'left'> {
  const { resend } = await connect()
  const contact = await find(() => resend.contacts.get({ email }))
  if (contact?.unsubscribed) return 'left'
  const segmentId = await ensureSegment(resend)
  const topicId = await ensureTopic(resend)
  await addContact(resend, segmentId, { email, firstName })
  // They may have left this newsletter before, and have now asked for it again
  await call(() => resend.contacts.topics.update({ email, topics: [{ id: topicId, subscription: 'opt_in' }] }))
  return 'joined'
}

/** Puts people on the list, making the list first if there isn't one */
export async function addReaders(readers: NewReader[]): Promise<void> {
  const { resend } = await connect()
  const segmentId = await ensureSegment(resend)
  const unique = new Map(readers.map((r) => [r.email.trim().toLowerCase(), r]))
  for (const [email, reader] of unique) await addContact(resend, segmentId, { ...reader, email })
}

/** Changes a reader's name in Resend. Blank clears it. */
export async function renameReader({ email, firstName, lastName }: NewReader): Promise<void> {
  const { resend } = await connect()
  const found = await find(() => resend.contacts.update({ email: email.trim().toLowerCase(), firstName: firstName || null, lastName: lastName || null }))
  if (!found) throw new NewsletterError('That person is no longer in Resend. Reload the page.')
}

/** Takes someone off this list. They stay in Resend, on any other list they are on. */
export async function removeReader(email: string): Promise<void> {
  const segmentId = (await read(SEGMENT))[SEGMENT]
  if (!segmentId) return
  const { resend } = await connect()
  await find(() => resend.contacts.segments.remove({ email: email.trim().toLowerCase(), segmentId }))
}

/** Without a broadcast, a new week has started and nobody has chosen its topic yet */
async function readDraft(): Promise<(Omit<Draft, 'broadcastId'> & { broadcastId?: string }) | null> {
  try {
    return JSON.parse((await read(DRAFT))[DRAFT] ?? 'null')
  } catch {
    return null
  }
}

async function currentDraft(): Promise<Draft | null> {
  const draft = await readDraft()
  return draft?.broadcastId ? { ...draft, broadcastId: draft.broadcastId } : null
}

const UNSUBSCRIBE_TAG = /\{\{\{\s*RESEND_UNSUBSCRIBE_URL\s*\}\}\}/g
const FIRST_NAME_TAG = /\{\{\{\s*contact\.first_name\s*(?:\|([^{}]*))?\}\}\}/g

/** Resend fills in {{{…}}}, so braces in the text itself must not look like that */
const plain = (text: string) => text.replace(/\{\{/g, '{\u200b{')

/** The stories the email shows, in order, by where they were written */
const shownIds = (items: NewsletterStory[], limit: number) => items.slice(0, limit).map((item, i) => item.written ?? i + 1)

/** An email as Resend takes it, for the newsletter's list */
export async function broadcastOf(letter: Letter, { resend, from }: Awaited<ReturnType<typeof connect>>, segmentId: string) {
  const topicId = await ensureTopic(resend)
  return {
    segmentId,
    topicId,
    from: named(from, letter.fromName),
    subject: plain(letter.subject),
    html: plain(letter.html).replaceAll(UNSUBSCRIBE, '{{{RESEND_UNSUBSCRIBE_URL}}}').replaceAll(FIRST_NAME, `{{{contact.first_name|${NO_NAME}}}}`),
    replyTo: letter.replyTo ? [letter.replyTo] : [],
  }
}

/** How Distill's own broadcasts can be told from others in the same Resend account */
export const NAME_START = 'Newsletter: '
export const broadcastName = (letter: Letter) => `${NAME_START}${letter.subject}`.slice(0, NAME_MAX)

/** The list the newsletter goes to now. Null before there is one. */
export const currentList = async (): Promise<string | null> => (await read(SEGMENT))[SEGMENT] ?? null

/** Make this week's draft, or bring the one that is waiting up to date. Sends nothing. */
async function saveDraft(run: Synthesis, letter: Letter): Promise<{ readers: number }> {
  const connection = await connect()
  const { resend } = connection
  const segmentId = await ensureSegment(resend)
  const [content, contacts] = await Promise.all([broadcastOf(letter, connection, segmentId), listContacts(resend, segmentId)])

  const { newsletter: set } = await getEmailDesign()
  const stories = shownIds(run.overview?.newsletter?.items ?? [], set.stories)
  const version = await versionOfRun(run)
  const { address } = letter
  const draft = await currentDraft()
  const existing = draft?.synthesisId === run.id ? await find(() => resend.broadcasts.get(draft.broadcastId)) : null
  if (existing && existing.status !== 'draft') throw new NewsletterError("This newsletter has already been sent or scheduled.")
  if (existing) {
    await call(() => resend.broadcasts.update(existing.id, content))
    await save(DRAFT, JSON.stringify({ broadcastId: existing.id, synthesisId: run.id, stories, version, address } satisfies Draft))
  } else {
    const made = await call(() => resend.broadcasts.create({ ...content, name: broadcastName(letter) }))
    await save(DRAFT, JSON.stringify({ broadcastId: made.id, synthesisId: run.id, stories, version, address } satisfies Draft))
  }
  return { readers: contacts.filter((c) => !c.unsubscribed).length }
}

const runById = async (id: string): Promise<Synthesis | undefined> => (await db.select().from(syntheses).where(eq(syntheses.id, id)).limit(1))[0]

/** The newest week that has a newsletter. A synthesis run by hand doesn't take the place of an issue about one story that is waiting, or of any draft when its own topic hasn't been chosen. */
async function latestRun(): Promise<Synthesis> {
  const [run] = await db
    .select()
    .from(syntheses)
    .where(sql`jsonb_typeof(${syntheses.overview} -> 'newsletter') = 'object'`)
    .orderBy(desc(syntheses.createdAt))
    .limit(1)
  if (!run) throw new NewsletterError("There isn't a newsletter yet. The next synthesis that starts an issue writes one.")
  const draft = await currentDraft()
  if (draft && draft.synthesisId !== run.id && (draft.version?.startsWith('topic:') || needsTopic(run.overview?.newsletter))) {
    const waiting = await runById(draft.synthesisId)
    if (waiting && !(await wentOut(waiting))) return waiting
  }
  return run
}

/** From the newest newsletter, with the email settings as they are now */
export async function draftLatest(origin: string): Promise<void> {
  const run = await latestRun()
  const letter = (await buildLetters(run, origin)).newsletter
  if (letter) await saveDraft(run, letter)
}

async function wentOut(run: Synthesis): Promise<boolean> {
  const draft = await currentDraft()
  if (draft?.synthesisId !== run.id) return false
  const { resend } = await connect()
  const broadcast = await find(() => resend.broadcasts.get(draft.broadcastId))
  return broadcast !== null && broadcast.status !== 'draft'
}

/** There is a newsletter, and it hasn't gone out. When Resend can't say, rewriteLatest() has the last word. */
export async function canRewriteLatest(): Promise<boolean> {
  const run = await latestRun().catch(() => null)
  const newsletter = run?.overview?.newsletter
  // Someone's own words are theirs to change
  if (!run || needsTopic(newsletter) || (isTopicWeek(newsletter) && newsletter.issue.by === 'person')) return false
  return !(await wentOut(run).catch(() => false))
}

/** Someone Distill had no name for gets the one that was typed in */
export async function signer({ id, name }: { id: string; name: string }, before?: TakeAuthor): Promise<TakeAuthor> {
  const person = await getPerson(id)
  if (!person) {
    if (before?.id === id) return before
    throw new NewsletterError('That person has been removed from Distill. Choose someone else.')
  }
  if (!person.name && !name) throw new NewsletterError('Enter the name readers should see.')
  if (!person.name) await renamePerson(id, name)
  return { id, name: person.name || name, ...(person.photo ? { photo: person.photo } : {}) }
}

/** The author's own few sentences on this week, added to the draft that is waiting. Empty takes them out. Sends nothing. */
export async function saveTake(take: string, origin: string, by?: { id: string; name: string } | null, heading = ''): Promise<void> {
  const draft = await currentDraft()
  // The week that is being reviewed, even when a newer one has been written since
  const run = draft ? await runById(draft.synthesisId) : undefined
  if (!run) throw new NewsletterError("There isn't a draft to add your take to. Create one first.")
  if (await wentOut(run)) throw new NewsletterError("This newsletter has already been sent or scheduled, so it can't be changed.")
  const saved = await getSavedIssue(run.id)
  await saveIssue(run.id, { ...saved, take: take || undefined, takeHeading: (take && heading) || undefined, by: take && by ? await signer(by, saved.by) : undefined })
  const letter = (await buildLetters(run, origin)).newsletter
  if (letter) await saveDraft(run, letter)
}

/** Write this week's newsletter again from the same news, following the communication strategy as it is now. Sends nothing. */
export async function rewriteLatest(origin: string): Promise<void> {
  const [run, saved] = [await latestRun(), await read(SEGMENT)]
  if (await wentOut(run)) throw new NewsletterError("This newsletter has already been sent or scheduled. The next one will follow the new strategy.")
  const before = run.overview!.newsletter
  if (needsTopic(before)) throw new NewsletterError('Choose what this issue is about first, on the Newsletter page.')
  if (isTopicWeek(before)) {
    if (before.issue.by === 'person') throw new NewsletterError("This issue was written outside Distill, so Distill can't write it again.")
    await writeTopic(before.issue.topic, before.issue.market.slice(0, 1), origin, before.issue.series)
    return
  }
  const [{ companyName, productContext }, streams, strategy, wording, { covers }, provider, { newsletter: rhythm }] = await Promise.all([getWorkspaceProfile(), getStreams(), getStrategy(), getWordingRules(), getPage(), getLLMProviderAsync(), getEmailDesign()])
  const written = await writeNewsletter(withEarlier(run.overview!, await earlierNews(run.periodEnd, rhythm)), publicAbout(companyName, streams), { strategy, wording, productContext, covers }, provider)
  // The format, topics and issue aren't part of the survey, and may have changed while it was written
  const { format, topics, issue } = (await runById(run.id))?.overview?.newsletter ?? {}
  const newsletter = { ...written, rewrittenAt: new Date().toISOString(), ...(format ? { format } : {}), ...(topics ? { topics } : {}), ...(issue ? { issue } : {}) }
  // Only this part, so nothing else that changed meanwhile is undone
  await db
    .update(syntheses)
    .set({ overview: sql`jsonb_set(${syntheses.overview}, '{newsletter}', ${JSON.stringify(newsletter)}::jsonb)` })
    .where(eq(syntheses.id, run.id))
  // A company that only uses LinkedIn posts has no list, so no draft
  if (saved[SEGMENT]) await draftLatest(origin)
}

export interface StoryPictures {
  /** Off in the email settings */
  on: boolean
  /** In the order of the email */
  stories: {
    /** Stays the same when the story moves */
    id: number
    title: string
    picture: StoryPicture | null
    /** It has a drawing, but something else is shown or there are enough pictures already */
    spare: boolean
  }[]
  /** The waiting draft was made before the pictures or the stories changed */
  stale: boolean
  /** The ones that were cut */
  cut: { id: number; title: string }[]
  /** Whether the subject and opening suit the stories: as first written, written again, still led by another story, or perhaps naming one that was cut since */
  opening: 'first' | 'again' | 'other' | 'cut'
}

const picturesIn = (html: string) => [...html.matchAll(/\/(?:email-graphic|product-picture)\/[\w.-]+/g)].map(([path]) => path).join(' ')

/** Where the first story was written, from 1 */
const leadOf = ({ items }: Newsletter) => items[0]?.written ?? 1

const cutIds = ({ cut = [] }: Newsletter) => cut.map((item) => item.written ?? item.at + 1)

function openingOf(newsletter: Newsletter): StoryPictures['opening'] {
  const { openingFor, openingWithout = [] } = newsletter
  if (leadOf(newsletter) !== (openingFor ?? 1)) return 'other'
  if (cutIds(newsletter).some((id) => !openingWithout.includes(id))) return 'cut'
  return openingFor ? 'again' : 'first'
}

/** Whether a draft that doesn't say which stories it has could have these. A title that was changed in Resend says nothing either way. */
function couldHave(html: string, titles: string[], cut: string[]): boolean {
  const place = (title: string) => html.indexOf(`${esc(title)}<`)
  const places = titles.map(place).filter((at) => at >= 0)
  return places.every((at, i) => i === 0 || at >= places[i - 1]) && cut.every((title) => place(title) < 0)
}

/** The stories in the newest newsletter, with their pictures. Null when there is none. */
export async function getStoryPictures(draftHtml: string | null): Promise<StoryPictures | null> {
  const [run, design] = await Promise.all([latestRun().catch(() => null), getEmailDesign()])
  const newsletter = run?.overview?.newsletter
  if (!newsletter || newsletter.format === 'topic') return null
  const extras = await storyExtras(newsletter, design, '')
  const shown = newsletter.items.slice(0, extras.length)
  const ids = shownIds(newsletter.items, extras.length)
  const cut = (newsletter.cut ?? []).map(({ title }, i) => ({ id: cutIds(newsletter)[i], title }))
  const draft = draftHtml === null ? null : await currentDraft()
  const sameStories = (html: string) =>
    draft?.synthesisId === run.id && draft.stories ? draft.stories.join() === ids.join() : couldHave(html, shown.map((item) => item.title), cut.map((item) => item.title))
  return {
    on: design.newsletter.pictures,
    stories: extras.map(({ picture }, i) => ({ id: ids[i], title: newsletter.items[i].title, picture: picture ?? null, spare: Boolean(newsletter.items[i].graphic) && picture?.kind !== 'drawn' })),
    // An email that leads to the page has none of its pictures
    stale: draftHtml !== null && ((!draft?.address && picturesIn(draftHtml) !== extras.flatMap(({ picture }) => picture?.src ?? []).join(' ')) || !sameStories(draftHtml)),
    cut,
    opening: openingOf(newsletter),
  }
}

const REPLACED = 'The stories changed after you opened this page. Reload it and try again.'

/** This run, as long as its stories are still the ones that were read */
const unchanged = (run: Synthesis, items: Newsletter['items']) => and(eq(syntheses.id, run.id), sql`${syntheses.overview} #> '{newsletter,items}' = ${JSON.stringify(items)}::jsonb`)

/** Puts the stories in this order. titles: every story the email shows. The draft stays as it is until someone updates it. */
export async function orderStories(titles: string[]): Promise<void> {
  const [run, { newsletter: set }] = await Promise.all([latestRun(), getEmailDesign()])
  const { items } = run.overview!.newsletter!
  const numbered = items.map((item, i) => ({ ...item, written: item.written ?? i + 1 }))
  const left = numbered.slice(0, set.stories)
  const ordered = titles.flatMap((title) => {
    const at = left.findIndex((item) => item.title === title)
    return at < 0 ? [] : left.splice(at, 1)
  })
  if (left.length > 0 || ordered.length !== titles.length) throw new NewsletterError(REPLACED)
  // Only over the stories that were read, so a picture that arrived meanwhile isn't lost
  const saved = await db
    .update(syntheses)
    .set({ overview: sql`jsonb_set(${syntheses.overview}, '{newsletter,items}', ${JSON.stringify([...ordered, ...numbered.slice(set.stories)])}::jsonb)` })
    .where(unchanged(run, items))
    .returning({ id: syntheses.id })
  if (saved.length === 0) throw new NewsletterError(REPLACED)
}

/** Takes a story out of the issue, or puts it back where it was. The draft stays as it is until someone updates it. */
export async function cutStory(id: number, title: string, out: boolean): Promise<void> {
  const run = await latestRun()
  const { items: before, cut: cutBefore = [] } = run.overview!.newsletter!
  const items: NewsletterStory[] = before.map((item, i) => ({ ...item, written: item.written ?? i + 1 }))
  const cut = [...cutBefore]
  const from = out ? items : cut
  const place = from.findIndex((item) => item.written === id && item.title === title)
  if (place < 0) throw new NewsletterError(REPLACED)
  if (out) {
    if (items.length === 1) throw new NewsletterError('This is the only story left, so it has to stay.')
    cut.push({ ...items.splice(place, 1)[0], at: place })
  } else {
    const [{ at, ...item }] = cut.splice(place, 1)
    items.splice(at, 0, item)
  }
  const saved = await db
    .update(syntheses)
    .set({ overview: sql`jsonb_set(${syntheses.overview}, '{newsletter}', (${syntheses.overview} -> 'newsletter') || ${JSON.stringify({ items, cut })}::jsonb)` })
    .where(unchanged(run, before))
    .returning({ id: syntheses.id })
  if (saved.length === 0) throw new NewsletterError(REPLACED)
}

/** Write the subject and opening again for the story that leads now, and bring the waiting draft up to date. Sends nothing. */
export async function rewriteOpening(origin: string): Promise<void> {
  const run = await latestRun()
  if (await wentOut(run)) throw new NewsletterError("This newsletter has already been sent or scheduled, so it can't be changed.")
  const newsletter = run.overview!.newsletter!
  const { items, also, headline, intro } = newsletter
  const [{ newsletter: set }, strategy, wording, provider] = await Promise.all([getEmailDesign(), getStrategy(), getWordingRules(), getLLMProviderAsync()])
  const lead = leadOf(newsletter)
  const last = openingOf(newsletter) === 'again' ? { headline, intro } : undefined
  // Only what the email shows, so the opening doesn't promise a story that isn't there
  const opening = await writeOpening({ items: items.slice(0, set.stories), also: set.also ? also : [] }, { strategy, wording, last }, provider)
  const saved = await db
    .update(syntheses)
    .set({ overview: sql`jsonb_set(${syntheses.overview}, '{newsletter}', (${syntheses.overview} -> 'newsletter') || ${JSON.stringify({ ...opening, openingFor: lead, openingWithout: cutIds(newsletter) })}::jsonb)` })
    .where(unchanged(run, items))
    .returning({ id: syntheses.id })
  if (saved.length === 0) throw new NewsletterError(REPLACED)
  if ((await currentDraft())?.synthesisId === run.id) await draftLatest(origin)
}

/** Draw a story, use a picture someone added, or take its picture out. The draft stays as it is until someone updates it. */
export async function changePicture(story: number, title: string, change: 'draw' | 'remove' | { photo: string }): Promise<void> {
  const run = await latestRun()
  const { items } = run.overview!.newsletter!
  const item = items[story]
  if (item?.title !== title) throw new NewsletterError('A newer newsletter has been written. Reload the page and try again.')
  const at = `{newsletter,items,${story}}`
  // A story has one picture, so a new one takes the place of the last
  const save = async (picture: { graphic?: Graphic; photo?: string }) => {
    const saved = await db
      .update(syntheses)
      .set({ overview: sql`jsonb_set(${syntheses.overview}, ${at}::text[], (${syntheses.overview} #> ${at}::text[]) - 'graphic' - 'photo' || ${JSON.stringify(picture)}::jsonb)` })
      // Drawing takes a while, and the story may have moved meanwhile
      .where(and(eq(syntheses.id, run.id), sql`${syntheses.overview} #>> ${`{newsletter,items,${story},title}`}::text[] = ${title}`))
      .returning({ id: syntheses.id })
    if (saved.length === 0) throw new NewsletterError(REPLACED)
  }

  if (change === 'remove') {
    await save({})
    return
  }
  if (change !== 'draw') {
    const { newsletter: set } = await getEmailDesign()
    if (items.slice(0, set.stories).filter((other, i) => other.photo && i !== story).length >= MAX_PICTURES) {
      throw new NewsletterError('Three stories already have a picture you added, which is the most an issue shows. Remove one first.')
    }
    if (!(await readPicture(change.photo))) throw new NewsletterError("The picture wasn't added. Try again.")
    await save(change)
    return
  }
  const [provider, wording] = await Promise.all([getLLMProviderAsync(), getWordingRules()])
  const graphic = (await chooseGraphics([item], provider, { wording, most: 1, last: item.graphic })).get(0)
  if (!graphic) throw new NewsletterError("Distill couldn't find a drawing that makes this story clearer. Try another story.")
  await save({ graphic })
}

// ---------------------------------------------------------------------------
// An issue about one story
// ---------------------------------------------------------------------------

export async function voice(): Promise<Voice> {
  const [{ companyName }, streams, strategy, wording, { covers }] = await Promise.all([getWorkspaceProfile(), getStreams(), getStrategy(), getWordingRules(), getPage()])
  return { strategy, wording, covers, publicAbout: publicAbout(companyName, streams) }
}

export const seriesById = async (id: string | null | undefined): Promise<Series | undefined> => (id ? (await getEmailDesign()).newsletter.series.find((s) => s.id === id) : undefined)

/** The week that is being worked on */
export const currentWeek = async (): Promise<string> => (await latestRun()).id

/** The day the newest round of issues began. Whatever was written before it is left over from an earlier one. */
export const roundStart = (): Promise<string> => latestRun().then((run) => run.periodEnd.toISOString().slice(0, 10), () => '')

/** The same, as long as it can still change */
export async function openRun(): Promise<Synthesis> {
  const run = await latestRun()
  if (await wentOut(run)) throw new NewsletterError(SETTLED)
  return run
}
const SETTLED = "This newsletter has already been sent or scheduled, so it can't be changed."

/** Only these parts, so nothing else that changed meanwhile is undone. was: the version of the issue that was read, or null when there was none. */
export async function saveWeek(run: Synthesis, change: Partial<Pick<Newsletter, 'format' | 'topics' | 'issue'>>, was?: string | null): Promise<void> {
  const saved = await db
    .update(syntheses)
    .set({ overview: sql`jsonb_set(${syntheses.overview}, '{newsletter}', (${syntheses.overview} -> 'newsletter') || ${JSON.stringify(change)}::jsonb)` })
    .where(and(eq(syntheses.id, run.id), was === undefined ? undefined : was === null ? sql`${syntheses.overview} #> '{newsletter,issue}' is null` : sql`${syntheses.overview} #>> '{newsletter,issue,savedAt}' = ${was}`))
    .returning({ id: syntheses.id })
  if (saved.length === 0) throw new NewsletterError(REPLACED_ISSUE)
}
export const REPLACED_ISSUE = 'This issue changed after you opened the page. Copy anything you want to keep, then reload it.'

/** A company that only uses LinkedIn posts has no list, so no draft */
export const hasList = async (): Promise<boolean> => Boolean((await read(SEGMENT))[SEGMENT])

export async function followWeek(origin: string): Promise<void> {
  if (await hasList()) await draftLatest(origin)
}

/** From now on this is the week that Publish shows, also before it has a draft. A draft of its own stays. */
async function beginWeek(run: Synthesis): Promise<void> {
  if ((await hasList()) && (await readDraft())?.synthesisId !== run.id) await save(DRAFT, JSON.stringify({ synthesisId: run.id }))
}

/** One story in depth, or several in short. Both are kept, so changing back takes nothing away. Sends nothing. */
export async function chooseFormat(format: Format, origin: string): Promise<void> {
  const run = await openRun()
  await saveWeek(run, { format })
  // Someone who asks for a topic means the newest week, not a draft from before it
  if (needsTopic({ ...run.overview!.newsletter, format })) await beginWeek(run)
  await followWeek(origin)
}

/** Ideas for what this issue could be about, other than the ones already there */
export async function findTopics(): Promise<void> {
  const run = await openRun()
  const [known, provider, { newsletter: rhythm }, past] = await Promise.all([voice(), getLLMProviderAsync(), getEmailDesign(), pastSeries()])
  const topics = await suggestTopics(known, provider, { turnedDown: (run.overview!.newsletter!.topics ?? []).map((t) => t.topic), weeks: weeksCovered(run.periodEnd, rhythm), points: pointsPerIssue(rhythm), series: inTurn(rhythm.series, past) })
  if (topics.length === 0) throw new NewsletterError("Distill couldn't find a story strong enough to carry an issue. Type a topic of your own, or send a survey instead.")
  await saveWeek(run, { topics })
}

/** The last one a person used in a weekly issue, since most sign off the same way each week. A special issue's is about that issue. */
export async function lastSignoff(): Promise<string> {
  const [row] = await db
    .select({ signoff: sql<string | null>`${syntheses.overview} #>> '{newsletter,issue,signoff}'`, createdAt: syntheses.createdAt })
    .from(syntheses)
    .where(sql`coalesce(${syntheses.overview} #>> '{newsletter,issue,signoff}', '') <> ''`)
    .orderBy(desc(syntheses.createdAt))
    .limit(1)
  return row?.signoff ?? ''
}

/** Writes the issue about this topic and puts it in the draft. chosen: the articles behind a suggestion. series: which kind of issue it is, by id. Sends nothing. */
export async function writeTopic(topic: string, chosen: string[], origin: string, series?: string | null): Promise<void> {
  const run = await openRun()
  const before = run.overview!.newsletter!.issue
  const [known, provider, signoff, { newsletter: set }] = await Promise.all([voice(), getLLMProviderAsync(), before?.signoff || lastSignoff(), getEmailDesign()])
  try {
    const issue = await writeTopicIssue(topic, known, provider, chosen, pointsPerIssue(set), set.series.find((s) => s.id === series))
    // Writing takes a few minutes, and the newsletter may have gone out meanwhile
    if (await wentOut(run)) throw new NewsletterError(SETTLED)
    // What a person wrote about something else still stands
    await saveWeek(run, { format: 'topic', issue: { ...issue, moment: before?.moment ?? '', signoff } }, before?.savedAt ?? null)
    await forgetPage(run.id)
  } catch (error) {
    if (error instanceof TopicError) throw new NewsletterError(error.message)
    throw error
  }
  await followWeek(origin)
}

/** The issue with someone's own words. A figure that is no longer in them needs no checking. */
export function withWords(issue: TopicIssue, words: TopicWords): TopicIssue {
  const text = plainWords([words.headline, words.preview, words.intro, ...MARKDOWN_PARTS.map((part) => words[part])].join('\n\n'))
  return { ...issue, ...words, check: issue.check.filter((c) => text.includes(c)), savedAt: new Date().toISOString() }
}

/** Someone's own changes to the issue. was: the version they changed. Sends nothing. */
export async function saveTopicWords(words: TopicWords, was: string, origin: string): Promise<void> {
  const run = await openRun()
  const issue = run.overview!.newsletter!.issue
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  await saveWeek(run, { issue: withWords(issue, words) }, was)
  await followWeek(origin)
}

/** The issue under another series, or none */
export async function withSeries(issue: TopicIssue, series: string | null): Promise<TopicIssue> {
  if (series && !(await seriesById(series))) throw new NewsletterError('That series was taken out of Email settings. Reload the page.')
  return { ...issue, series: series ?? undefined, savedAt: new Date().toISOString() }
}

export async function changeTopicSeries(series: string | null, was: string, origin: string): Promise<void> {
  const run = await openRun()
  const issue = run.overview!.newsletter!.issue
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  await saveWeek(run, { issue: await withSeries(issue, series) }, was)
  await followWeek(origin)
}

export type PictureChange = 'draw' | 'remove' | { photo: string; alt: string }

/** The picture under the opening: draw one, use one that someone added, or go without */
export async function changeTopicPicture(change: PictureChange, was: string, origin: string): Promise<void> {
  const run = await openRun()
  const issue = run.overview!.newsletter!.issue
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  await saveWeek(run, { issue: await withPicture(issue, change) }, was)
  await followWeek(origin)
}

/** The issue with another picture under its opening, or none */
export async function withPicture(issue: TopicIssue, change: PictureChange): Promise<TopicIssue> {
  const { graphic, ...rest } = issue
  delete rest.photo
  delete rest.photoAlt
  let picture: Pick<TopicIssue, 'graphic' | 'photo' | 'photoAlt'> = {}
  if (change === 'draw') {
    const [provider, wording] = await Promise.all([getLLMProviderAsync(), getWordingRules()])
    picture = await draw(issue, wording, provider, graphic)
    if (!picture.graphic) throw new NewsletterError("Distill couldn't find a drawing that makes this story clearer. You can upload a picture instead.")
  } else if (change !== 'remove') {
    if (!(await readPicture(change.photo))) throw new NewsletterError("The picture wasn't added. Try again.")
    picture = { photo: change.photo, photoAlt: change.alt }
  }
  return { ...rest, ...picture, savedAt: new Date().toISOString() }
}

/** An issue that was written outside Distill. It goes in this week's draft, or is kept for the next one when this week's has gone out. Sends nothing. */
export async function loadIssue(loaded: LoadedIssue, userId: string, origin: string): Promise<'now' | 'next'> {
  const next = await fromFile(loaded, userId)
  const week = await getWeek()
  if (!week) {
    await saveNext(next)
    return 'next'
  }
  const run = await openRun()
  await putIn(run, next)
  await forgetPage(run.id)
  await followWeek(origin)
  return 'now'
}

/** What a file holds: the issue, and the take of the person who loads it */
export async function fromFile({ take, takeHeading, photo, photoAlt, topic, ...words }: LoadedIssue, userId: string): Promise<Next> {
  if (photo && !(await readPicture(photo))) throw new NewsletterError("The pictures weren't added. Try again.")
  const now = new Date().toISOString()
  const issue: TopicIssue = { ...words, topic: topic || words.headline, ...(photo ? { photo, photoAlt } : {}), questions: [], market: [], sources: [], check: [], by: 'person', writtenAt: now, savedAt: now }
  const author = take ? await getPerson(userId) : null
  return { issue, ...(take ? { take, ...(takeHeading ? { takeHeading } : {}), ...(author?.name ? { by: { id: author.id, name: author.name, ...(author.photo ? { photo: author.photo } : {}) } } : {}) } : {}) }
}

async function putIn(run: Synthesis, { issue, take, takeHeading, by }: Next): Promise<void> {
  await saveWeek(run, { format: 'topic', issue })
  if (take) await saveIssue(run.id, { ...(await getSavedIssue(run.id)), take, takeHeading, by })
}

/** The same issue under another week: what was decided about its page, and the page itself when readers can see it */
async function movePage(from: string, to: string, { take, takeHeading, by, page, edited, off, deleted, slug }: SavedIssue): Promise<void> {
  const seen = page && !page.scheduled ? page : undefined
  if (!seen && !edited && !off && !slug) return
  await saveIssue(to, { ...(await getSavedIssue(to)), page: seen, edited, off, deleted, slug })
  await saveIssue(from, { take, takeHeading, by })
}

/**
 * After the weekly run: an issue that is ready goes into the new week, and so
 * does one from last week that nobody has sent, so neither is lost. The new
 * week's suggestions are still there to choose from.
 */
export async function startWeek(run: Synthesis): Promise<Synthesis> {
  let next = await readNext()
  let from = NEXT_ID
  let moved: SavedIssue | null = null
  const ready = next !== null
  if (!next) {
    const draft = await readDraft()
    const last = draft && draft.synthesisId !== run.id ? await runById(draft.synthesisId) : undefined
    const newsletter = last?.overview?.newsletter
    // When Resend can't say, it may have gone out, and nobody should get it twice
    if (last && isTopicWeek(newsletter) && !(await wentOut(last).catch(() => true))) {
      const { issue } = newsletter
      const saved = await getSavedIssue(last.id)
      const { take, takeHeading, by } = saved
      next = { issue, take, takeHeading, by }
      from = last.id
      moved = saved
    }
  }
  if (!next) return run
  // The rest of the newsletter couldn't be written this week, which is no reason to hold this one back
  if (!run.overview?.newsletter) {
    const { headline, preview, intro } = next.issue
    const newsletter: Newsletter = { headline, intro, items: [{ title: headline, what: preview || headline, why: '', market: [] }], also: [] }
    await db.update(syntheses).set({ overview: { ...(run.overview ?? { bottomLine: '', items: [], also: [], marketRead: 0 }), newsletter } }).where(eq(syntheses.id, run.id))
  }
  await putIn(run, next)
  await copyEdit(from, run.id)
  // Its post goes with it, or the page would have the same issue twice
  if (moved) await movePage(from, run.id, moved)
  if (ready) {
    // Someone may have saved a change while it was put in
    const now = await readNext()
    if (now && JSON.stringify(now) !== JSON.stringify(next)) await putIn(run, now)
    await dropNext()
    await dropEdit(NEXT_ID)
  }
  return (await runById(run.id)) ?? run
}

/** After the weekly run, when the issue is about one story: ask the people who can choose it. Never throws. */
export async function askForTopic(run: Synthesis, origin: string): Promise<{ status: 'off' | 'waiting' | 'failed'; error?: string }> {
  try {
    if (!(await hasList())) return { status: 'off' }
    await beginWeek(run)
    const topics = run.overview?.newsletter?.topics ?? []
    const { newsletter: { choices } } = await getEmailDesign()
    const notice = await sendNotice(await contentAdmins(), choices > 1 ? {
      subject: `Distill is writing ${choices} newsletters to choose from`,
      lines: ['Each is a whole issue on its own theme. You get another email when they are ready, within the hour. Nobody gets anything until you or another admin sends it.'],
      link: `${appUrl() ?? origin}/dashboard/publish`,
      label: 'Open the newsletter page',
    } : {
      subject: 'Choose the next newsletter topic',
      lines: [
        topics.length > 0 ? "Distill read the latest news and has some ideas. Pick one, or type your own, and Distill writes the issue for you to review." : 'Pick what the next issue is about, and Distill writes it for you to review.',
        ...topics.map((t, i) => `${i + 1}. ${t.topic}`),
        'You can also send a survey of the news instead. Nobody gets anything until you or another admin sends it.',
      ],
      link: `${appUrl() ?? origin}/dashboard/publish`,
      label: 'Choose a topic',
    })
    return { status: 'waiting', ...(notice.error ? { error: `The email about the topic wasn't fully sent: ${notice.error}` } : {}) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('[newsletter] topic not asked for:', reason)
    return { status: 'failed', error: `Nobody was asked for the topic: ${reason}` }
  }
}

export interface Week {
  id: string
  format: Format
  topics: (TopicIdea & { articles: { title: string; label: string; url: string }[] })[]
  issue: (TopicIssue & { picture?: StoryPicture }) | null
  /** The waiting draft was made before the format or the issue changed */
  behind: boolean
}

/** The week whose format and topic can be chosen. Null when its newsletter has gone out, or there is none yet. */
export async function getWeek(): Promise<Week | null> {
  const [run, marked] = [await latestRun().catch(() => null), await readDraft()]
  const newsletter = run?.overview?.newsletter
  if (!newsletter) return null
  if (marked?.broadcastId) {
    const { resend } = await connect()
    const broadcast = await find(() => resend.broadcasts.get(marked.broadcastId!))
    // It covers every synthesis until the next weekly one, also one that was run by hand since
    if (broadcast && broadcast.status !== 'draft') return null
  }
  const { topics = [], issue, format = 'survey' } = newsletter
  const articles = new Map((topics.length > 0 ? await loadArticles(0, { ids: topics.flatMap((t) => t.market) }) : []).map(({ id, title, label, url }) => [id, { title, label, url }]))
  const picture = issue && topicPicture(issue, await getEmailDesign(), '')
  return {
    id: run.id,
    format,
    topics: topics.map((t) => ({ ...t, articles: t.market.flatMap((id) => articles.get(id) ?? []) })),
    issue: issue ? { ...issue, ...(picture ? { picture } : {}) } : null,
    // One of another week is brought up to date from the stories instead
    behind: marked?.broadcastId !== undefined && marked.synthesisId === run.id && (marked.version ?? 'survey') !== (await versionOfRun(run)),
  }
}

/** After the weekly run: make the draft and tell the people who can approve it. Never sends the newsletter, never throws. */
export async function prepareNewsletter(run: Synthesis, letter: Letter, origin: string): Promise<{ status: 'off' | 'ready' | 'failed'; error?: string }> {
  const base = appUrl() ?? origin
  const link = `${base}/dashboard/publish`
  try {
    // A company that has never used the newsletter isn't asked to review one
    if (!(await hasList())) return { status: 'off' }
    // First, so the page shows this week also when Resend can't take the draft now
    await beginWeek(run)
    const { readers } = await saveDraft(run, letter)
    const notice = await sendNotice(await contentAdmins(), {
      subject: `Ready to review: ${letter.subject}`,
      lines: ["The next newsletter is written. Nobody gets it until you or another admin sends it.", `It would go to ${readers} ${readers === 1 ? 'person' : 'people'}.`],
      link,
      label: 'Review the newsletter',
    })
    return { status: 'ready', ...(notice.error ? { error: `The review email wasn't fully sent: ${notice.error}` } : {}) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('[newsletter] draft not made:', reason)
    await sendNotice(await contentAdmins().catch(() => []), {
      subject: 'The newsletter needs your help',
      lines: ["Distill couldn't prepare the newsletter for review, so nothing was sent.", reason],
      link,
      label: 'Open the newsletter page',
    })
    return { status: 'failed', error: `The newsletter draft wasn't made: ${reason}` }
  }
}

export interface Review {
  lists: { id: string; name: string }[]
  listId: string | null
  /** Everyone on the list, by address */
  readers: { email: string; firstName: string; lastName: string; unsubscribed: boolean }[]
  draft: {
    id: string
    subject: string
    from: string
    /** Null when Resend doesn't give the content back, so it can only be sent from there */
    html: string | null
    status: string
    scheduledAt: string | null
    sentAt: string | null
    /** Says which version was looked at */
    version: string
    /** False when it was pointed at another list in Resend */
    ownList: boolean
    /** The author's own few sentences, as saved */
    take: string
    takeHeading: string
    /** Who it is from. Null for the author named on the web page. */
    takeBy: { id: string; name: string } | null
    /** The page it leads to. Null when it holds the whole issue. */
    address: string | null
  } | null
}

export type Broadcast = NonNullable<Awaited<ReturnType<Resend['broadcasts']['get']>>['data']>

const versionOf = (b: Broadcast) =>
  createHash('sha256').update(JSON.stringify([b.id, b.subject, b.from, b.reply_to, b.html, b.segment_id, b.topic_id])).digest('hex')

/** The page only follows what happened to the email: a problem here must never stop or undo a send */
export async function updatePage(change: () => Promise<unknown>): Promise<void> {
  try {
    await change()
  } catch (error) {
    console.error('[news] page not updated:', error)
  }
}

/** The email was made, but Resend no longer has it. It may have been sent, so it counts as settled. */
export const GONE = 'gone'

/** Puts an issue that was sent, scheduled or cancelled in Resend itself on the page, or takes it off (called daily). Answers with how the email stands, or null before there is one. */
export async function syncPage(): Promise<string | null> {
  const draft = await currentDraft()
  if (!draft) return null
  const { resend } = await connect()
  const broadcast = await find(() => resend.broadcasts.get(draft.broadcastId))
  await followEmail(draft.synthesisId, broadcast)
  return broadcast?.status ?? GONE
}

/** Resend lets someone delete an email that is scheduled. Before its time nobody got it, so its page doesn't go up either. */
async function followEmail(id: string, broadcast: Broadcast | null): Promise<void> {
  if (broadcast) return followBroadcast(id, broadcast)
  const { page } = await getSavedIssue(id)
  if (page?.scheduled && Date.parse(page.at) > Date.now()) await followBroadcast(id, { status: 'canceled', scheduled_at: null, sent_at: null })
}

/** Sent, on its way or scheduled: its content is settled */
export const isSettled = (status: string | null | undefined) => status != null && status !== 'draft' && status !== 'canceled'

/** The current issue, and the page that its email leads to, if any */
export async function draftAddress(): Promise<{ id: string; address: string } | null> {
  const draft = await currentDraft()
  return draft?.address ? { id: draft.synthesisId, address: draft.address } : null
}

/** Makes the web page match the newsletter as it is now */
export async function matchPage(): Promise<void> {
  await rebuildPage(isSettled(await syncPage()))
}

/** An email that is waiting or went out, as the review page shows it */
/** As someone without a name would see it */
export const asRead = (html: string) => html.replace(UNSUBSCRIBE_TAG, '#').replace(FIRST_NAME_TAG, (_, fallback) => fallback ?? '')

export function draftView(broadcast: Broadcast, listId: string | null, { take = '', takeHeading = '', by }: SavedIssue, address: string | null = null): NonNullable<Review['draft']> {
  return {
    id: broadcast.id,
    subject: broadcast.subject ?? '',
    from: broadcast.from ?? '',
    html: broadcast.html ? asRead(broadcast.html) : null,
    status: broadcast.status,
    scheduledAt: broadcast.scheduled_at,
    sentAt: broadcast.sent_at,
    version: versionOf(broadcast),
    ownList: broadcast.segment_id === listId,
    take,
    takeHeading,
    takeBy: by ? { id: by.id, name: by.name } : null,
    address,
  }
}

/** Everything the review page shows. Changes nothing in Resend. */
export async function getReview(): Promise<Review> {
  const { resend } = await connect()
  const [saved, draft, segments] = await Promise.all([read(SEGMENT), currentDraft(), call(() => resend.segments.list({ limit: 100 }))])
  const listId = segments.data.find((s) => s.id === saved[SEGMENT])?.id ?? null
  const [contacts, broadcast] = await Promise.all([
    listId ? listContacts(resend, listId) : [],
    draft ? find(() => resend.broadcasts.get(draft.broadcastId)) : null,
  ])
  if (draft?.broadcastId) await updatePage(() => followEmail(draft.synthesisId, broadcast))
  return {
    lists: segments.data.map(({ id, name }) => ({ id, name })),
    listId,
    readers: contacts
      .map((c) => ({ email: c.email, firstName: c.first_name ?? '', lastName: c.last_name ?? '', unsubscribed: c.unsubscribed }))
      .sort((a, b) => a.email.localeCompare(b.email)),
    draft: draft && broadcast && draftView(broadcast, listId, await getSavedIssue(draft.synthesisId), draft.address),
  }
}

/** Use another Resend list, for the draft that is waiting too */
export async function chooseList(segmentId: string | null): Promise<void> {
  const { resend } = await connect()
  if (segmentId) {
    await call(() => resend.segments.get(segmentId))
    await save(SEGMENT, segmentId)
  }
  const id = segmentId ?? (await ensureSegment(resend))
  const draft = await currentDraft()
  const broadcast = draft && (await find(() => resend.broadcasts.get(draft.broadcastId)))
  if (broadcast?.status === 'draft') await call(() => resend.broadcasts.update(broadcast.id, { segmentId: id }))
}

/** The draft that is waiting, as it is in Resend now, to these addresses only. Its readers get nothing. */
export async function testDraft(to: string[], origin: string): Promise<number> {
  const { resend } = await connect()
  const draft = await currentDraft()
  const broadcast = draft && (await find(() => resend.broadcasts.get(draft.broadcastId)))
  return sendTest(broadcast, to, origin)
}

/** This draft to these addresses only */
export async function sendTest(broadcast: Broadcast | null, to: string[], origin: string): Promise<number> {
  if (!broadcast?.html) throw new NewsletterError(broadcast ? "Resend doesn't give this draft's content back, so test it from Resend." : 'There is no newsletter to test. Create a draft first.')
  const { recipients, error } = await sendTestEmail(
    [{
      subject: broadcast.subject ?? '',
      // A test isn't sent to a list, so Resend wouldn't fill these in
      html: broadcast.html.replace(UNSUBSCRIBE_TAG, UNSUBSCRIBE).replace(FIRST_NAME_TAG, FIRST_NAME),
      fromName: broadcast.from?.match(/^\s*"?([^"<]+?)"?\s*</)?.[1],
      replyTo: broadcast.reply_to?.[0],
    }],
    [...new Set(to.map((email) => email.toLowerCase()))],
    appUrl() ?? origin,
  )
  if (error) throw new NewsletterError(`Not every test was sent: ${error}`)
  return recipients.length
}

/** A person has read this version and says to send it, now or at a set time */
export async function approveDraft(version: string, at?: string): Promise<void> {
  const { resend } = await connect()
  const draft = await currentDraft()
  const broadcast = draft && (await find(() => resend.broadcasts.get(draft.broadcastId)))
  const behind = async () => {
    const run = draft ? await runById(draft.synthesisId) : undefined
    if ((draft?.version ?? 'survey') !== (await versionOfRun(run))) return true
    // The page always has the latest stories, so an email that lists others would lead to the wrong ones
    if (!draft?.address || !draft.stories || run?.overview?.newsletter?.format === 'topic') return false
    return draft.stories.join() !== shownIds(run?.overview?.newsletter?.items ?? [], (await getEmailDesign()).newsletter.stories).join()
  }
  await sendApproved(resend, broadcast, version, behind, { id: draft?.synthesisId ?? '', leads: Boolean(draft?.address), at })
}

const TAKEN = 'This newsletter has already been sent or scheduled.'
const CHANGED = 'The newsletter changed after you opened this page. Reload, read it again, then send it.'

/** The checks every issue has to pass, then its web page and the send. behind: the draft is from before the latest changes. leads: the email needs the page to be there. */
export async function sendApproved(resend: Resend, broadcast: Broadcast | null, version: string, behind: () => Promise<boolean>, { id, leads, at }: { id: string; leads: boolean; at?: string }): Promise<void> {
  if (!broadcast) throw new NewsletterError('There is no newsletter waiting. Create a draft first.')
  if (broadcast.status !== 'draft') throw new NewsletterError(TAKEN)
  if (!broadcast.html || versionOf(broadcast) !== version) throw new NewsletterError(CHANGED)
  const segmentId = (await read(SEGMENT))[SEGMENT]
  if (await behind()) throw new NewsletterError("This draft is from before your latest changes. Update the draft, read it again, then send it.")
  if (!segmentId || broadcast.segment_id !== segmentId) throw new NewsletterError("This draft is set to go to a different list in Resend. Choose the list again under Readers, or send it from Resend.")
  const readers = (await listContacts(resend, segmentId)).filter((c) => !c.unsubscribed)
  if (readers.length === 0) throw new NewsletterError('Nobody is on the list yet. Add someone first.')
  // Reading a long list takes a while, and someone may have saved a change meanwhile
  const now = await find(() => resend.broadcasts.get(broadcast.id))
  if (!now || now.status !== 'draft' || versionOf(now) !== version || (await behind())) throw new NewsletterError(CHANGED)
  // First the page, so that nobody gets an email that leads nowhere
  const before = await getSavedIssue(id)
  if (!(await publishFor(id, at)) && leads) {
    await updatePage(() => saveIssue(id, before))
    throw new NewsletterError("The web page couldn't be made, so the email wasn't sent. Try again.")
  }
  try {
    await call(() => resend.broadcasts.send(broadcast.id, at ? { scheduledAt: at } : undefined))
  } catch (error) {
    const after = await find(() => resend.broadcasts.get(broadcast.id)).catch(() => null)
    // Without an answer it may have been sent, and then its page has to be there. The next look at Resend settles it.
    if (after?.status === 'draft') await updatePage(() => saveIssue(id, before))
    const status: string | undefined = after?.status
    if (!isSettled(status)) throw error
    // Someone else scheduled it a moment earlier, for another time
    if (after && status === 'scheduled' && (!at || Math.abs(Date.parse(after.scheduled_at ?? at) - Date.parse(at)) > 60_000)) {
      await updatePage(() => followBroadcast(id, after))
      throw new NewsletterError(TAKEN)
    }
  }
  // Someone who opened the review page a moment ago made it follow an email that was still a draft
  if (!(await getSavedIssue(id).catch(() => null))?.page) await publishFor(id, at)
}

/** Its web page, from the moment the email goes out. It counts as scheduled until then, so it comes off again when the email doesn't go. False when it isn't there. */
async function publishFor(id: string, at?: string): Promise<boolean> {
  let there = false
  await updatePage(async () => {
    const { off } = await getSavedIssue(id)
    there = !off && (await publishIssue(id, (at ? new Date(at) : new Date()).toISOString(), true))
  })
  return there
}
