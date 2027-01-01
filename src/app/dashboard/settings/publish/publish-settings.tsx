'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { EDITIONS, EDITION_INFO, type Edition } from '@/lib/editions'
import { FONTS, FONT_NAMES, POINTS_MAX, SOCIALS, pointsPerIssue, type EmailDesign, type Font } from '@/lib/email-design'
import { SEND_TIME, isIssueWeek, startChoices } from '@/lib/send-time'
import { ScreenSwitch } from '../../components/screen-frame'
import { SeriesSettings } from './series-settings'

/** Monday first */
const DAYS = [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, name: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day] }))

const FIELD =
  'w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'

/** What to call a field when the server says it is wrong */
const FIELD_NAMES: Record<string, string> = {
  'look.color': 'Colour',
  'newsletter.replyTo': 'Replies go to',
  'newsletter.buttonUrl': 'Button link',
  ...Object.fromEntries(SOCIALS.map(({ key, label }) => [`newsletter.socials.${key}`, label])),
}

const FONT_CHOICES = [false, true].map((serif) => (
  <optgroup key={String(serif)} label={serif ? 'Classic, with serifs' : 'Clean, without serifs'}>
    {FONT_NAMES.filter((name) => FONTS[name].serif === serif).map((name) => <option key={name} value={name}>{FONTS[name].label}</option>)}
  </optgroup>
))

interface Preview {
  subject: string
  fromName: string | null
  html: string
  sample: boolean
}

async function send<T>(url: string, method: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const name = FIELD_NAMES[data.field]
    throw new Error(`${name ? `${name}: ` : ''}${data.error ?? 'Something went wrong. Try again.'}`)
  }
  return data
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

/** What the number of points means for LinkedIn */
function pointsHint({ points, postDays, every }: EmailDesign['newsletter']): string {
  const kept = 'The number of posts changes at once, and the number of points from the next article Distill writes.'
  if (!points) return `Follows the days you post on LinkedIn, under Timing. ${kept}`
  const extra = Math.max(0, points - postDays.length * every)
  return `Each article also gets ${points === 1 ? '1 LinkedIn post' : `${points} LinkedIn posts`}.${extra > 0 ? ` You post on fewer days than that, so ${extra} ${extra === 1 ? 'has' : 'have'} no set day. Add days under Timing to change that.` : ''} ${kept}`
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-edge bg-panel p-5">
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      {children}
    </section>
  )
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-dim">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-dim">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--accent)]" />
      {label}
    </label>
  )
}

