import { getLinearConfig } from '../integration-config'
import type { Edition } from './when'

/**
 * What the team did, from Linear. Code decides every fact here: which issue
 * moved, where to, and what is waiting. The AI only shortens the wording.
 */

const API = 'https://api.linear.app/graphql'
/** Far more than a team moves in a weekend. A guard against a bulk edit. */
const MAX_PAGES = 10
/** Enough to look finished */
const NEARLY = 0.8

export interface WorkItem {
  id: string
  title: string
  url: string
}

export interface WorkGroup {
  /** The state's own name in Linear */
  state: string
  finished: boolean
  items: WorkItem[]
  /** Security work that isn't out yet: counted, never described */
  hidden: number
}

export interface ProjectDate {
  name: string
  url: string
  /** YYYY-MM-DD, or null without a date */
  due: string | null
  /** 0 to 100 */
  done: number
}

export interface Work {
  /** What moved, by the state it ended in, finished work first */
  moved: WorkGroup[]
  waiting: WorkGroup[]
  dated: ProjectDate[]
  /** Nearly finished, but without a date */
  undated: ProjectDate[]
}

interface State {
  name: string
  type: string
}
export interface IssueNode {
  identifier: string
  title: string
  url: string
  state: State
  labels: { nodes: { name: string }[] }
  history?: { nodes: { createdAt: string; toState: State | null }[] }
}
interface ProjectNode {
  name: string
  url: string
  targetDate: string | null
  progress: number
  status: { type: string }
}
interface Page<T> {
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
  nodes: T[]
}

const ISSUE = 'identifier title url state { name type } labels(first: 20) { nodes { name } }'
const MOVED = `query($after: String, $filter: IssueFilter) { found: issues(first: 50, after: $after, filter: $filter) { pageInfo { hasNextPage endCursor } nodes { ${ISSUE} history(first: 50) { nodes { createdAt toState { name type } } } } } }`
const WAITING = `query($after: String, $filter: IssueFilter) { found: issues(first: 100, after: $after, filter: $filter) { pageInfo { hasNextPage endCursor } nodes { ${ISSUE} } } }`
const PROJECTS = `query($after: String, $filter: ProjectFilter) { found: projects(first: 50, after: $after, filter: $filter) { pageInfo { hasNextPage endCursor } nodes { name url targetDate progress status { type } } } }`
const STATES = `query($after: String, $filter: WorkflowStateFilter) { found: workflowStates(first: 100, after: $after, filter: $filter) { pageInfo { hasNextPage endCursor } nodes { name type } } }`

async function all<T>(apiKey: string, query: string, filter: object): Promise<T[]> {
  const nodes: T[] = []
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const res: Response = await fetch(API, { method: 'POST', headers: { Authorization: apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { after, filter } }), signal: AbortSignal.timeout(30_000) })
    const json = (await res.json().catch(() => null)) as { data?: { found: Page<T> }; errors?: { message: string }[] } | null
    if (!res.ok || json?.errors || !json?.data) throw new Error(`Linear answered ${res.status}: ${json?.errors?.map((e) => e.message).join('; ') || 'no data'}`)
    nodes.push(...json.data.found.nodes)
    if (!json.data.found.pageInfo.hasNextPage) return nodes
    after = json.data.found.pageInfo.endCursor
  }
  console.error(`[paper] Linear has more than ${nodes.length} of these, so some are left out`)
  return nodes
}

/** Linear's address has the title in it, which would give away what is hidden */
const plainUrl = (url: string, id: string) => {
  const issue = `/issue/${id}`
  const at = url.indexOf(`${issue}/`)
  return at < 0 ? url : url.slice(0, at + issue.length)
}

/** By its label, or by its title when nobody labelled it. Hiding one too many does no harm. */
const SECURITY = /security|vulnerab|exploit|\bCVE-|\b(XSS|CSRF|SSRF|RLS|IDOR|RCE)\b|injection|bypass|privilege|penetration|\bpen ?test|(data|credential|token|key|password)s? (leak|expos)|(leak|expos)\w* (\w+ )?(data|credential|token|key|password)/i
const isSecurity = ({ title, labels }: IssueNode) => [title, ...labels.nodes.map((l) => l.name)].some((words) => SECURITY.test(words))
const isOut = (state: State) => state.type === 'completed'

