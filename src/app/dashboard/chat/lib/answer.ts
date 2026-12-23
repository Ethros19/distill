import DOMPurify from 'isomorphic-dompurify'
import { Marked } from 'marked'

const plain = new Marked()
const marked = new Marked({
  renderer: {
    // A document someone asked for: show it formatted, as it will look where they paste it
    code({ text, lang }) {
      if (!/^(markdown|md)$/i.test(lang ?? '')) return false
      return `<div class="my-3 rounded-lg border border-edge bg-canvas px-4 py-2">${plain.parse(text, { async: false, breaks: true })}</div>`
    },
  },
})

export function renderMarkdown(md: string): string {
  return DOMPurify.sanitize(marked.parse(md, { async: false }), { ADD_ATTR: ['class'] })
}

/** The last finished document in an answer, or null when it is all conversation */
export function lastDocument(answer: string): string | null {
  return [...answer.matchAll(/^```(?:markdown|md)[ \t]*\n([\s\S]*?)\n```[ \t]*$/gim)].at(-1)?.[1].trim() || null
}

/** With its formatting, for editors and documents, and as Markdown for plain text boxes */
export async function copyFormatted(markdown: string): Promise<void> {
  if (typeof ClipboardItem === 'undefined') return navigator.clipboard.writeText(markdown)
  const blob = (type: string, text: string) => new Blob([text], { type })
  const html = DOMPurify.sanitize(plain.parse(markdown, { async: false, breaks: true }))
  await navigator.clipboard.write([new ClipboardItem({ 'text/html': blob('text/html', html), 'text/plain': blob('text/plain', markdown) })])
}
