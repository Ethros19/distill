'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; message?: string }> {
  const res = await fetch(`/api/auth${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, message: data?.message }
}

const FIELD =
  'mt-2 block w-full rounded-lg border border-edge bg-panel px-4 py-3 text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const LABEL = 'block text-xs font-medium uppercase tracking-wider text-dim'
const TOO_MANY = 'Too many tries. Wait a minute, then try again.'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const expired = searchParams.get('expired') === '1'
  const [email, setEmail] = useState(searchParams.get('email') ?? '')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)

  async function run(action: () => Promise<void>) {
    setError('')
    setNotice('')
    setLoading(true)
    try {
      await action()
    } catch {
      setError('Something went wrong. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }

  const sendCode = () =>
    run(async () => {
      const res = await post('/email-otp/send-verification-otp', { email: email.trim(), type: 'sign-in' })
      if (!res.ok) {
        setError(res.status === 429 ? TOO_MANY : res.message || "Couldn't send a code. Try again.")
        return
      }
      setCode('')
      setStep('code')
      // Said the same way whether or not the address has access
      setNotice(`If ${email.trim()} has access, a 6-digit code is on its way. It can take a minute, so check spam too.`)
    })

  const signIn = () =>
    run(async () => {
      const res = await post('/sign-in/email-otp', { email: email.trim(), otp: code })
      if (res.ok) {
        const next = searchParams.get('next') ?? ''
        // Only ever a page of this app
        router.push(/^\/dashboard(?:[/?]|$)/.test(next) ? next : '/dashboard')
        return
      }
      setError(res.status === 429 ? TOO_MANY : "That code didn't work. Check it, or get a new one.")
    })

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-canvas px-4">
      <div
        className="pointer-events-none fixed inset-0"
        style={{ background: 'radial-gradient(ellipse at 50% 20%, var(--accent-wash), transparent 60%)' }}
      />
      <div className="relative w-full max-w-sm animate-fade-up">
        <div className="text-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="72"
            height="72"
            viewBox="0 0 32 32"
            className="mx-auto mb-6"
          >
            <circle cx="16" cy="16" r="14" fill="none" stroke="var(--accent)" strokeWidth="1" opacity="0.4" />
            <circle cx="16" cy="16" r="8" fill="none" stroke="var(--accent)" strokeWidth="0.75" opacity="0.25" />
            <circle cx="16" cy="16" r="2.5" fill="var(--accent)" />
            <circle cx="16" cy="2" r="1.5" fill="var(--accent)" opacity="0.5" />
            <circle cx="28.5" cy="20" r="1.5" fill="var(--accent)" opacity="0.35" />
            <circle cx="5" cy="23" r="1.5" fill="var(--accent)" opacity="0.25" />
          </svg>
          <h1 className="font-display text-5xl tracking-tight text-ink">Distill</h1>
          <p className="mt-3 text-sm tracking-wide text-dim">Signal Intelligence</p>
        </div>

        {expired && (
          <p className="mt-8 text-center text-sm text-sig-high">
            Your session has expired. Please sign in again.
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void (step === 'email' ? sendCode() : signIn())
          }}
          className={expired ? 'mt-5 space-y-5' : 'mt-12 space-y-5'}
        >
          {step === 'email' ? (
            <div>
              <label htmlFor="email" className={LABEL}>
                Work email
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                className={FIELD}
                placeholder="you@company.com"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="code" className={LABEL}>
                Sign-in code
              </label>
              <input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                pattern="[0-9]{6}"
                title="The 6-digit code from the email"
                required
                autoFocus
                className={`${FIELD} text-center font-mono text-2xl tracking-[0.4em]`}
                placeholder="000000"
              />
            </div>
          )}

          {notice && (
            <p role="status" className="text-sm text-dim">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-sig-high">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-ink px-4 py-3 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading ? 'One moment\u2026' : step === 'email' ? 'Email me a code' : 'Sign in'}
          </button>

          <div className="flex justify-between text-xs text-dim">
            {step === 'email' ? (
              <button
                type="button"
                disabled={!email.trim()}
                onClick={() => {
                  setError('')
                  setStep('code')
                }}
                className="hover:text-ink disabled:opacity-50"
              >
                I already have a code
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setError('')
                    setNotice('')
                    setStep('email')
                  }}
                  className="hover:text-ink"
                >
                  Use a different email
                </button>
                <button type="button" disabled={loading} onClick={() => void sendCode()} className="hover:text-ink disabled:opacity-50">
                  Send a new code
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </main>
  )
}
