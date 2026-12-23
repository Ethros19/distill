import { z } from 'zod'
import { GRAPHIC_SYSTEM_PROMPT, buildGraphicPrompt, type GraphicStory } from './llm/graphic-prompt'
import type { LLMProvider } from './llm/provider'
import { GraphicSchema, isTrueTo, type Graphic } from './story-graphic'

const MAX_DRAWN = 2

const AnswerSchema = z.object({ drawings: z.array(z.object({ story: z.number().int(), drawing: z.unknown() })) })

/** Drawings by story, counted from 0. One that is malformed, or holds a number the story doesn't, is left out. */
export async function chooseGraphics(stories: GraphicStory[], provider: LLMProvider, { wording = '', most = MAX_DRAWN, last }: { wording?: string; most?: number; last?: Graphic } = {}): Promise<Map<number, Graphic>> {
  const answer = await provider.generateText({ system: GRAPHIC_SYSTEM_PROMPT + wording, prompt: buildGraphicPrompt(stories, most, last && JSON.stringify(last)), quality: 'best' })
  const { drawings } = AnswerSchema.parse(JSON.parse(answer.match(/\{[\s\S]*\}/)?.[0] ?? 'null'))
  const chosen = new Map<number, Graphic>()
  for (const { story, drawing } of drawings) {
    const from = stories[story - 1]
    const graphic = GraphicSchema.safeParse(drawing)
    if (!from || !graphic.success || chosen.has(story - 1) || chosen.size >= most) continue
    if (isTrueTo(graphic.data, `${from.title} ${from.what} ${from.why}`)) chosen.set(story - 1, graphic.data)
  }
  return chosen
}