function group(issues: { issue: IssueNode; state: State }[]): WorkGroup[] {
  const groups = new Map<string, WorkGroup>()
  for (const { issue, state } of issues) {
    const found = groups.get(state.name) ?? { state: state.name, finished: isOut(state), items: [], hidden: 0 }
    groups.set(state.name, found)
    // Checked against where it is now too: it may have been opened again since
    if (isSecurity(issue) && !(isOut(state) && isOut(issue.state))) found.hidden++
    else found.items.push({ id: issue.identifier, title: issue.title, url: plainUrl(issue.url, issue.identifier) })
  }
  return [...groups.values()].sort((a, b) => Number(b.finished) - Number(a.finished))
}

/** Issues whose last move in this time ended in work that is going on or finished */
export function movedIn(issues: IssueNode[], { from, to }: Pick<Edition, 'from' | 'to'>): WorkGroup[] {
  return group(
    issues.flatMap((issue) => {
      const last = (issue.history?.nodes ?? []).filter((h) => h.toState && new Date(h.createdAt) >= from && new Date(h.createdAt) < to).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
      return last?.toState && ['started', 'completed'].includes(last.toState.type) ? [{ issue, state: last.toState }] : []
    }),
  )
}

/** A team names its own statuses, so this goes by their type. "Paused" is often one of the backlog type. */
const LIVE = ['planned', 'started']

export type ProjectDates = Pick<Work, 'dated' | 'undated'>

export function projectDates(projects: ProjectNode[]): ProjectDates {
  const open = projects.filter((p) => LIVE.includes(p.status.type)).map((p) => ({ ...(SECURITY.test(p.name) ? { name: 'Security work', url: 'https://linear.app' } : { name: p.name, url: p.url }), due: p.targetDate, done: Math.round(p.progress * 100) }))
  return {
    dated: open.filter((p) => p.due).sort((a, b) => a.due!.localeCompare(b.due!)),
    undated: open.filter((p) => !p.due && p.done >= NEARLY * 100).sort((a, b) => b.done - a.done),
  }
}

const projectsOf = async (apiKey: string, teamId: string | null) => projectDates(await all<ProjectNode>(apiKey, PROJECTS, { accessibleTeams: { some: { id: { eq: teamId } } } }))

/** Only the projects, as they are now. Null when Linear isn't connected. */
export async function readProjects(): Promise<ProjectDates | null> {
  const { configured, apiKey, teamId } = await getLinearConfig()
  return configured && apiKey ? projectsOf(apiKey, teamId) : null
}

/** Null when Linear isn't connected */
export async function readWork(edition: Pick<Edition, 'from' | 'to'>, waitingStates: string[]): Promise<Work | null> {
  const { configured, apiKey, teamId } = await getLinearConfig()
  if (!configured || !apiKey) return null
  const team = { team: { id: { eq: teamId } } }
  const [moved, waiting, projects] = await Promise.all([
    // Without an end, because one that was touched again since also moved in this time
    all<IssueNode>(apiKey, MOVED, { ...team, updatedAt: { gte: edition.from.toISOString() } }),
    waitingStates.length > 0 ? all<IssueNode>(apiKey, WAITING, { ...team, state: { name: { in: waitingStates } } }) : [],
    projectsOf(apiKey, teamId),
  ])
  return { moved: movedIn(moved, edition), waiting: group(waiting.map((issue) => ({ issue, state: issue.state }))), ...projects }
}

/** The states a team can choose to see under "waiting". Empty when Linear isn't connected or doesn't answer. */
export async function workStates(): Promise<string[]> {
  try {
    const { configured, apiKey, teamId } = await getLinearConfig()
    if (!configured || !apiKey) return []
    const states = await all<State>(apiKey, STATES, { team: { id: { eq: teamId } } })
    return [...new Set(states.filter((s) => ['unstarted', 'started'].includes(s.type)).map((s) => s.name))]
  } catch (error) {
    console.error('[paper] Linear states not read:', error instanceof Error ? error.message : error)
    return []
  }
}
