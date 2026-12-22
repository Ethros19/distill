import type { LLMSignal } from '@/lib/llm/types'
import { formatRevenue } from '@/lib/revenue'
import { SOCIALS, type EmailDesign } from './email-design'
import type { Newsletter, Overview } from './overview'

/**
 * The weekly emails as HTML. Styles are inline and the layout is a table,
 * because Outlook and Gmail ignore most of anything else.
 */

/**
 * A signal as rendered in the email. Account fields are present only when
 * known accounts sit behind the signal's evidence (see lib/account-impact.ts).
 */
export type DigestSignal = LLMSignal & {
  account_count?: number
  arr_total?: number
  impact_score?: number | null
  /** Titles of work already in hand */
  related_work?: string[]
}

export interface SignalsContent {
  periodStart: Date
  periodEnd: Date
  inputCount: number
  overview: Overview | null
  signals: DigestSignal[]
}

export interface NewsletterContent {
  periodStart: Date
  periodEnd: Date
  newsletter: Newsletter
  /** Input id to its public page, for the inputs that have one */
  links: Map<string, { url: string; label: string }>
}

export interface Brand {
  companyName?: string
  logoUrl?: string | null
  /** Where this site is, for the pictures it serves */
  base?: string
}

/** Stands in for each person's own link until the email is sent */
export const UNSUBSCRIBE = '%%UNSUBSCRIBE%%'

const FONTS = {
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function formatDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${start.toLocaleDateString('en-US', opts)} - ${end.toLocaleDateString('en-US', { ...opts, year: 'numeric' })}`
}

/** 0 for black to 1 for white */
function brightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function kit({ look }: EmailDesign) {
  // A pale brand colour is fine as a block, but can't be read as text on white
  const ink = brightness(look.color) < 0.35 ? look.color : '#222222'
  const onColor = brightness(look.color) < 0.4 ? '#ffffff' : '#111111'
  const p = (html: string, style = '') => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#333333;${style}">${html}</p>`
  const a = (url: string, label: string, style = '') => `<a href="${esc(url)}" style="color:${ink};text-decoration:underline;${style}">${esc(label)}</a>`
  return {
    ink,
    onColor,
    p,
    a,
    /** What someone typed: blank lines make paragraphs */
    typed: (text: string) => text.split(/\n\s*\n/).filter(Boolean).map((part) => p(esc(part).replace(/\n/g, '<br>'))).join(''),
    h2: (text: string) => `<h2 style="margin:32px 0 10px;font-size:20px;line-height:1.35;color:#111111;">${esc(text)}</h2>`,
    section: (text: string) => `<h2 style="margin:36px 0 14px;padding-top:24px;border-top:1px solid #e5e5e5;font-size:14px;letter-spacing:.06em;text-transform:uppercase;color:${ink};">${esc(text)}</h2>`,
    small: (html: string) => p(html, 'font-size:13px;color:#666666;'),
    labelled: (label: string, text: string) => p(`<strong>${label}:</strong> ${esc(text)}`),
  }
}

