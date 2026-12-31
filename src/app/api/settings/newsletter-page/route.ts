import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { deletePage } from '@/lib/delete-page'
import { EmailDesignSchema } from '@/lib/email-design'
import { draftIssue, editIssue, liveIssue, newsView, publicIssues, publishByHand, unpublishIssue } from '@/lib/issues'
import { markEdit } from '@/lib/last-edit'
import { renderForPasting, renderIssue, renderPage } from '@/lib/news-html'
import { NewsletterError, matchPage } from '@/lib/newsletter'
import { IssueEditSchema, PageSettingsSchema, applyEdit } from '@/lib/newsletter-page'
import { NEXT_ID } from '@/lib/next-id'
import { getPhoto, isPhoto, savePage, savePhoto } from '@/lib/page-store'
import { getEmailDesign, saveEmailDesign } from '@/lib/weekly-email'

/** The name and colour are the email's too, so they are kept there */
const Settings = z.object({ page: PageSettingsSchema, name: EmailDesignSchema.shape.newsletter.unwrap().shape.name, color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour') })

/** Also the one that waits for Monday, which can be read but not published */
const Readable = z.union([z.uuid(), z.literal(NEXT_ID)])

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), settings: Settings }),
  z.object({ action: z.literal('preview'), settings: Settings, show: z.enum(['page', 'issue']) }),
  z.object({ action: z.literal('photo'), photo: z.string().refine(isPhoto, 'Use a JPG or PNG picture.').nullable() }),
  z.object({ action: z.literal('publish'), id: z.uuid() }),
  z.object({ action: z.literal('remove'), id: z.uuid() }),
  z.object({ action: z.literal('delete'), id: z.uuid() }),
  z.object({ action: z.literal('rebuild') }),
  z.object({ action: z.literal('copy'), id: Readable }),
  z.object({ action: z.literal('preview-issue'), id: Readable, edit: IssueEditSchema.optional() }),
  z.object({ action: z.literal('edit'), id: z.uuid(), edit: IssueEditSchema, was: z.string().max(40).nullable() }),
])

const OFF = 'This issue is no longer published, so it can\'t be changed here. Go back to Web page.'
/** Where in an issue something is wrong, such as "Story 2: " */
const place = ([, list, n]: PropertyKey[]) => (typeof n !== 'number' ? '' : `${list === 'items' ? 'Story' : list === 'also' ? 'Also worth knowing, line' : 'What you read, line'} ${n + 1}: `)

/** The photo's own address only works once the page is on */
const withPhoto = (html: string, { base, photo: path }: { base: string; photo: string | null }, photo: { type: string; bytes: Buffer } | null) =>
  photo ? html.replaceAll(`${base}/${path}`, () => `data:${photo.type};base64,${photo.bytes.toString('base64')}`) : html

/** The newsletter's public page. Content Admins only: see lib/permissions.ts. */
export async function POST(request: NextRequest) {
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]
    if (path[0] === 'edit') return NextResponse.json({ error: `${place(path)}${message}` }, { status: 422 })
    return NextResponse.json({ error: message, field: path.at(-1) }, { status: 422 })
  }
  const body = parsed.data
  const { origin } = request.nextUrl
  try {
    switch (body.action) {
      case 'save': {
        const { page, name, color } = body.settings
        const design = await getEmailDesign()
        await Promise.all([savePage(page), saveEmailDesign({ ...design, look: { ...design.look, color }, newsletter: { ...design.newsletter, name } })])
        return NextResponse.json({ page })
      }
      case 'preview': {
        // Before anything is public, the newest newsletter stands in
        const [view, issues, draft, photo] = await Promise.all([newsView(origin, body.settings), publicIssues(), draftIssue(), getPhoto()])
        const shown = issues.length > 0 ? issues : draft ? [draft] : []
        // Pictures come from here, wherever the page will be
        const here = { ...view, base: `${origin}/news` }
        const html = body.show === 'issue' && draft ? renderIssue(here, draft) : renderPage(here, shown)
        return NextResponse.json({ html: withPhoto(html, here, photo) })
      }
      case 'preview-issue': {
        const [view, issue, photo] = await Promise.all([newsView(origin), body.edit ? liveIssue(body.id) : draftIssue(body.id), getPhoto()])
        if (!issue) return NextResponse.json({ error: body.edit ? OFF : 'That newsletter is gone. Reload the page.' }, { status: 404 })
        const here = { ...view, base: `${origin}/news` }
        return NextResponse.json({ html: withPhoto(renderIssue(here, body.edit ? applyEdit(issue, body.edit) : issue), here, photo) })
      }
      case 'edit': {
        const result = await editIssue(body.id, body.edit, body.was)
        if (result === 'gone') return NextResponse.json({ error: OFF }, { status: 404 })
        if (result === 'changed') return NextResponse.json({ error: 'Someone else changed this issue after you opened it. Copy your changes, then reload the page.' }, { status: 409 })
        const access = await getAccess(request.headers)
        if (access) await markEdit(body.id, access.userId)
        return NextResponse.json(result)
      }
      case 'photo':
        await savePhoto(body.photo)
        return NextResponse.json({ ok: true })
      case 'publish':
        return (await publishByHand(body.id)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'That newsletter is gone. Reload the page.' }, { status: 404 })
      case 'remove':
        await unpublishIssue(body.id, true)
        return NextResponse.json({ ok: true })
      case 'delete':
        await deletePage(body.id)
        return NextResponse.json({ ok: true })
      case 'rebuild':
        await matchPage()
        return NextResponse.json({ ok: true })
      case 'copy': {
        const [view, issue] = await Promise.all([newsView(origin), draftIssue(body.id)])
        if (!issue) return NextResponse.json({ error: 'That newsletter is gone. Reload the page.' }, { status: 404 })
        return NextResponse.json({ title: issue.headline, html: renderForPasting(view, issue) })
      }
    }
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[news]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
