const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

/**
 * The written narrative as HTML: headings, bold and paragraphs. The text is AI output built
 * from outside articles and emails, so any HTML already in it is shown as text, never run.
 */
export function narrativeHtml(markdown: string): string {
  return markdown
    .replace(/[&<>"]/g, (c) => ESCAPES[c])
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n{2,}/g, '</p><p>')
    .replace(/^(?!<[hp])(.+)/gm, '<p>$1</p>')
    // Clean up empty paragraphs
    .replace(/<p>\s*<\/p>/g, '')
    // Remove <p> wrapping around headings
    .replace(/<p>(<h3>)/g, '$1')
    .replace(/(<\/h3>)<\/p>/g, '$1')
}
