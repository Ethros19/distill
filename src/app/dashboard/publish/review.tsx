import Link from 'next/link'
import { NewsletterError, getReview, type Review } from '@/lib/newsletter'

/** The newsletter's readers and weekly draft, or what stands in the way */
export async function loadReview(): Promise<{ review: Review } | { problem: string }> {
  try {
    return { review: await getReview() }
  } catch (error) {
    if (error instanceof NewsletterError) return { problem: error.message }
    console.error('[newsletter] page failed:', error)
    return { problem: "Couldn't reach Resend. Reload the page to try again." }
  }
}

export function Problem({ text, integrations }: { text: string; integrations: boolean }) {
  return (
    <div role="alert" className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">
      {text}
      {integrations && (
        <> <Link href="/dashboard/integrations#email" className="text-accent hover:text-ink">Open Integrations</Link></>
      )}
    </div>
  )
}
