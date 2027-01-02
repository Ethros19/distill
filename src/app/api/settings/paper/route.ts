import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { contentAdmins } from '@/lib/admins'
import { getAccess } from '@/lib/auth'
import { sendPaper } from '@/lib/email'
import { LLMError } from '@/lib/llm/errors'
import { TestAction } from '@/lib/newsletter-actions'
import { place, placesIn, takeOut, toPaper, toText, versionOf, type Issue, type Place, type Report } from '@/lib/paper/issue'
import { PaperError, changeIssue, makeNow, sendByHand } from '@/lib/paper/make'
import { MAX_READERS, PaperOptionsSchema } from '@/lib/paper/options'
import { renderPaper } from '@/lib/paper/render'
import { getIssue, getOptions, getSource, saveOptions, saveSource } from '@/lib/paper/store'
import { TickerError, readTicker } from '@/lib/paper/ticker'
import { editionNow } from '@/lib/paper/when'
import { fromEdit } from '@/lib/paper/words'
import { readProjects } from '@/lib/paper/work'
import { writeFromNotes } from '@/lib/paper/write-own'
import { hasRole } from '@/lib/permissions'
import { PICTURE_ID } from '@/lib/product-picture'
import { isPublicUrl } from '@/lib/public-url'
import { SecretsNotConfiguredError } from '@/lib/secrets'

/** Reading the articles and writing takes a minute or two */
export const maxDuration = 300

/** The paper the person saw, and the article in it */
const Article = { version: z.string().max(80), id: z.string().max(40) }
const line = (max: number, tooLong: string) => z.string().transform((t) => t.replace(/\s+/g, ' ').trim()).pipe(z.string().max(max, tooLong))

const PlaceSchema = z.custom<Place>((v) => typeof v === 'string' && v.length < 200 && /^(lead|front|in .*)$/.test(v), 'Choose a place from the list.')
const Words = {
  headline: line(200, 'Keep the headline under 200 characters.').refine(Boolean, 'Give it a headline.'),
  standfirst: line(400, 'Keep the line under the headline under 400 characters.'),
  text: z.string().max(8000, 'Keep the story under 8,000 characters.'),
  place: PlaceSchema,
  /** A picture that was just uploaded. Left out to keep the one it has. */
  photo: z.string().regex(PICTURE_ID, 'Add the picture again.').optional(),
}

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), options: PaperOptionsSchema }),
  z.object({
    action: z.literal('figures'),
    address: z.string().trim().max(500).refine((a) => a === '' || (a.startsWith('https://') && URL.canParse(a) && isPublicUrl(a)), 'Enter a public address that starts with https://.'),
    /** Left out to keep the saved one */
    key: z.string().trim().min(1).max(500).regex(/^[\x21-\x7e]+$/, 'The key has a space or a character that can’t be sent.').optional(),
  }),
  z.object({ action: z.literal('make'), version: Article.version.nullable() }),
  z.object({
    action: z.literal('report'),
    ...Article,
    ...Words,
    forUs: line(1000, 'Keep what it means for you under 1,000 characters.'),
    plain: z.boolean(),
  }),
  /** One that a person wrote */
  z.object({ action: z.literal('add'), version: Article.version, ...Words }),
  /** Writes one from a person's notes, for them to read. It changes nothing in the paper. */
  z.object({
    action: z.literal('write'),
    headline: line(200, 'Keep the headline under 200 characters.'),
    standfirst: Words.standfirst,
    notes: z.string().trim().min(1, 'Add some notes first.').max(8000, 'Keep the notes under 8,000 characters.'),
    text: z.string().trim().max(8000, 'Keep the story under 8,000 characters.'),
    lead: z.boolean(),
  }),
  /** Reads the projects in Linear again, and leaves the rest of the paper as it is */
  z.object({ action: z.literal('projects'), version: Article.version }),
  /** before: the one it goes in front of. Null for the end of a section. */
  z.object({ action: z.literal('move'), ...Article, place: PlaceSchema, before: Article.id.nullable() }),
  z.object({ action: z.literal('brief'), ...Article, text: line(500, 'Keep it under 500 characters.').refine(Boolean, 'Write something, or leave it out.') }),
  z.object({ action: z.literal('note'), ...Article, headline: Words.headline, text: line(1000, 'Keep it under 1,000 characters.') }),
  z.object({ action: z.literal('out'), ...Article, out: z.boolean() }),
  z.object({ action: z.literal('send'), version: Article.version, to: z.array(z.string().max(254)).max(MAX_READERS) }),
  TestAction,
])

/** Printed when the paper is laid out again, at the size its place needs */
const toPrint = (photo: string): Report['picture'] => ({ png: Buffer.alloc(0), alt: '', credit: '', from: { own: photo } })

