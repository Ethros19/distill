import { allArticles } from './article-store'
import { listArticles } from './articles'
import { publicIssues } from './issues'
import { draftAddress, syncPage } from './newsletter'
import { getSavedIssue } from './page-store'

/** Anyone can open an address, so however many do, Resend is asked once in this time */
const WAIT = 15_000
const asked = new Map<string, { at: number; answer: Promise<boolean> }>()

/**
 * Someone followed a link to an issue that isn't on the page. Its email may
 * have been sent from Resend itself, where Distill doesn't put the page first.
 * Only asks Resend about an address that a waiting email leads to.
 */
export async function catchUp(slug: string): Promise<boolean> {
  const leads = (address: string | null | undefined) => address?.endsWith(`/${slug}`)
  const [weekly, articles] = await Promise.all([draftAddress(), allArticles()])
  const article = articles.find((a) => !a.sentAt && leads(a.address))
  const id = weekly && leads(weekly.address) ? weekly.id : article?.id
  // One that someone took off stays off, whatever happened to its email
  if (!id || (await getSavedIssue(id)).off) return false
  const last = asked.get(id)
  if (last && Date.now() - last.at < WAIT) return last.answer
  const answer = (id === weekly?.id ? syncPage() : listArticles()).then(async () => (await publicIssues()).some((i) => i.slug === slug))
  asked.set(id, { at: Date.now(), answer })
  return answer
}
