import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Act } from '../act'
import { post, useAct } from '../use-act'

const ARTICLES = '/api/settings/articles'
/** About the article that leads, whoever leads now */
const CHOOSING = ['lead', 'survey']
/** About its email */
const ITS_EMAIL = ['draft', 'test', 'send', 'label']

/** Everything on the Newsletter tab. lead: the article whose email it is, or null for a survey. The rest is about readers. */
export function useNewsletter(lead: string | null, onDone: () => void): Act {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  return useAct(
    (body) => {
      const action = 'action' in body ? String(body.action) : ''
      if (CHOOSING.includes(action)) return post(ARTICLES, body)
      return lead && ITS_EMAIL.includes(action) ? post(ARTICLES, { ...body, id: lead }) : post('/api/settings/newsletter', body)
    },
    () => {
      onDone()
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
}