/** Change the paper's settings, make one now, or send the last one as a test */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 422 })
  const body = parsed.data
  /** One article in the paper, changed */
  const change = async (version: string, id: string | null, how: (issue: Issue) => Issue, to?: Place) => {
    await changeIssue(version, access.name || access.email, (issue) => {
      if (to && !placesIn(issue).includes(to)) throw new PaperError('That section isn’t in this paper.')
      if (id !== null && ![...issue.reports, ...issue.briefs, ...(issue.notes ?? [])].some((a) => a.id === id)) throw new PaperError('That article isn’t in this paper.')
      return how(issue)
    })
    return NextResponse.json({ ok: true })
  }
  try {
    switch (body.action) {
      case 'save':
        if (body.options.on && body.options.readers.length === 0) return NextResponse.json({ error: 'Add at least one reader first.' }, { status: 422 })
        // Anyone else can't open the page it is sent from
        if (body.options.reviewer && !(await contentAdmins()).some((a) => a.toLowerCase() === body.options.reviewer)) return NextResponse.json({ error: 'The reviewer has to be a Content Admin in Distill, to be able to open the paper.' }, { status: 422 })
        await saveOptions(body.options)
        return NextResponse.json({ ok: true })
      case 'figures': {
        // It holds a key, like the ones under Integrations
        if (!hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Only an Account Admin can change this.' }, { status: 403 })
        await saveSource(body.address, body.key)
        const source = await getSource()
        if (!source) return NextResponse.json({ ok: true })
        // Saved either way, so it can be put right on the other side
        const ticker = await readTicker(source.address, source.key, editionNow(new Date(), await getOptions()))
        return NextResponse.json({ figures: ticker.figures.length })
      }
      case 'make':
        await makeNow(body.version)
        return NextResponse.json({ ok: true })
      case 'report': {
        const { version, id, headline, standfirst, text, forUs, plain, photo, place: to } = body
        const words = { headline, standfirst, forUs, plain, ...(photo ? { picture: toPrint(photo) } : {}) }
        return await change(version, id, (issue) => place({ ...issue, reports: issue.reports.map((r) => (r.id === id ? { ...r, ...words, ...fromEdit(text, r) } : r)) }, id, to), to)
      }
      case 'add': {
        const { version, headline, standfirst, text, photo, place: to } = body
        return await change(
          version,
          null,
          (issue) => {
            // Every change gives the paper a new number, so this name is new too
            const id = `own-${issue.edits + 1}`
            const report: Report = { id, own: true, headline, standfirst, ...fromEdit(text), forUs: '', url: '', publication: '', stream: null, picture: photo ? toPrint(photo) : null }
            return place({ ...issue, reports: [...issue.reports, report] }, id, to, null)
          },
          to,
        )
      }
      case 'write': {
        const { headline, standfirst, notes, text, lead } = body
        const { paragraphs, ...written } = await writeFromNotes({ headline, standfirst, notes, text, lead }).catch((error) => {
          // Its words could be in the message, so they stay out of the log
          throw error instanceof LLMError ? error : new PaperError('The AI’s answer couldn’t be used. Try again.')
        })
        return NextResponse.json({ ...written, text: toText(paragraphs) })
      }
      case 'projects': {
        const dates = await readProjects().catch((error) => {
          console.error('[paper] projects not read:', error instanceof Error ? error.message : error)
          throw new PaperError('Linear didn’t answer. Try again in a minute.')
        })
        if (!dates) throw new PaperError('Linear isn’t connected.')
        const issue = await getIssue()
        const { dated, undated } = issue?.work ?? {}
        // Nothing new, so the paper on the screen stays the one that can be sent
        if (issue && versionOf(issue) === body.version && JSON.stringify({ dated, undated }) === JSON.stringify(dates)) return NextResponse.json({ ok: true, changed: false })
        await changeIssue(body.version, null, (now) => ({ ...now, work: { moved: [], waiting: [], ...now.work, ...dates } }))
        return NextResponse.json({ ok: true, changed: true })
      }
      case 'move':
        return await change(body.version, body.id, (issue) => place(issue, body.id, body.place, body.before), body.place)
      case 'brief':
        return await change(body.version, body.id, (issue) => ({ ...issue, briefs: issue.briefs.map((b) => (b.id === body.id ? { ...b, text: body.text } : b)) }))
      case 'note':
        return await change(body.version, body.id, (issue) => ({ ...issue, notes: issue.notes?.map((n) => (n.id === body.id ? { ...n, headline: body.headline, text: body.text } : n)) }))
      case 'out':
        return await change(body.version, body.id, (issue) => takeOut(issue, body.id, body.out))
      case 'send': {
        const { recipients, at } = await sendByHand(body.version, body.to)
        return NextResponse.json({ sent: recipients, at })
      }
      case 'test': {
        const [issue, options] = await Promise.all([getIssue(), getOptions()])
        if (!issue) return NextResponse.json({ error: 'Make a paper first.' }, { status: 409 })
        const { recipients, error } = await sendPaper(renderPaper(toPaper(issue)), options.name, [...new Set(body.to)])
        return error ? NextResponse.json({ error }, { status: 502 }) : NextResponse.json({ sent: recipients })
      }
    }
  } catch (error) {
    if (error instanceof TickerError) return NextResponse.json({ error: `Saved, but ${error.message}` }, { status: 502 })
    if (error instanceof PaperError || error instanceof SecretsNotConfiguredError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[paper]', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: error instanceof LLMError ? 'The AI didn’t answer. Try again in a minute.' : 'Something went wrong. Try again.' }, { status: 500 })
  }
}
