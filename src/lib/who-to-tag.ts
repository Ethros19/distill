import { inArray } from 'drizzle-orm'
import { db } from './db'
import { FEED_HEADERS } from './feed-fetch'
import { decodeEntities } from './forwarded-email'
import { parseLinkedInArticleUrl } from './linkedin'
import { inputs } from './schema'
import { NEWS_SOURCES } from './source-roles'
import { parseWebsite } from './website-scan'

/**
 * Who a LinkedIn post can tag: the publications behind its stories, and their
 * writers. Read from the article itself. LinkedIn is never opened: a page is
 * only named when the publication links to it, and is otherwise left for the
 * person to look up.
 */

export interface Tag {
  name: string
  kind: 'page' | 'person'
  /** Their LinkedIn page, or a search for it */
  url: string
  /** False when url is only a search */
  found: boolean
  /** The publication a person writes for */
  at?: string
}

const MAX_ARTICLES = 20
const MAX_WRITERS = 2
const MAX_NAME = 60
const MAX_HOPS = 3
/** Sites that publish for others, whose own page is never the one to tag */
const HOSTS = new Set(['substack', 'beehiiv', 'medium', 'wordpress', 'ghost', 'blogspot', 'github', 'webflow', 'wixsite'])
const NOT_A_PERSON = /\b(admin|author|staff|team|editor|editorial|editors|desk|guest|contributor|news|press|newsroom|sponsored|partner)\b/i

const key = (text: string) => text.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
const tidy = (text: string) => decodeEntities(text).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
const search = (kind: 'companies' | 'people' | 'all', words: string) => `https://www.linkedin.com/search/results/${kind}/?keywords=${encodeURIComponent(words)}`

/** Every LinkedIn page or profile the HTML links to, in order */
function linkedInSlugs(html: string, kinds: string): { path: string; slug: string }[] {
  const found = new Map<string, { path: string; slug: string }>()
  for (const [, kind, raw] of html.replace(/\\\//g, '/').matchAll(new RegExp(`linkedin\\.com/(${kinds})/([^\\s"'<>\\\\/?#&]+)`, 'gi'))) {
    let slug = raw
    try {
      slug = decodeURIComponent(raw)
    } catch {
      continue
    }
    if (/^[\p{L}\p{N}\p{M}_.-]+$/u.test(slug)) found.set(slug.toLowerCase(), { path: `${kind.toLowerCase()}/${encodeURIComponent(slug)}`, slug })
  }
  return [...found.values()]
}

function metaContent(html: string, name: string): string[] {
  return [...html.matchAll(/<meta\b[^>]*>/gi)].flatMap(([tag]) => {
    const named = tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i)?.[1].toLowerCase() === name
    const content = named ? (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i))?.[1] : undefined
    return content ? [tidy(content)] : []
  })
}

type Node = Record<string, unknown>
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

/** Writers named in the page's structured data. Some name them in place, others point to them. */
function writersInData(html: string): { name: string; links: string }[] {
  const nodes: Node[] = []
  const visit = (value: unknown, depth = 0) => {
    if (depth > 6) return
    if (Array.isArray(value)) value.forEach((v) => visit(v, depth + 1))
    else if (isNode(value)) {
      nodes.push(value)
      Object.values(value).forEach((v) => visit(v, depth + 1))
    }
  }
  for (const [, json] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(json))
    } catch {
      // Not valid, so the page's other data has to do
    }
  }
  return nodes
    .filter((node) => list(node['@type']).some((type) => typeof type === 'string' && /(Article|Posting)$/.test(type)))
    .flatMap((node) => list(node.author))
    .flatMap((author) => {
      if (typeof author === 'string') return [{ name: tidy(author), links: '' }]
      if (!isNode(author)) return []
      const full = typeof author.name === 'string' ? author : nodes.find((n) => n['@id'] === author['@id'] && typeof n.name === 'string')
      if (!full || list(full['@type']).includes('Organization')) return []
      return [{ name: tidy(String(full.name)), links: list(full.sameAs).filter((s) => typeof s === 'string').join(' ') }]
    })
}

