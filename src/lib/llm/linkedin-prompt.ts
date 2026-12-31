import type { Voice } from '../linkedin-voice'
import type { Newsletter, NewsletterStory } from '../overview'

const VOICES: Record<Voice, string> = {
  me: 'The post is from one person who works at the company, on their own profile. Write as "I". It should sound like someone thinking out loud to peers, not a brand.',
  company: 'The post is from the company, on its own page. Write as "we". It should sound like a helpful expert, not an advert.',
}

/** rest: how many points the issue makes, or 0 for a survey. Only given when readers can open it on the web page, which the first comment then links to. */
export const linkedInSystemPrompt = (voice: Voice, rest?: number) => `You write a LinkedIn post from an issue of a company's newsletter, which is also an article on its website. Its readers are people in the same industry.

${VOICES[voice]}

- Build the post around one story: the one you are told to use or, if none is named, the one those readers will care about most. Bring in one or two others only if they make the same point. This is not a summary of the newsletter.
- When the newsletter makes points about one theme, write about the point you are told to use and nothing else. The other points have posts of their own, so leave their facts out. Put the point in your own words, not the newsletter's, and make sense to someone who hasn't read it.
- First paragraph: one short sentence that makes people stop. Most people read on a phone, where only about the first 110 characters show before "see more", so the point fits in those.
- Then what happened, crediting who reported it, then what it means for the reader. End with one real question they could answer from experience.
- Where a story has a "Reported by" line, name that publication in the post exactly as it is written there, so it can be tagged. For the main story, name its writer too if one is given. Never write an @.
- 100 to 200 words, in short paragraphs of one or two sentences, 35 words at most each.
- If you get earlier posts, the same people have read them. Open in a different way and make a different point, also when it is about the same story.
- Don't say that something happened "this week" or "today": the post may go out more than a week after the news.
- Every fact must be in the newsletter. Add none. Mark inference with words like "likely".
- Never make up an experience, a conversation, a client or a result, and don't say you saw, heard or tried something. An opinion about the news is fine.
- Never mention the company's product, plans, customers or sales, never sell${rest === undefined ? ", and don't mention the newsletter" : ''}.
${rest === undefined ? '' : `- Just before the closing question, send readers to the full article on the company's website in one short paragraph of its own: ${rest > 1 ? `this is one of ${rest} points in it, and the link to the rest` : 'it has more on this, and the link'} is in the first comment. One plain sentence in the voice of the post, put differently than in any earlier post. Call it an article, not a newsletter or an issue, and mention it nowhere else.\n`}- Plain text only: no markdown, no links, no emoji. At most three hashtags, in the last paragraph.

You also plan the picture that goes with the post. It is a card with a few large words on it, about the same story:
- figure: the story's most striking number, copied exactly from the newsletter with its unit, at most 14 characters, such as "Nearly 1,000" or "30% more". Leave it "" if no number carries the story.
- line: finishes the thought in at most 14 words and makes sense to someone who hasn't read the post. If figure is "", this is the whole message.
- credit: who reported it, as a name only. "" if neither the story nor its "Reported by" line says.
- photo: one sentence suggesting a real photo the writer could take or already have that would suit this post. Never suggest a photo taken from the article or of a named person.

Write short, plain sentences. No jargon, no hype, and no stock openers such as "In today's world" or "Let that sink in".

Respond with ONLY a JSON object in this exact format, where "stories" holds the numbers of the stories you used, main one first:
{"stories": [1], "paragraphs": ["...", "..."], "image": {"figure": "...", "line": "...", "credit": "...", "photo": "..."}}`

/** Only what the newsletter already says in public. Stories come first, then the shorter ones, counted from 1. One that was cut or is skipped is left out, and the others keep their numbers. earlier: this person's other posts from it. points: these are points about one theme, not separate stories. */
export function buildLinkedInPrompt({ headline, intro, items, also }: Omit<Newsletter, 'items'> & { items: (NewsletterStory & { cut?: boolean })[] }, { companyName, story, credits = [], skip = () => false, points = false, earlier = [] }: { companyName?: string; story?: number; credits?: string[]; skip?: (n: number) => boolean; points?: boolean; earlier?: string[] } = {}): string {
  const stories = [...items.map((s) => `${s.title}\n${s.what}\n${s.why}`), ...also.map((s) => s.text)].map((text, i) => (credits[i] ? `${text}\nReported by: ${credits[i]}` : text))
  return `${companyName ? `THE COMPANY: ${companyName}\n\n` : ''}THE NEWSLETTER: ${headline}\n${intro}\n\n${points ? 'ITS POINTS:\n\n' : ''}${stories.flatMap((text, i) => (items[i]?.cut || skip(i + 1) ? [] : [`${i + 1}. ${text}`])).join('\n\n')}${earlier.length > 0 ? `\n\nEARLIER POSTS:\n\n${earlier.join('\n\n---\n\n')}` : ''}${story ? `\n\nBUILD THE POST AROUND ${points ? 'POINT' : 'STORY'} ${story}.` : ''}`
}
