import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { sendPaper } from '@/lib/email'
import { LLMError } from '@/lib/llm/errors'
import { TestAction } from '@/lib/newsletter-actions'
import { PaperError, makeNow } from '@/lib/paper/make'
import { PaperOptionsSchema } from '@/lib/paper/options'
import { getLast, getOptions, getSource, saveOptions, saveSource } from '@/lib/paper/store'
import { TickerError, readTicker } from '@/lib/paper/ticker'
import { editionNow } from '@/lib/paper/when'
import { hasRole } from '@/lib/permissions'
import { isPublicUrl } from '@/lib/public-url'
import { SecretsNotConfiguredError } from '@/lib/secrets'

/** Reading the articles and writing takes a minute or two */
export const maxDuration = 300

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), options: PaperOptionsSchema }),
  z.object({
    action: z.literal('figures'),
    address: z.string().trim().max(500).refine((a) => a === '' || (a.startsWith('https://') && URL.canParse(a) && isPublicUrl(a)), 'Enter a public address that starts with https://.'),
    /** Left out to keep the saved one */
    key: z.string().trim().min(1).max(500).regex(/^[\x21-\x7e]+$/, 'The key has a space or a character that can’t be sent.').optional(),
  }),
  z.object({ action: z.literal('make') }),
  TestAction,
])

/** Change the paper's settings, make one now, or send the last one as a test */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 422 })
  const body = parsed.data
  try {
    switch (body.action) {
      case 'save':
        if (body.options.on && body.options.readers.length === 0) return NextResponse.json({ error: 'Add at least one reader first.' }, { status: 422 })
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
        await makeNow()
        return NextResponse.json({ ok: true })
      case 'test': {
        const [paper, options] = await Promise.all([getLast(), getOptions()])
        if (!paper) return NextResponse.json({ error: 'Make a paper first.' }, { status: 409 })
        const { recipients, error } = await sendPaper(paper, options.name, [...new Set(body.to)])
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
