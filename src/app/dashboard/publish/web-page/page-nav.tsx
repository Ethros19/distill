import { SubNav } from '../sub-nav'

const ARTICLES = '/dashboard/publish/web-page'
const SETUP = '/dashboard/publish/web-page/setup'

/** The articles, and the page around them, which rarely changes */
export const PageNav = ({ current }: { current: 'articles' | 'setup' }) => (
  <SubNav label="Web page" current={current === 'setup' ? SETUP : ARTICLES} pages={[{ href: ARTICLES, label: 'Articles' }, { href: SETUP, label: 'Page setup' }]} />
)
