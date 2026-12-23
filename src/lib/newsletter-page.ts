import { z } from 'zod'
import { link, text } from './email-design'

/** The newsletter's public page: what a company can change about it. Safe to import from client components. */

export const PageSettingsSchema = z.object({
  /** Nothing is public until this is on */
  on: z.boolean().default(false),
  /** Where readers find it when it is shown on the company's own site. Empty means here, at /news. */
  address: link.transform((v) => v.replace(/[/?#]+$/, '')),
  homepage: link,
  /** The company as readers know it. Empty means its name in Settings. */
  company: text(80),
  /** What the newsletter is about. Stories that fit are chosen first. */
  covers: text(200),
  intro: text(300),
  author: text(80),
  role: text(80),
  bio: text(600),
  /** How it is made */
  how: text(1000),
  button: text(30),
  note: text(120),
  privacyUrl: link,
})
export type PageSettings = z.infer<typeof PageSettingsSchema>

export const TAKE_MAX = 1500

/** What shows where a company left a box empty */
export const pageDefaults = ({ author }: Pick<PageSettings, 'author'>) => ({
  intro: 'What happened in our industry this week, and what it means for you.',
  how: `We use a tool called Distill to keep up with our industry. It reads what industry publications put out each week, and uses AI to draft a short summary with its sources. ${author || 'One of us'} checks it and decides what goes out.\n\nStories link to the original wherever it is public, so you can check them for yourself.`,
  button: 'Send it to me',
  note: 'One email a week. Leave whenever you like.',
})

export const takeTitle = (author: string) => (author ? `${author.split(/\s+/)[0]}'s take` : 'Our take')

/** The line under that title, when it says more than the title does */
export const fullName = (author: string) => (/\s/.test(author.trim()) ? author : '')

/** Whether an email has this person's newest name and photo beside their take */
export function showsAuthor(html: string, { name, photo }: { name: string; photo: string | null }): boolean {
  const plain = html.replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return (html.match(/\/headshot\/([0-9a-f]{32})/)?.[1] ?? null) === photo && (!name || plain.includes(fullName(name) || takeTitle(name)))
}

export function readPage(saved: string | undefined): PageSettings {
  try {
    const parsed = PageSettingsSchema.safeParse(JSON.parse(saved ?? '{}'))
    if (parsed.success) return parsed.data
    console.error('[news] saved page settings are not valid, using defaults')
  } catch {
    console.error('[news] saved page settings are not JSON, using defaults')
  }
  return PageSettingsSchema.parse({})
}

/** One line of the "This week, we read…" list */
export interface Headline {
  title: string
  /** 'in': its story made the issue. 'help': and the company's product answers it. */
  mark?: 'in' | 'help'
}

export interface Source {
  url: string
  label: string
}

/** A drawing of the story, or a picture of the product */
export interface Picture {
  kind: 'drawn' | 'product'
  /** Its address under the page's own, from the first slash */
  path: string
  alt: string
}

/** An issue as it went out. A copy, so nothing that changes later changes what was published. */
export interface PublishedIssue {
  slug: string
  /** When it goes public. In the future for one that is scheduled. */
  at: string
  /** Put there by a scheduled send, so it goes again if that is cancelled */
  scheduled?: boolean
  headline: string
  intro: string
  take?: string
  /** Who the take is from, when it isn't the author named on the page */
  takeBy?: { name: string; photo?: string }
  items: { title: string; what: string; why?: string; help?: string; helpPage?: string; picture?: Picture; sources: Source[] }[]
  also: { text: string; sources: Source[] }[]
  read: { count: number; headlines: Headline[] }
}
