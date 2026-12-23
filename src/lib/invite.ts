import type { EmailDesign } from './email-design'
import { esc, h1, kit, page, type Brand } from './digest'
import { ROLE_INFO, type Role } from './permissions'

/** The email someone gets when they are added, with what their role lets them do */

export type InviteRole = Role | 'emailOnly'

export interface Invite {
  to: string
  name: string
  role: InviteRole
  invitedBy: string
  company: string
  /** They also get the weekly Signals email */
  signals: boolean
  /** This app's address */
  origin: string
  /** For someone who can't sign in to turn it off */
  unsubscribe?: string
}

type Step = [title: string, text: string]

/** Each role can also do everything in the ones before it. The names are the ones on screen. */
const STEPS: Record<Role, Step[]> = {
  user: [
    ['Start with Distillation', "It's the first page you see: what stood out this week, and why it matters."],
    ['Look into Signals', 'Each signal is a pattern Distill found. Open one to see the evidence behind it.'],
    ['Ask in Chat', 'Ask a question in your own words, such as "What are customers asking for most?"'],
    ['Add what you hear', 'On Distillation, choose + Add Feedback and paste a customer quote or a note from a call.'],
    ['Write a LinkedIn post', "Publish turns this week's news into a post in your voice. You copy it into LinkedIn yourself."],
  ],
  contentAdmin: [
    ['Sort the signals', 'Set the status of each signal, so everyone can see what is being acted on.'],
    ['Review the newsletter', 'Publish > Newsletter shows the draft. It goes to readers only when someone sends it, and you can send yourself a test first.'],
    ['Look after the web page', 'Publish > Web page is where you put issues online and correct them.'],
    ['Keep it on topic', 'In the settings menu, Product Context tells Distill about your company, and Sources is what it reads.'],
  ],
  accountAdmin: [
    ['Add people', 'In the settings menu, Users is where you add someone, change their role or remove them.'],
    ['Connect your tools', 'Integrations, in the same menu, holds your connections and keys.'],
  ],
}

const EXTRA: Record<Exclude<Role, 'user'>, string> = {
  contentAdmin: 'You also look after the content',
  accountAdmin: 'And you run the account',
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

export function buildInvite({ to, name, role, invitedBy, company, signals, origin, unsubscribe }: Invite, design: EmailDesign, brand: Brand): { subject: string; html: string; text: string } {
  const k = kit(design)
  const link = `${origin}/login?email=${encodeURIComponent(to)}`
  // Someone added without a name has none to greet
  const first = name.includes('@') ? '' : name.trim().split(/\s+/)[0]
  const hello = first ? `Hello ${first},` : 'Hello,'
  const signsIn = role !== 'emailOnly'

  const title = signsIn ? 'Welcome to Distill' : "You're on the Signals list"
  const intro = signsIn
    ? `${invitedBy} added you to ${company} on Distill. It gathers feedback and industry news, and picks out what matters each week.`
    : `${invitedBy} added you to the weekly Signals email from ${company}. It picks out what matters from customer feedback and industry news.`
  const code = "There's no password. Use this email address, and we'll send you a code each time you sign in."
  const groups: { title: string; steps: Step[] }[] =
    role === 'emailOnly'
      ? [{ title: 'What to expect', steps: [['One email a week', "There's nothing to set up, and nothing to sign in to."], ['Keep it inside the company', "It can hold private customer information, so please don't forward it."]] }]
      : [
          { title: 'What you can do', steps: STEPS.user },
          ...(role === 'user' ? [] : [{ title: EXTRA.contentAdmin, steps: STEPS.contentAdmin }]),
          ...(role === 'accountAdmin' ? [{ title: EXTRA.accountAdmin, steps: STEPS.accountAdmin }] : []),
        ]
  const notes = signsIn
    ? [
        `Your role is ${ROLE_INFO[role].label}.`,
        ...(signals ? ["You'll also get the weekly Signals email. It's internal, so please don't forward it. You can turn it off from your account menu, at the top right."] : []),
        'The ? at the top of every page is a short guide.',
      ]
    : []
  const why = `You got this email because ${invitedBy} added you. If you didn't expect it, you can ignore it.`

  const button = `<p style="margin:0 0 14px;"><a class="button" href="${esc(link)}" style="display:inline-block;padding:14px 28px;background:${k.onColor};color:${k.onColor === '#ffffff' ? design.look.color : '#ffffff'};font-size:17px;line-height:1.3;font-weight:bold;text-align:center;text-decoration:none;border-radius:30px;">Sign in to Distill</a></p>`
  const body = [
    k.open(h1(title) + k.p(esc(hello)) + k.p(esc(intro))),
    signsIn ? k.bold(button + k.p(esc(code), `color:${k.onColor};`)) : '',
    ...groups.map((g) => k.panel(k.h2(g.title) + g.steps.map(([lead, text]) => k.p(`<strong style="color:${k.ink};">${esc(lead)}.</strong> ${esc(text)}`)).join(''))),
    notes.length > 0 ? k.open(notes.map((note) => k.p(esc(note))).join('')) : '',
  ].join('\n')
  const footer = k.small(esc(why)) + (unsubscribe ? k.small(k.a(unsubscribe, 'Unsubscribe')) : '')

  return {
    subject: oneLine(signsIn ? `${invitedBy} added you to ${company} on Distill` : `${invitedBy} added you to the weekly Signals email from ${company}`),
    html: page(design, brand, brand.companyName || company, 'Distill', body, footer),
    text: [
      hello,
      intro,
      ...(signsIn ? [`Sign in here: ${link}`, code] : []),
      ...groups.map((g) => [g.title, ...g.steps.map(([lead, text]) => `- ${lead}. ${text}`)].join('\n')),
      ...notes,
      why,
      ...(unsubscribe ? [`Unsubscribe: ${unsubscribe}`] : []),
    ].join('\n\n'),
  }
}
