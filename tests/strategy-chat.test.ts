import { expect, it } from 'vitest'
import { lastDocument, renderMarkdown } from '@/app/dashboard/chat/lib/answer'
import { STRATEGY_MAX, strategyChatPrompt } from '@/lib/strategy'

it('asks chat for a full version to paste back, and fits its message limit', () => {
  const prompt = strategyChatPrompt('  We like bread. ')
  expect(prompt).toContain('\nWe like bread.\n')
  expect(prompt.split('</communication_strategy>')[1]).toContain('ready to paste back')
  // MAX_CONTENT_CHARS in the chat route
  expect(strategyChatPrompt('x'.repeat(STRATEGY_MAX)).length).toBeLessThan(24_000)
})

it('finds the document at the end of an answer', () => {
  expect(lastDocument('A\n```markdown\nfirst\n```\nB\n```markdown\n## Why\n- a\n\nHow\n```\n')).toBe('## Why\n- a\n\nHow')
  for (const none of ['No block, only `code`', '```\ncode\n```', '```markdown\ncut off']) expect(lastDocument(none)).toBeNull()
})

it('shows that document formatted, leaves real code alone, and stays safe', () => {
  const html = renderMarkdown('```markdown\n## Why\n<img src=x onerror=alert(1)>\n```\n\n```js\n## no\n```')
  expect(html).toContain('<h2>Why</h2>')
  expect(html).toContain('## no')
  expect(html).not.toContain('onerror')
})
