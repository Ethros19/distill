import type { Person } from '@/lib/people'
import { Avatar, HeadshotButtons } from '../components/headshot'
import { FIELD, type Act } from './act'

export interface Signer {
  /** '' for the author named on the web page */
  by: string
  setBy: (id: string) => void
  /** Typed for someone whose name Distill doesn't know */
  name: string
  setName: (v: string) => void
  people: Person[]
  pageAuthor: string
  /** Who it is from, when they no longer have access */
  former: { id: string; name: string } | null
}

/** Who a take is from, with their photo */
export function TakeSigner({ by, setBy, name, setName, people, pageAuthor, former, act }: Signer & { act: Act }) {
  const { busy, run } = act
  const person = people.find((p) => p.id === by)
  const nameless = person !== undefined && !person.name
  return (
    <>
      {/* Signed the way readers see it: a face, then a name */}
      <div className="flex items-center gap-3">
        {person && <Avatar photo={person.photo} name={person.name || person.email} className="h-12 w-12 text-lg" />}
        <div className="min-w-0 flex-1">
          <label className="block text-xs font-medium text-dim">
            Who is it from?
            <select value={by} disabled={busy} onChange={(e) => setBy(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}
              {former && <option value={former.id}>{former.name} (no longer in Distill)</option>}
              <option value="">{pageAuthor ? `${pageAuthor} (as on the web page)` : 'The company'}</option>
            </select>
          </label>
        </div>
      </div>
      {person && (
        <HeadshotButtons
          photo={person.photo}
          disabled={busy}
          save={async (photo) => {
            await run('take', { action: 'headshot', id: person.id, photo }, photo ? 'Photo saved.' : 'Photo removed.')
          }}
        />
      )}
      {nameless && (
        <label className="block text-xs font-medium text-dim">
          Name readers see
          <input value={name} maxLength={100} disabled={busy} onChange={(e) => setName(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
        </label>
      )}
    </>
  )
}
