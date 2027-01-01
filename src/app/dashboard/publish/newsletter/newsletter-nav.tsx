import { SubNav } from '../sub-nav'

const NEXT = '/dashboard/publish/newsletter'
const SENT = '/dashboard/publish/sent'

/** The email someone is working on, and every one that went out */
export const NewsletterNav = ({ current }: { current: 'next' | 'sent' }) => (
  <SubNav label="Newsletters" current={current === 'sent' ? SENT : NEXT} pages={[{ href: NEXT, label: 'Next newsletter' }, { href: SENT, label: 'Sent' }]} />
)
