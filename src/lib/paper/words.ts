import { Marked } from 'marked'
import { toText } from './issue'

/**
 * The words of a story. What the AI made from an article is plain text. What a
 * person wrote or changed is Markdown, one block to a paragraph, so that it
 * can have lists, links and bold words.
 */

const marked = new Marked({ gfm: true, breaks: true })

/** An empty line that was typed holds only a space */
const isEmpty = (block: string) => block.replace(/&nbsp;|\s/g, '') === ''

/** Markdown in the pieces it is printed in: a paragraph, a whole list and so on */
export const toBlocks = (markdown: string): string[] =>
  marked.lexer(markdown).filter((token) => token.type !== 'space').map((token) => token.raw.replace(/^\n+/, '').trimEnd()).filter((block) => !isEmpty(block))

/** Plain text as Markdown that shows the same. A number in front stays, since someone who typed one meant a list. */
const asMarkdown = (text: string) => text.replace(/[\\`*_[\]<~]/g, '\\$&').replace(/^(#{1,6}(?= )|[-+>=])/, '\\$1')

interface Told {
  paragraphs: string[]
  rich?: boolean
}

/** What the editor shows */
export const toEdit = ({ paragraphs, rich }: Told) => toText(rich ? paragraphs : paragraphs.map(asMarkdown))

/** What is kept of it. A story that wasn't touched stays as it was. */
export const fromEdit = (markdown: string, before?: Told): Told => (before && markdown.trim() === toEdit(before).trim() ? { paragraphs: before.paragraphs, rich: before.rich } : { paragraphs: toBlocks(markdown), rich: true })
