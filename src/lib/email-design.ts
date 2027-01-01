import { z } from 'zod'
import { SERIES_MAX, SeriesSchema } from './series'
import { FORMATS } from './topic-issue'

/** How the weekly emails look and what goes in them. Safe to import from client components. */

/** "acme.com" is what people type, so https:// is added for them */
export const link = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
  .pipe(z.union([z.literal(''), z.url({ protocol: /^https?$/, hostname: /\./, error: 'Enter a full web address' })]))
  .default('')
export const text = (max: number) => z.string().trim().max(max).default('')
const on = z.boolean().default(true)

export const SOCIALS = [
  { key: 'website', label: 'Website' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'x', label: 'X' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'tiktok', label: 'TikTok' },
] as const

/**
 * Only fonts that phones and computers already have: Gmail and Outlook ignore
 * any other. A device without the first one shows the next in its list, and
 * Android has just one plain and one serif font.
 */
export const FONTS = {
  sans: { label: 'Modern', serif: false, css: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" },
  helvetica: { label: 'Helvetica', serif: false, css: "'Helvetica Neue', Helvetica, Arial, sans-serif" },
  avenir: { label: 'Avenir', serif: false, css: "'Avenir Next', Avenir, 'Century Gothic', 'Segoe UI', Roboto, sans-serif" },
  trebuchet: { label: 'Trebuchet', serif: false, css: "'Trebuchet MS', 'Segoe UI', Roboto, sans-serif" },
  verdana: { label: 'Verdana', serif: false, css: 'Verdana, Geneva, Roboto, sans-serif' },
  serif: { label: 'Georgia', serif: true, css: "Georgia, 'Times New Roman', serif" },
  palatino: { label: 'Palatino', serif: true, css: "Palatino, 'Palatino Linotype', 'Book Antiqua', Georgia, serif" },
  times: { label: 'Times', serif: true, css: "'Times New Roman', Times, serif" },
} as const
export type Font = keyof typeof FONTS
export const FONT_NAMES = Object.keys(FONTS) as [Font, ...Font[]]

/** The most points an article can be asked to make */
export const POINTS_MAX = 10

export const EmailDesignSchema = z.object({
  look: z
    .object({
      color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour').default('#4f46e5'),
      /** For the text, and for the headlines too when theirs is null */
      font: z.enum(FONT_NAMES).default('sans'),
      headlineFont: z.enum(FONT_NAMES).nullable().default('serif'),
      background: z.enum(['warm', 'cool', 'white']).default('warm'),
      logo: on,
    })
    .prefault({}),
  newsletter: z
    .object({
      /** Printed at the top, and in front of the subject line */
      name: text(80),
      /** newspaper: printed like the daily paper, with the company's colour only where the company comes up */
      style: z.enum(['modern', 'newspaper']).default('modern'),
      /** What a newspaper's pictures are printed in. Any other style has them in colour. */
      pictureInk: z.enum(['black', 'color']).default('black'),
      senderName: text(80),
      replyTo: z.union([z.literal(''), z.email('Enter a valid email address')]).default(''),
      welcome: text(1000),
      /** How often it goes out, in weeks, and the Monday of a week that has an issue */
      every: z.union([z.literal(1), z.literal(2)]).default(1),
      start: z.union([z.literal(''), z.iso.date()]).default(''),
      /** The days to post on LinkedIn, 0 for Sunday */
      postDays: z.array(z.number().int().min(0).max(6)).max(7).default([2, 3, 4]).transform((days) => [...new Set(days)].sort()),
      /** A single topic makes one theme's points, one for each LinkedIn post, in place of telling one story */
      theme: z.boolean().default(false),
      /** How many points a theme makes, which is also how many LinkedIn posts it gets. null: one for each day to post. */
      points: z.number().int().min(1).max(POINTS_MAX).nullable().default(null),
      /** What each issue starts as: one story in depth, or several in short. It can be changed for any issue. */
      format: z.enum(FORMATS).default('topic'),
      /** How many whole issues Distill writes for a person to choose from, each on a topic of its own. Only for a single topic. */
      choices: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
      /** The kinds of issue, which take turns. Empty for a company that doesn't have any. */
      series: z.array(SeriesSchema).max(SERIES_MAX).default([]),
      /** short: the opening and a line for each point, leading to the issue on the web page, then what comes after the story. While that page is off, every email holds the whole issue. */
      email: z.enum(['short', 'whole']).default('short'),
      stories: z.number().int().min(1).max(10).default(6),
      why: on,
      /** How the company's product helps, on the stories it answers */
      help: on,
      /** Drawings of the stories, and pictures of the product */
      pictures: on,
      sources: on,
      also: on,
      buttonLabel: text(40),
      buttonUrl: link,
      closing: text(1000),
      socials: z.object({ website: link, linkedin: link, x: link, instagram: link, facebook: link, youtube: link, tiktok: link }).prefault({}),
      /** The company's postal address */
      address: text(300),
      footer: text(500),
    })
    .prefault({}),
  signals: z
    .object({
      note: text(1000),
      overview: on,
      nextSteps: on,
      also: on,
      /** How many signals, strongest first. 0 for all, null for none. */
      limit: z.number().int().min(0).max(50).nullable().default(0),
      reasoning: on,
      accounts: on,
      actions: on,
      work: on,
      themes: on,
    })
    .prefault({}),
})

export type EmailDesign = z.infer<typeof EmailDesignSchema>

/** Saved settings, with defaults for anything missing or no longer valid */
export function readDesign(saved: string | undefined): EmailDesign {
  try {
    const parsed = EmailDesignSchema.safeParse(JSON.parse(saved ?? '{}'))
    if (parsed.success) return parsed.data
    console.error('[email] saved design is not valid, using defaults')
  } catch {
    console.error('[email] saved design is not JSON, using defaults')
  }
  return EmailDesignSchema.parse({})
}

/** What headlines are set in */
export const headlineFont = ({ font, headlineFont }: Pick<EmailDesign['look'], 'font' | 'headlineFont'>) => FONTS[headlineFont ?? font]

type Rhythm = Pick<EmailDesign['newsletter'], 'theme' | 'points' | 'postDays' | 'every'>

/** The points a single topic makes, as someone chose or else one for each day to post on LinkedIn. 0 when it tells one story. */
export const pointsPerIssue = ({ theme, points, postDays, every }: Rhythm): number =>
  // Without a choice: fewer hardly make a theme, and more are a lot to read
  theme ? (points ?? Math.min(8, Math.max(3, postDays.length * every))) : 0

/** The LinkedIn posts for an article: one for each point when someone chose how many, or else one for each day to post */
export const postsPerIssue = ({ theme, points, postDays, every }: Rhythm): number => (theme && points) || postDays.length * every
