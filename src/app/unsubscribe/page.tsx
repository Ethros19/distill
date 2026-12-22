import type { Metadata } from 'next'
import { findSubscriber } from '@/lib/subscribers'

export const metadata: Metadata = { title: 'Weekly email | Distill', robots: { index: false } }

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ id?: string; done?: string }> }) {
  const { id, done } = await searchParams
  const subscriber = !done && typeof id === 'string' ? await findSubscriber(id) : null

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-sm rounded-xl border border-edge bg-panel p-6 text-center">
        <h1 className="font-display text-xl text-ink">Weekly email</h1>
        {subscriber?.active ? (
          <form method="post" action={`/api/unsubscribe?id=${subscriber.id}`}>
            <p className="mt-2 text-sm text-dim">Stop sending it to {subscriber.email}?</p>
            <button type="submit" className="mt-5 w-full rounded-lg bg-ink px-4 py-3 text-sm font-medium text-canvas hover:opacity-90">
              Unsubscribe
            </button>
          </form>
        ) : (
          <p className="mt-2 text-sm text-dim">
            {done ? "You're unsubscribed. You won't get the weekly email again." : 'This address is no longer on the list.'}
          </p>
        )}
      </div>
    </main>
  )
}
