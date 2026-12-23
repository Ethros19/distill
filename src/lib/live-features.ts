/**
 * What the product can do today, from Product Context: only lines marked \u2713, each with its area.
 * Everything else there can be a plan or an internal note, so it never reaches anything published.
 */
export function liveFeatures(productContext = ''): string[] {
  let area = ''
  return productContext.split('\n').flatMap((raw) => {
    const line = raw.replace(/^[\s#*-]+/, '').replace(/\*\*/g, '').trim()
    if (!line) return []
    const marked = /[\u2713\u2714\u2705\u2717\u2718\u274c]/
    if (!marked.test(line)) {
      if (!/^\s*[-*]\s/.test(raw)) area = line.length <= 80 ? line.replace(/:$/, '') : ''
      return []
    }
    if (!/[\u2713\u2714\u2705]\ufe0f?$/.test(line) || /[\u2717\u2718\u274c]|\b(planned|in progress|beta|coming soon|not live)\b/i.test(line)) return []
    const feature = line.replace(/\s*[\u2713\u2714\u2705]\ufe0f?$/, '')
    return [area ? `${area}: ${feature}` : feature]
  })
}