export function PublishSettings({
  initial,
  logo,
  companyName,
  you,
}: {
  initial: EmailDesign
  logo: 'none' | 'ready' | 'unsupported'
  companyName: string
  you: string
}) {
  const [saved, setSaved] = useState(initial)
  const [design, setDesign] = useState(initial)
  const [tab, setTab] = useState<Edition>('newsletter')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [to, setTo] = useState(you)
  const [phone, setPhone] = useState(true)
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const firstPreview = useRef(true)
  const [starts] = useState(() => startChoices(new Date()))
  /** The saved start stays while its weeks do, since the first issue after a new one covers a single week */
  const startAt = (start: string) => (saved.newsletter.every === 2 && isIssueWeek(new Date(start), saved.newsletter) ? saved.newsletter.start : start)

  const dirty = JSON.stringify(design) !== JSON.stringify(saved)
  const { look, newsletter, signals } = design
  const setLook = (patch: Partial<EmailDesign['look']>) => change({ ...design, look: { ...look, ...patch } })
  const setNewsletter = (patch: Partial<EmailDesign['newsletter']>) => change({ ...design, newsletter: { ...newsletter, ...patch } })
  const setSignals = (patch: Partial<EmailDesign['signals']>) => change({ ...design, signals: { ...signals, ...patch } })
  function change(next: EmailDesign) {
    setDesign(next)
    setNotice('')
  }

  // Redraw shortly after typing stops. A series that has no name yet can wait.
  useEffect(() => {
    const abort = new AbortController()
    const timer = setTimeout(
      async () => {
        try {
          setPreview(await send<Preview>('/api/settings/email/preview', 'POST', { edition: tab, design: { ...design, newsletter: { ...design.newsletter, series: design.newsletter.series.filter((s) => s.name.trim()) } } }, abort.signal))
          setPreviewError('')
        } catch (e) {
          if (!abort.signal.aborted) setPreviewError(message(e))
        }
      },
      firstPreview.current ? 0 : 400,
    )
    firstPreview.current = false
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [design, tab])

  // Leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function run(kind: 'save' | 'test', action: () => Promise<string>) {
    setBusy(kind)
    setError('')
    setNotice('')
    try {
      setNotice(await action())
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(null)
    }
  }

  const save = () =>
    run('save', async () => {
      const { design: stored } = await send<{ design: EmailDesign }>('/api/settings/email', 'PUT', design)
      setSaved(stored)
      setDesign(stored)
      return 'Saved. The next email will use this. To change a newsletter that is waiting for review, update it on the Publish page.'
    })

  const test = (edition: Edition | 'both') =>
    run('test', async () => {
      const addresses = to.split(/[\s,;]+/).filter(Boolean)
      const { sent } = await send<{ sent: number }>('/api/settings/email/test', 'POST', { edition, to: addresses, design })
      return `Sent ${sent} test email${sent === 1 ? '' : 's'}. Check your inbox, and Gmail's Social or Promotions tab.`
    })

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div role="tablist" aria-label="Settings for" className="flex rounded-lg border border-edge bg-panel p-1">
          {EDITIONS.map((e) => (
            <button
              key={e}
              role="tab"
              aria-selected={tab === e}
              onClick={() => setTab(e)}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === e ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}
            >
              {e === 'newsletter' ? 'Articles and newsletter' : EDITION_INFO[e].label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{EDITION_INFO[tab].description}.</p>

        {tab === 'newsletter' && (
          <Card title="Layout">
            <Field label="The newsletter looks like" hint={newsletter.style === 'newspaper' ? 'Black on cream, like your daily paper. Your colour marks the places that are about your company. The background below is for your web page and the Signals email.' : 'It uses the colours and fonts below.'}>
              <select value={newsletter.style} onChange={(e) => setNewsletter({ style: e.target.value as EmailDesign['newsletter']['style'] })} className={FIELD}>
                <option value="modern">A modern email</option>
                <option value="newspaper">A newspaper</option>
              </select>
            </Field>
            {newsletter.style === 'newspaper' && (
              <Field label="Pictures are in" hint="Also headshots. A GIF, a picture of your product and the icon of a series are always in colour.">
                <select value={newsletter.pictureInk} onChange={(e) => setNewsletter({ pictureInk: e.target.value as EmailDesign['newsletter']['pictureInk'] })} className={FIELD}>
                  <option value="black">Black and white</option>
                  <option value="color">Colour</option>
                </select>
              </Field>
            )}
          </Card>
        )}

        <Card title="Style, for your web page and both emails">
          <div className="flex flex-wrap gap-4">
            <Field label="Colour">
              <input type="color" value={look.color} onChange={(e) => setLook({ color: e.target.value })} className="h-9 w-16 cursor-pointer rounded border border-edge bg-canvas p-1" />
            </Field>
            <Field label="Background">
              <select value={look.background} onChange={(e) => setLook({ background: e.target.value as EmailDesign['look']['background'] })} className={FIELD}>
                <option value="warm">Warm</option>
                <option value="cool">Cool grey</option>
                <option value="white">White</option>
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Headline font">
              <select value={look.headlineFont ?? ''} onChange={(e) => setLook({ headlineFont: (e.target.value || null) as Font | null })} className={FIELD}>
                <option value="">Same as the text</option>
                {FONT_CHOICES}
              </select>
            </Field>
            <Field label="Text font">
              <select value={look.font} onChange={(e) => setLook({ font: e.target.value as Font })} className={FIELD}>{FONT_CHOICES}</select>
            </Field>
          </div>
          <p className="text-xs text-muted">Also used on your web page. Mail apps only show fonts that a phone or computer already has. iPhones, Macs and most Windows computers have these or a close match. Android shows its own clean or classic font instead.</p>
          <Check label="Show your logo" checked={look.logo} onChange={(next) => setLook({ logo: next })} />
          {logo !== 'ready' && (
            <p className="text-xs text-muted">
              {logo === 'none' ? "You haven't added a logo yet." : "Mail apps can't show this type of logo. Upload a PNG or JPG."}{' '}
              <Link href="/dashboard/settings" className="text-accent hover:text-ink">Add one in Settings</Link>
            </p>
          )}
        </Card>

        {tab === 'newsletter' ? (
          <>
            <Card title="Name and sender">
              <Field label="Newsletter name" hint="Shown at the top. The subject line starts with your company and this name, then the series and the headline.">
                <input value={newsletter.name} maxLength={80} onChange={(e) => setNewsletter({ name: e.target.value })} placeholder={companyName || 'The Weekly'} className={FIELD} />
              </Field>
              <Field label="Sender name">
                <input value={newsletter.senderName} maxLength={80} onChange={(e) => setNewsletter({ senderName: e.target.value })} placeholder={companyName || 'Your company'} className={FIELD} />
              </Field>
              <Field label="Replies go to" hint="Leave empty to use the sender address.">
                <input type="email" value={newsletter.replyTo} onChange={(e) => setNewsletter({ replyTo: e.target.value })} placeholder="hello@yourcompany.com" className={FIELD} />
              </Field>
            </Card>
            <Card title="Timing">
              <Field label="How often" hint={`Goes out on a Tuesday at ${SEND_TIME}, once someone approves it. Each issue covers the news since the one before.`}>
                <select value={newsletter.every} onChange={(e) => setNewsletter({ every: e.target.value === '2' ? 2 : 1, start: startAt((starts.find(({ start }) => isIssueWeek(new Date(start), saved.newsletter)) ?? starts[0]).start) })} className={FIELD}>
                  <option value={1}>Every week</option>
                  <option value={2}>Every 2 weeks</option>
                </select>
              </Field>
              {newsletter.every === 2 && (
                <Field label="Next issue">
                  <select value={starts.find(({ start }) => isIssueWeek(new Date(start), newsletter))?.start} onChange={(e) => setNewsletter({ start: startAt(e.target.value) })} className={FIELD}>
                    {starts.map(({ start, label }) => <option key={start} value={start}>{label}</option>)}
                  </select>
                </Field>
              )}
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-dim">Days to post on LinkedIn</legend>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map(({ day, name }) => {
                    const on = newsletter.postDays.includes(day)
                    return (
                      <label key={day} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm focus-within:ring-1 focus-within:ring-accent ${on ? 'border-accent bg-accent/10 text-ink' : 'border-edge text-dim hover:border-accent/40'}`}>
                        <input type="checkbox" checked={on} onChange={() => setNewsletter({ postDays: on ? newsletter.postDays.filter((d) => d !== day) : [...newsletter.postDays, day].sort() })} className="sr-only" />
                        <span aria-hidden="true">{name.slice(0, 3)}</span>
                        <span className="sr-only">{name}</span>
                      </label>
                    )
                  })}
                </div>
                <p className="mt-1 text-xs text-muted">{newsletter.postDays.length === 0 ? (newsletter.theme && newsletter.points ? 'No set days, so post whenever you like.' : 'One post for each newsletter, on any day.') : `${newsletter.postDays.length} a week, so ${newsletter.postDays.length * newsletter.every}${newsletter.theme && newsletter.points ? ' days' : ''} for each newsletter.`} Distill writes them when you ask, and you post them yourself.</p>
              </fieldset>
            </Card>
            <Card title="Format">
              <Field label="Each newsletter starts as" hint="You can change it for any newsletter under Publish.">
                <select value={newsletter.format} onChange={(e) => setNewsletter({ format: e.target.value as EmailDesign['newsletter']['format'] })} className={FIELD}>
                  <option value="topic">An article from your web page</option>
                  <option value="survey">A survey of the news</option>
                </select>
              </Field>
              <Field label="An article is" hint={newsletter.theme ? 'Each point is a section of the article, and a LinkedIn post.' : 'One person or company, and what happened to them.'}>
                <select value={newsletter.theme ? 'theme' : 'story'} onChange={(e) => setNewsletter({ theme: e.target.value === 'theme' })} className={FIELD}>
                  <option value="story">One real story</option>
                  <option value="theme">One theme, in points</option>
                </select>
              </Field>
              {newsletter.theme && (
                <Field label="Points in each article" hint={pointsHint(newsletter)}>
                  <select value={newsletter.points ?? ''} onChange={(e) => setNewsletter({ points: Number(e.target.value) || null })} className={FIELD}>
                    <option value="">One for each LinkedIn day ({pointsPerIssue({ ...newsletter, points: null })})</option>
                    {Array.from({ length: POINTS_MAX }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                  </select>
                </Field>
              )}
              <Field label="The email has" hint={newsletter.email === 'short' ? 'It opens the article, lists its points and leads to it on your web page. What comes after the story is in the email too, with its pictures. While that is off, the email has the whole article.' : 'Readers get everything in the email. If your web page is on, the article is there too.'}>
                <select value={newsletter.email} onChange={(e) => setNewsletter({ email: e.target.value as EmailDesign['newsletter']['email'] })} className={FIELD}>
                  <option value="short">The opening, and links to the story</option>
                  <option value="whole">The whole article</option>
                </select>
              </Field>
              {newsletter.format === 'topic' && (
                <Field label="Articles Distill writes" hint={newsletter.choices > 1 ? `Written on the Monday of a newsletter, each on its own theme${newsletter.series.length > 1 ? ' and from a different series' : ''}. They wait as drafts under Web page, and the next round brings new ones all the same.` : 'You choose a topic, and Distill writes that one.'}>
                  <select value={newsletter.choices} onChange={(e) => setNewsletter({ choices: Number(e.target.value) as 1 | 2 | 3 })} className={FIELD}>
                    <option value={1}>One, on a topic you choose</option>
                    <option value={2}>2 to choose from</option>
                    <option value={3}>3 to choose from</option>
                  </select>
                </Field>
              )}
            </Card>
            <Card title="Series">
              <SeriesSettings series={newsletter.series} brand={look.color} onChange={(series) => setNewsletter({ series })} />
            </Card>
            <Card title="What a survey includes">
              <Field label="Main stories, at most">
                <select value={newsletter.stories} onChange={(e) => setNewsletter({ stories: Number(e.target.value) })} className={FIELD}>
                  {[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
                </select>
              </Field>
              <Check label="Why it matters" checked={newsletter.why} onChange={(why) => setNewsletter({ why })} />
              <Check label="How we help, where your product answers a story" checked={newsletter.help} onChange={(help) => setNewsletter({ help })} />
              <Check label="Pictures, drawn from the stories or of your product" checked={newsletter.pictures} onChange={(pictures) => setNewsletter({ pictures })} />
              <Check label="Links to sources" checked={newsletter.sources} onChange={(sources) => setNewsletter({ sources })} />
              <Check label="Also worth knowing" checked={newsletter.also} onChange={(also) => setNewsletter({ also })} />
            </Card>
            <Card title="Your own words">
              <Field label="Opening message" hint="Shown in every issue under the headline, with a line between it and that issue's introduction.">
                <textarea rows={3} maxLength={1000} value={newsletter.welcome} onChange={(e) => setNewsletter({ welcome: e.target.value })} className={FIELD} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Button text">
                  <input value={newsletter.buttonLabel} maxLength={40} onChange={(e) => setNewsletter({ buttonLabel: e.target.value })} placeholder="Book a demo" className={FIELD} />
                </Field>
                <Field label="Button link">
                  <input value={newsletter.buttonUrl} onChange={(e) => setNewsletter({ buttonUrl: e.target.value })} placeholder="yourcompany.com/demo" className={FIELD} />
                </Field>
              </div>
              <Field label="Closing message">
                <textarea rows={3} maxLength={1000} value={newsletter.closing} onChange={(e) => setNewsletter({ closing: e.target.value })} className={FIELD} />
              </Field>
            </Card>
            <Card title="Social links, address and footer">
              <div className="grid gap-3 sm:grid-cols-2">
                {SOCIALS.map(({ key, label }) => (
                  <Field key={key} label={label}>
                    <input value={newsletter.socials[key]} onChange={(e) => setNewsletter({ socials: { ...newsletter.socials, [key]: e.target.value } })} className={FIELD} />
                  </Field>
                ))}
              </div>
              <Field label="Postal address" hint="Shown at the bottom. Many countries require one in emails to customers.">
                <textarea rows={2} maxLength={300} value={newsletter.address} onChange={(e) => setNewsletter({ address: e.target.value })} placeholder={'1 Main Street\nYour city'} className={FIELD} />
              </Field>
              <Field label="Footer text">
                <textarea rows={2} maxLength={500} value={newsletter.footer} onChange={(e) => setNewsletter({ footer: e.target.value })} className={FIELD} />
              </Field>
            </Card>
          </>
        ) : (
          <>
            <Card title="Distillation">
              <Check label="Include the Distillation" checked={signals.overview} onChange={(overview) => setSignals({ overview })} />
              {signals.overview && (
                <div className="space-y-3 pl-6">
                  <Check label="Next steps" checked={signals.nextSteps} onChange={(nextSteps) => setSignals({ nextSteps })} />
                  <Check label="Also worth knowing" checked={signals.also} onChange={(also) => setSignals({ also })} />
                </div>
              )}
            </Card>
            <Card title="Internal signals">
              <Field label="How many to include">
                <select
                  value={signals.limit ?? 'none'}
                  onChange={(e) => setSignals({ limit: e.target.value === 'none' ? null : Number(e.target.value) })}
                  className={FIELD}
                >
                  <option value={0}>All of them</option>
                  <option value={3}>Top 3</option>
                  <option value={5}>Top 5</option>
                  <option value={10}>Top 10</option>
                  <option value="none">None</option>
                </select>
              </Field>
              {signals.limit !== null && (
                <>
                  <Check label="Explanation" checked={signals.reasoning} onChange={(reasoning) => setSignals({ reasoning })} />
                  <Check label="Suggested action" checked={signals.actions} onChange={(actions) => setSignals({ actions })} />
                  <Check label="Number of accounts and revenue" checked={signals.accounts} onChange={(accounts) => setSignals({ accounts })} />
                  <Check label="Work already done or in Linear" checked={signals.work} onChange={(work) => setSignals({ work })} />
                  <Check label="Themes" checked={signals.themes} onChange={(themes) => setSignals({ themes })} />
                </>
              )}
            </Card>
            <Card title="Your own words">
              <Field label="Note to the team" hint="Shown every week, at the top.">
                <textarea rows={3} maxLength={1000} value={signals.note} onChange={(e) => setSignals({ note: e.target.value })} className={FIELD} />
              </Field>
            </Card>
          </>
        )}
      </div>

      <div className="space-y-4 lg:sticky lg:top-24">
        <div className="space-y-3 rounded-xl border border-edge bg-panel p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={save} disabled={!dirty || busy !== null} className={PRIMARY}>{busy === 'save' ? 'Saving\u2026' : 'Save changes'}</button>
            <span className="text-xs text-muted">{dirty ? 'You have unsaved changes.' : 'Everything is saved.'}</span>
          </div>
          <Field label="Send a test to" hint="Uses what you see here, saved or not. Only these addresses get it. Separate them with commas.">
            <input value={to} onChange={(e) => setTo(e.target.value)} className={FIELD} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => test(tab)} disabled={busy !== null || !to.trim()} className={SECONDARY}>
              {busy === 'test' ? 'Sending\u2026' : `Send test ${EDITION_INFO[tab].label}`}
            </button>
            <button onClick={() => test('both')} disabled={busy !== null || !to.trim()} className={SECONDARY}>Send both</button>
          </div>
          {error && <p role="alert" className="text-xs text-sig-high">{error}</p>}
          {notice && <p role="status" className="text-xs text-sig-low">{notice}</p>}
        </div>

        <div className="overflow-hidden rounded-xl border border-edge bg-panel">
          <div className="space-y-0.5 border-b border-edge px-4 py-3 text-xs text-muted">
            <div className="float-right ml-3"><ScreenSwitch phone={phone} setPhone={setPhone} /></div>
            <p className="text-sm font-medium text-ink">{preview?.subject ?? 'Loading preview\u2026'}</p>
            {preview && <p>From {preview.fromName ?? 'Distill'}. {preview.sample ? 'This is sample content until your first synthesis.' : 'Shown with your latest content.'}</p>}
            {previewError && <p role="alert" className="text-sig-high">{previewError}</p>}
          </div>
          <iframe title="Email preview" sandbox="" srcDoc={preview?.html ?? ''} className={`mx-auto block h-[70vh] w-full bg-white ${phone ? 'max-w-[390px] sm:border-x sm:border-edge' : ''}`} />
        </div>
      </div>
    </div>
  )
}
