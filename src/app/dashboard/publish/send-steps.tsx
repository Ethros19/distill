import { useState, type ReactNode } from 'react'
import { dayLabel, sendLabel } from '@/lib/send-time'
import { FIELD, PRIMARY, SECONDARY, people, type Act } from './act'
import { Ask } from './ask'
import { Note } from './note'

export type Step = 'approve' | 'send' | 'schedule' | 'test' | 'refresh' | 'delete'

/** The ways to send a draft that is waiting, each with its own last question */
export function SendSteps({ step, setStep, act, version, readers, canSend, canTest, slot = null, post = false, behind, testBehind, near, yourEmail, children }: {
  step: Step | null
  setStep: (step: Step | null) => void
  act: Act
  version: string
  readers: number
  canSend: boolean
  canTest: boolean
  /** The usual time, when there is one to approve it for */
  slot?: Date | null
  /** Its blog post goes up at the same moment */
  post?: boolean
  /** Said when the draft goes without the latest changes */
  behind?: string
  testBehind?: string
  /** Said when another issue goes out around this time */
  near: (at: Date) => string | null
  yourEmail: string
  /** Another button, after the ways to send it */
  children?: ReactNode
}) {
  const { busy, doing, note } = act
  const [testTo, setTestTo] = useState(yourEmail)
  const [at, setAt] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const cancel = <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
  const what = post ? 'Publish the blog post and send the email to' : 'Send this newsletter to'
  const warn = (time: Date | null) => {
    const text = time && !Number.isNaN(time.getTime()) ? near(time) : null
    return text && <p role="status" className="mt-2 rounded-lg bg-sig-high/10 px-3 py-2">{text}</p>
  }

  return (
    <>
      {(step === null || step === 'refresh') && (
        <div className="flex flex-wrap gap-2 lg:justify-end">
          {slot && <button onClick={() => setStep('approve')} disabled={!canSend || busy} className={PRIMARY}>Approve for {dayLabel(slot, 'short')}</button>}
          <button onClick={() => setStep('schedule')} disabled={!canSend || busy} className={SECONDARY}>{slot ? 'Another time' : 'Schedule'}</button>
          <button
            onClick={() => {
              setNow(new Date())
              setStep('send')
            }}
            disabled={!canSend || busy}
            className={SECONDARY}
          >
            Send now
          </button>
          <button onClick={() => setStep('test')} disabled={!canTest || busy} className={SECONDARY}>Send a test</button>
          {children}
        </div>
      )}
      {step === 'approve' && slot && (
        <Ask question={<>{what} {people(readers)} on {sendLabel(slot)}?{behind}{warn(slot)}</>}>
          <button onClick={() => act.run('send', { action: 'send', version, at: slot.toISOString() }, 'Approved.')} disabled={busy || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Approving\u2026' : 'Approve'}</button>
          {cancel}
        </Ask>
      )}
      {step === 'send' && (
        <Ask question={<>{what} {people(readers)} now? You can&apos;t undo it.{behind}{warn(now)}</>}>
          <button onClick={() => act.run('send', { action: 'send', version }, 'Sent.')} disabled={busy || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Sending\u2026' : `Send to ${people(readers)}`}</button>
          {cancel}
        </Ask>
      )}
      {step === 'schedule' && (
        <Ask
          question={
            <>
              <label className="block">
                Send at
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
              </label>
              {warn(at ? new Date(at) : null)}
            </>
          }
        >
          <button onClick={() => act.run('send', { action: 'send', version, at: new Date(at).toISOString() }, 'Scheduled.')} disabled={busy || !at || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Scheduling\u2026' : `Schedule for ${people(readers)}`}</button>
          {cancel}
        </Ask>
      )}
      {step === 'test' && (
        <Ask
          question={
            <label className="block">
              Send a test to
              <input value={testTo} onChange={(e) => setTestTo(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
              <span className="mt-1 block text-xs text-dim">Only these addresses get it, up to 5. Separate them with commas.{post && ' Links to the blog post work once that is published.'}{testBehind}</span>
            </label>
          }
        >
          <button onClick={() => act.run('test', { action: 'test', to: testTo.split(/[\s,;]+/).filter(Boolean) }, "Test sent. Check your inbox, and Gmail's Social or Promotions tab.")} disabled={busy || !testTo.trim()} className={PRIMARY}>{busy && doing === 'test' ? 'Sending\u2026' : 'Send test'}</button>
          {cancel}
        </Ask>
      )}
      <Note note={note} at="test" />
      {/* When it worked, the line under the headline says so */}
      {note?.bad && <Note note={note} at="send" />}
    </>
  )
}