function writersOf(html: string, site: string): Tag[] {
  const named = [...writersInData(html), ...[...metaContent(html, 'author'), ...metaContent(html, 'article:author')].map((name) => ({ name, links: '' }))]
  const people = new Map<string, Tag>()
  for (const { name, links } of named) {
    const words = name.split(' ')
    if (words.length < 2 || words.length > 4 || !/^[\p{L}\p{M}.'’ -]+$/u.test(name) || NOT_A_PERSON.test(name) || key(name) === key(site) || people.has(key(name))) continue
    // Someone else's profile can be on the page too, so the address has to match the name
    const [first, last] = [key(words[0]), key(words[words.length - 1])]
    const own = linkedInSlugs(links, 'in')[0] ?? linkedInSlugs(html, 'in').find(({ slug }) => new RegExp(`^${first}.{0,3}${last}`).test(key(slug)))
    people.set(key(name), { name, kind: 'person', at: site, found: Boolean(own), url: own ? `https://www.linkedin.com/${own.path}/` : search('people', `${name} ${site}`) })
  }
  return [...people.values()].slice(0, MAX_WRITERS)
}

/** Reads one public page. Each redirect is checked, so an article can't lead to a private address. */
async function readPage(address: string): Promise<{ url: URL; html: string } | null> {
  try {
    let url = parseWebsite(address)
    const signal = AbortSignal.timeout(6_000)
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await fetch(url, { headers: { ...FEED_HEADERS, Accept: 'text/html' }, redirect: 'manual', signal })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (next) {
        await res.body?.cancel()
        url = parseWebsite(new URL(next, url).toString())
        continue
      }
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) {
        await res.body?.cancel()
        return null
      }
      return { url, html: await res.text() }
    }
  } catch {
    // Down, slow or private: the feed's own name is used
  }
  return null
}

/** The publication's page, by its address. Null unless it is clearly theirs. */
function ownPage(html: string, host: string, site: string): string | null {
  const names = [...host.split('.').slice(0, -1).filter((label) => label !== 'www' && !HOSTS.has(label)), site].map(key).filter((name) => name.length > 2)
  const pages = linkedInSlugs(html, 'company|school|showcase')
  const own =
    pages.find(({ slug }) => names.includes(key(slug))) ??
    pages.find(({ slug }) => names.some((name) => name.length > 4 && key(slug).startsWith(name)))
  return own?.path ?? null
}

async function tagsForArticle(address: string, feedName: string, home: (origin: string) => Promise<string>): Promise<Tag[]> {
  const page = await readPage(address)
  const site = (page && metaContent(page.html, 'og:site_name')[0]?.split(/ [|\u2013\u2014-] /)[0].trim()) || tidy(feedName)
  if (!page) return [{ name: site, kind: 'page', found: false, url: search('companies', site) }]
  let path = ownPage(page.html, page.url.hostname, site)
  if (!path) {
    // A page under another name counts only when it is the one the whole site shows, since an article can link to the company it is about
    const pages = linkedInSlugs(page.html, 'company|school|showcase')
    const shown = pages.length > 0 ? linkedInSlugs(await home(page.url.origin), 'company|school|showcase') : []
    const both = pages.filter(({ path }) => shown.some((s) => s.path === path))
    if (both.length === 1 && shown.length === 1) path = both[0].path
  }
  return [{ name: site, kind: 'page', found: Boolean(path), url: path ? `https://www.linkedin.com/${path}/` : search('companies', site) }, ...writersOf(page.html, site)]
}

/** For each public article, by input id. An article published on LinkedIn has only its writer. */
export async function findTags(ids: string[]): Promise<Map<string, Tag[]>> {
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: inputs.id, source: inputs.source, contributor: inputs.contributor, feedUrl: inputs.feedUrl, content: inputs.rawContent })
    .from(inputs)
    .where(inArray(inputs.id, [...new Set(ids)].slice(0, MAX_ARTICLES)))
  const homes = new Map<string, Promise<string>>()
  const home = (origin: string) => {
    if (!homes.has(origin)) homes.set(origin, readPage(origin).then((page) => page?.html ?? ''))
    return homes.get(origin)!
  }
  const found = await Promise.all(
    rows.map(async ({ id, source, contributor, feedUrl, content }): Promise<[string, Tag[]]> => {
      if (feedUrl && NEWS_SOURCES.includes(source)) return [id, await tagsForArticle(feedUrl, contributor, home)]
      const writer = source === 'linkedin' && feedUrl && parseLinkedInArticleUrl(feedUrl) ? tidy(content.slice(0, 1000).match(/^By (.+)$/m)?.[1] ?? '') : ''
      return [id, writer ? [{ name: writer, kind: 'person', found: false, url: search('all', writer) }] : []]
    }),
  )
  return new Map(found)
}

/** Each once. A page someone can open wins over a search for the same name. */
export function uniqueTags(tags: Tag[]): Tag[] {
  const unique = new Map<string, Tag>()
  for (const tag of tags) {
    const had = unique.get(key(tag.name))
    if (!had || (!had.found && tag.found)) unique.set(key(tag.name), tag)
  }
  return [...unique.values()]
}

/** For the prompt, such as "Cater+Event (written by Victor Khoo)" */
export function creditLine(tags: Tag[]): string {
  const unique = uniqueTags(tags)
  const pages = unique.filter((t) => t.kind === 'page').map(({ name }) => {
    const writers = unique.filter((t) => t.at === name).map((t) => t.name)
    return writers.length > 0 ? `${name} (written by ${writers.join(' and ')})` : name
  })
  return [...pages, ...unique.filter((t) => t.kind === 'person' && !t.at).map((t) => t.name)].join('; ')
}
