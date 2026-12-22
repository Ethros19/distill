/**
 * Turn Linear items into input text. The webhook and the history import share
 * these, so the same item gets the same content hash either way.
 */

export function formatIssue(data: Record<string, unknown>): string {
  const identifier = data.identifier as string
  const title = data.title as string
  const description = (data.description as string) || ''
  if (!title) return ''
  return `[${identifier}] ${title}${description ? `\n\n${description}` : ''}`
}

export function formatComment(data: Record<string, unknown>): string {
  const body = data.body as string
  const issue = data.issue as Record<string, unknown> | undefined
  const identifier = issue?.identifier as string | undefined
  if (!body?.trim()) return ''
  const prefix = identifier ? `[${identifier}] Comment` : 'Linear comment'
  return `${prefix}:\n\n${body}`
}

export function formatCustomerRequest(data: Record<string, unknown>): string {
  const title = (data.title as string) || ''
  const body = (data.body as string) || ''
  const customerName = (data.customerName as string) || 'Unknown customer'
  const priority = data.priority as number | undefined
  if (!title && !body) return ''
  const parts = [`Customer request from ${customerName}`]
  if (priority) parts[0] += ` (priority: ${priority})`
  if (title) parts.push(title)
  if (body) parts.push(body)
  return parts.join('\n\n')
}

export function formatProjectUpdate(data: Record<string, unknown>): string {
  const body = (data.body as string) || ''
  const project = data.project as Record<string, unknown> | undefined
  const projectName = (project?.name as string) || 'Unknown project'
  const health = data.health as string | undefined
  if (!body) return ''
  const header = health
    ? `Project update: ${projectName} (health: ${health})`
    : `Project update: ${projectName}`
  return `${header}\n\n${body}`
}

export function formatInitiativeUpdate(data: Record<string, unknown>): string {
  const body = (data.body as string) || ''
  const initiative = data.initiative as Record<string, unknown> | undefined
  const name = (initiative?.name as string) || 'Unknown initiative'
  if (!body) return ''
  return `Initiative update: ${name}\n\n${body}`
}

export function formatDocument(data: Record<string, unknown>): string {
  const title = (data.title as string) || ''
  const content = (data.content as string) || ''
  if (!title && !content) return ''
  const parts: string[] = []
  if (title) parts.push(`Linear document: ${title}`)
  if (content) parts.push(content)
  return parts.join('\n\n')
}