function page(design: EmailDesign, brand: Brand, name: string, body: string, footer: string): string {
  const { color, font, logo } = design.look
  const image =
    logo && brand.logoUrl
      ? `<img src="${esc(brand.logoUrl)}" alt="" height="36" style="height:36px;width:auto;max-width:160px;border:0;vertical-align:middle;margin-right:12px;">`
      : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
@media (max-width: 600px) {
  .outer { padding: 0 !important; }
  .pad { padding-left: 20px !important; padding-right: 20px !important; }
  .title { font-size: 24px !important; }
  .button { display: block !important; text-align: center !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:#f4f5f7;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;"><tr><td class="outer" align="center" style="padding:24px 12px;">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border-top:5px solid ${color};font-family:${FONTS[font]};word-break:break-word;overflow-wrap:anywhere;">
<tr><td class="pad" style="padding:24px 32px 0;font-size:16px;font-weight:bold;color:#111111;">${image}<span style="vertical-align:middle;">${esc(name)}</span></td></tr>
<tr><td class="pad" style="padding:20px 32px 16px;">
${body}
</td></tr>
<tr><td class="pad" style="padding:20px 32px 28px;border-top:1px solid #e5e5e5;">
${footer}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`
}

const h1 = (text: string) => `<h1 class="title" style="margin:0 0 6px;font-size:28px;line-height:1.25;color:#111111;">${esc(text)}</h1>`
const unsubscribe = `<a href="${UNSUBSCRIBE}" style="color:#666666;text-decoration:underline;">Unsubscribe</a> from this weekly email.`

/** For anyone: takes nothing but the newsletter, links to published sources, and what the company typed in */
export function renderNewsletter({ newsletter, periodStart, periodEnd, links }: NewsletterContent, design: EmailDesign, brand: Brand): string {
  const set = design.newsletter
  const k = kit(design)
  const sources = (ids: string[]) => {
    const found = set.sources ? ids.flatMap((id) => links.get(id) ?? []) : []
    return found.length > 0 ? k.small(`Source: ${found.map(({ url, label }) => k.a(url, label)).join(', ')}`) : ''
  }

  const body = [
    h1(newsletter.headline),
    k.small(formatDateRange(periodStart, periodEnd)),
    k.typed(set.welcome),
    k.p(esc(newsletter.intro)),
    ...newsletter.items
      .slice(0, set.stories)
      .map((item) => k.h2(item.title) + k.p(esc(item.what)) + (set.why ? k.labelled('Why it matters', item.why) : '') + sources(item.market)),
    ...(set.also && newsletter.also.length > 0
      ? [k.section('Also this week'), ...newsletter.also.map((fact) => k.p(esc(fact.text)) + sources(fact.market))]
      : []),
    set.buttonLabel && set.buttonUrl
      ? `<p style="margin:28px 0;"><a class="button" href="${esc(set.buttonUrl)}" style="display:inline-block;padding:12px 22px;background:${design.look.color};color:${k.onColor};font-size:16px;font-weight:bold;text-decoration:none;border-radius:6px;">${esc(set.buttonLabel)}</a></p>`
      : '',
    k.typed(set.closing),
  ].join('\n')

  // White pictures on the brand colour. The name shows instead when a mail app blocks pictures.
  const socials = SOCIALS.filter(({ key }) => set.socials[key]).map(
    ({ key, label }) =>
      `<a href="${esc(set.socials[key])}" title="${label}" style="display:inline-block;margin:0 8px 8px 0;background:${k.ink};border-radius:20px;color:#ffffff;font-size:11px;line-height:40px;text-align:center;text-decoration:none;"><img src="${esc(brand.base ?? '')}/email/${key}.png" alt="${label}" width="40" height="40" style="display:block;border:0;"></a>`,
  )
  const footer = [
    socials.length > 0 ? `<div style="margin:0 0 10px;">${socials.join('')}</div>` : '',
    set.address ? k.small(esc(set.address).replace(/\n/g, '<br>')) : '',
    set.footer ? k.small(esc(set.footer).replace(/\n/g, '<br>')) : '',
    k.small(unsubscribe),
  ].join('\n')
  return page(design, brand, set.name || brand.companyName || 'Weekly newsletter', body, footer)
}

/** "3 accounts · $420K ARR" for a weighted signal, or null. */
function accountLine(signal: DigestSignal): string | null {
  const count = signal.account_count ?? 0
  if (count <= 0) return null
  const accounts = `${count} account${count === 1 ? '' : 's'}`
  const arr = signal.arr_total ?? 0
  return arr > 0 ? `${accounts} · ${formatRevenue(arr)} ARR` : accounts
}

/**
 * Internal only: the overview with what calls added, then the signals, ordered
 * by impact (strength weighted by the accounts and ARR behind them) when known.
 */
export function renderSignals({ periodStart, periodEnd, inputCount, overview, signals }: SignalsContent, design: EmailDesign, brand: Brand): string {
  const set = design.signals
  const k = kit(design)
  const sorted = [...signals].sort(
    (a, b) => (b.impact_score ?? b.strength) - (a.impact_score ?? a.strength) || b.strength - a.strength,
  )
  const shown = set.limit === null ? [] : set.limit === 0 ? sorted : sorted.slice(0, set.limit)

  const brief =
    set.overview && overview
      ? [
          k.p(esc(overview.bottomLine), 'font-size:18px;color:#111111;'),
          ...overview.items.map(
            (item, i) =>
              k.h2(`${i + 1}. ${item.title}`) +
              k.p(esc(item.what)) +
              k.labelled('Why it matters', item.why) +
              (set.nextSteps && item.action ? k.labelled('Next step', item.action) : ''),
          ),
          ...(set.also && overview.also.length > 0 ? [k.section('Also worth knowing'), ...overview.also.map((fact) => k.p(esc(fact.text)))] : []),
        ]
      : []

  const found = `${signals.length} signal${signals.length === 1 ? '' : 's'} from ${inputCount} inputs`
  const list =
    set.limit === null
      ? []
      : [
          k.section('Internal signals'),
          k.small(shown.length < signals.length ? `${found}. Showing the top ${shown.length}.` : found),
          ...shown.map((signal) => {
            const facts = [`Strength ${signal.strength}`, set.accounts ? accountLine(signal) : null, `${signal.evidence.length} input${signal.evidence.length === 1 ? '' : 's'}`]
            return [
              k.h2(signal.statement),
              k.small(esc(facts.filter(Boolean).join(' · '))),
              set.reasoning ? k.p(esc(signal.reasoning)) : '',
              set.actions && signal.suggested_action
                ? `<div style="margin:0 0 14px;padding:12px 16px 1px;border-left:4px solid ${design.look.color};background:#f7f7f9;">${k.labelled('Action', signal.suggested_action)}</div>`
                : '',
              set.work && signal.related_work?.length ? k.small(`<strong>Already in Linear:</strong> ${esc(signal.related_work.join('; '))}`) : '',
              set.themes && signal.themes.length > 0 ? k.small(esc(signal.themes.map((t) => t.replace(/_/g, ' ')).join(' · '))) : '',
            ].join('\n')
          }),
        ]

  const body = [
    h1('Weekly Signals'),
    k.small(formatDateRange(periodStart, periodEnd)),
    `<p style="margin:0 0 20px;padding:10px 14px;background:#fff4e5;font-size:14px;line-height:1.5;color:#7a4100;">Internal only. This holds private customer information, so please don&#39;t forward it.</p>`,
    k.typed(set.note),
    ...brief,
    ...list,
  ].join('\n')
  return page(design, brand, brand.companyName || 'Distill', body, k.small(unsubscribe))
}
