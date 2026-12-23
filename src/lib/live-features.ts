interface Feature {
  area: string
  feature: string
}

function released(productContext: string): Feature[] {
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
    return [{ area, feature: line.replace(/\s*[\u2713\u2714\u2705]\ufe0f?$/, '') }]
  })
}

const named = ({ area, feature }: Feature) => (area ? `${area}: ${feature}` : feature)

/**
 * What the product can do today, from Product Context: only lines marked \u2713, each with its area.
 * Everything else there can be a plan or an internal note, so it never reaches anything published.
 */
export const liveFeatures = (productContext = ''): string[] => released(productContext).map(named)

/** What a page can be about: each area with something released, followed by its features */
export const liveTopics = (productContext = ''): string[] => [...new Set(released(productContext).flatMap((f) => [...(f.area ? [f.area] : []), named(f)]))]
