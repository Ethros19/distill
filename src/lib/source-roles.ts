/**
 * What each kind of source is for. Conversations lead synthesis. Work items
 * say what the team is already doing, so they are matched to signals and never
 * create one.
 */

/** Everything the Linear webhook and import store */
export const LINEAR_SOURCES = ['linear', 'linear-customer-request', 'linear-project-update', 'linear-initiative', 'linear-document']

/** Work trackers: matched to signals, never evidence for one */
export const WORK_SOURCES = LINEAR_SOURCES

/** Someone talking to the team: the strongest evidence there is */
export const CONVERSATION_SOURCES = ['granola', 'meeting', 'phone_call']

/** Published news: market context even when it reads like product feedback */
export const NEWS_SOURCES = ['rss']

/** Published articles, from a feed or added by hand: they count as read, and their links can be shown to readers */
export const ARTICLE_SOURCES = [...NEWS_SOURCES, 'url']
