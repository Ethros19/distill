import { FIRST_NAME_TYPED, TAKE_MAX } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import { RichTextEditor } from '../components/rich-text-editor'
import { PRIMARY, type Act } from './act'
import { Note } from './note'
import { TakeSigner } from './take-signer'

/** A person's own words, added to the draft and signed by them */
export function TakePanel({ heading, saved, take, setTake, by, setBy, name, setName, people, pageAuthor, former, changed, stale, act }: {
  heading: string
  saved: string
  take: string
  setTake: (v: string) => void
  /** '' for the author named on the web page */
  by: string
  setBy: (id: string) => void
  name: string
  setName: (v: string) => void
  people: Person[]
  pageAuthor: string
  /** Who it is from, when they no longer have access */
  former: { id: string; name: string } | null
  changed: boolean
  /** Their photo changed after the draft was made */
  stale: boolean
  act: Act
}) {
  const { busy, doing, run } = act
  const person = people.find((p) => p.id === by)
  const tooLong = take.trim().length > TAKE_MAX
  const nameless = person !== undefined && !person.name

  return (
    <section aria-labelledby="take-title" className="space-y-3 p-5">
      <div>
        <h4 id="take-title" className="text-sm font-medium text-ink">Personal take</h4>
        <p id="take-help" className="mt-1 text-sm text-dim">
          Two or three sentences on what to make of the news. They go under the opening. Leave it empty to go without.
        </p>
      </div>
      <RichTextEditor compact firstName labelledBy="take-title" describedBy="take-help" value={take} onChange={setTake} disabled={busy} />
      {take.search(FIRST_NAME_TYPED) >= 0 && <p className="text-xs text-dim">Each reader sees their own first name. Without one, and on the web page, it says &ldquo;there&rdquo;, as in &ldquo;Hi there&rdquo;.</p>}
      {tooLong && <p role="alert" className="text-xs text-sig-high">That is {(take.trim().length - TAKE_MAX).toLocaleString('en')} characters too long, counting links and formatting.</p>}
      <TakeSigner by={by} setBy={setBy} name={name} setName={setName} people={people} pageAuthor={pageAuthor} former={former} act={act} />
      {(changed || stale) && (
        <div className="space-y-2">
          <button onClick={() => run('take', { action: 'take', take, heading, by: by ? { id: by, name } : null }, take.trim() ? 'The take is in the draft.' : 'The take is out of the draft.')} disabled={busy || tooLong || (nameless && !name.trim() && !!take.trim())} className={PRIMARY}>{busy && doing === 'take' ? 'Saving\u2026' : 'Save to the draft'}</button>
          <p className="text-xs text-dim">{stale && !changed ? "The draft doesn't have their newest name or photo yet. " : ''}This also replaces any changes made in Resend.</p>
        </div>
      )}
      <Note note={act.note} at="take" />
      {!changed && !saved && by && take === '' && <p className="text-xs text-dim">Their name and photo show once there is something here.</p>}
    </section>
  )
}
