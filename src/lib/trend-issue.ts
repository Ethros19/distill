import { WRITE_TRENDS_SYSTEM_PROMPT, buildTrendsPrompt, subjectRules, type TrendReading } from './llm/topic-prompt'
import type { LLMProvider } from './llm/provider'
import { sharedTopics, topicsOf } from './newsletter-page'
import { quarterLabel } from './quarter'
import { strategyRules } from './strategy'
import { plainWords, type TopicIssue } from './topic-issue'
import { TopicError, WrittenSchema, bracketed, creditStory, finish, linkSources, loadArticles, readArticle, readJson, sourceOf, type Article, type Voice } from './topic-writer'
import type { Trend, TrendReport } from './trends'

/**
 * Writes an issue from a quarter's Macro Trend Report. The report was written
 * for the company, partly from its own calls, so only what changed is taken
 * from it. Why it matters to the company, what to do about it, the signals
 * behind it and the early signs, which are often about the company itself, stay
 * out. Every fact comes from a published article.
 */

const MAX_TRENDS = 5
const MAX_WATCH = 3
/** An early, a middle and a late one show how it moved */
const PER_TREND = 3
const MAX_CHARS = 8_000

interface Behind {
  id: string
  week: string
}

/** Published articles behind it, in order of time, spread over the weeks it was seen in. A week's note can hold several stories, so the ones that share the most words with it are used. */
export function articlesBehind(about: string, evidence: Trend['evidence'], articles: Map<string, Pick<Article, 'title' | 'summary'>>, most = PER_TREND): Behind[] {
  const topics = topicsOf(about)
  const found: (Behind & { shared: number })[] = []
  const best = <T extends { shared: number }>(list: T[]) => list.reduce<T | undefined>((top, one) => (top && top.shared >= one.shared ? top : one), undefined)
  for (const { week, inputs } of [...evidence].sort((a, b) => a.week.localeCompare(b.week))) {
    const options = inputs.flatMap((id) => {
      const article = articles.get(id)
      const shared = article ? sharedTopics(topics, topicsOf(`${article.title} ${article.summary}`)) : 0
      return shared > 0 && !found.some((f) => f.id === id) ? [{ id, week, shared }] : []
    })
    const one = best(options)
    if (one) found.push(one)
  }
  const parts = Math.min(most, found.length)
  return Array.from({ length: parts }, (_, i) => best(found.slice(Math.round((i * found.length) / parts), Math.round(((i + 1) * found.length) / parts)))!).map(({ id, week }) => ({ id, week }))
}

export async function writeTrendsIssue(report: TrendReport, { strategy, wording, covers, publicAbout }: Voice, provider: LLMProvider): Promise<Omit<TopicIssue, 'signoff'>> {
  const quarter = quarterLabel(report.quarter)
  const ids = [...new Set([...report.trends, ...report.watch].flatMap((t) => t.evidence.flatMap((e) => e.inputs)))]
  const byId = new Map((ids.length > 0 ? await loadArticles(0, { ids }) : []).map((a) => [a.id, a]))

  const trends = report.trends
    .map(({ title, what, evidence }) => ({ title, what, articles: articlesBehind(`${title} ${what}`, evidence, byId) }))
    // One week can't show a change
    .filter(({ articles }) => new Set(articles.map((a) => a.week)).size > 1)
    .slice(0, MAX_TRENDS)
  if (trends.length < 2) throw new TopicError(`Too few of the trends in the ${quarter} report rest on published articles that readers can open, so there isn't enough to write from.`)
  const watch = report.watch
    .flatMap(({ text, evidence }) => articlesBehind(text, evidence, byId, 1))
    .slice(0, MAX_WATCH)

  const inTrends = new Set(trends.flatMap((t) => t.articles.map((a) => a.id)))
  const used = [...new Set([...inTrends, ...watch.map((w) => w.id)])]
  const readings: (TrendReading & { article: Article })[] = await Promise.all(
    used.map(async (id) => {
      const article = byId.get(id)!
      return { article, publication: article.contributor || article.label, title: article.title, date: article.at.toISOString().slice(0, 10), ...(await readArticle(article, MAX_CHARS)) }
    }),
  )
  const at = (articles: { id: string }[]) => articles.map((a) => used.indexOf(a.id))
  const written = WrittenSchema.parse(
    readJson(
      await provider.generateText({
        system: WRITE_TRENDS_SYSTEM_PROMPT + subjectRules(covers) + strategyRules(strategy) + wording,
        prompt: buildTrendsPrompt(quarter, trends.map((t) => ({ title: t.title, what: t.what, at: at(t.articles) })), at(watch), readings, publicAbout),
        quality: 'deep',
      }),
    ),
  )

  const all = readings.map(({ article, full }) => sourceOf(article, full, !inTrends.has(article.id)))
  const linked = linkSources(written.story, all)
  const inText = (text: string) => all.filter(({ url }) => text.includes(`(${bracketed(url)})`))
  const words = {
    headline: plainWords(written.headline),
    preview: plainWords(written.preview),
    intro: plainWords(linkSources(written.intro, all)),
    // Readers can always check it, also when the AI forgot every link
    story: inText(linked).length > 0 ? linked : creditStory(linked, all.filter((s) => !s.link)),
    nearby: '',
    links: watch.length > 0 ? linkSources(written.links, all) : '',
  }
  return finish({ topic: `${quarter} trends`, words, questions: written.questions, sources: inText(`${words.story}\n${words.links}`), readings, wording, provider })
}
