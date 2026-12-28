import { beforeEach, describe, expect, it, vi } from 'vitest'

const { results } = vi.hoisted(() => ({ results: [] as unknown[][] }))
vi.mock('@/lib/db', () => ({ db: { select: () => ({ from: () => ({ where: async () => results.shift() ?? [] }) }) } }))

import { DocumentsSchema, readDocuments, type TeamDocument } from '@/lib/documents'
import { checkDocuments, loadExistingWork, parseChecked } from '@/lib/existing-work'
import type { LLMProvider } from '@/lib/llm/provider'

const id = '11111111-1111-4111-8111-111111111111'
const doc: TeamDocument = { id, title: 'Why Acme', url: 'https://docs.example/why', about: 'One page for sales calls' }
const steps = [{ about: 'Buyers ask why', action: 'Write a one-pager' }, { about: 'Slow', action: 'Fix it' }]

beforeEach(() => void (results.length = 0))

describe('documents', () => {
  it('takes only web addresses', () => {
    expect(DocumentsSchema.safeParse([doc]).success).toBe(true)
    for (const url of ['javascript:alert(1)', 'docs.example', '']) expect(DocumentsSchema.safeParse([{ ...doc, url }]).success).toBe(false)
  })

  it('reads nothing from a damaged setting', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(readDocuments('{')).toEqual([])
    expect(readDocuments(undefined)).toEqual([])
  })
})

describe('parseChecked', () => {
  it('changes only steps that rest on a document that was offered', () => {
    const answer = '{"1": {"documents": ["D1", "D1", "D7"], "action": "Send Why Acme"}, "2": {"documents": ["D2", "x"], "action": "Made up"}}'
    expect(parseChecked(answer, steps, [doc])).toEqual([{ documents: [id], action: 'Send Why Acme' }, { documents: [], action: 'Fix it' }])
  })
})

describe('checkDocuments', () => {
  it('asks nothing when there is nothing to check', async () => {
    const generateText = vi.fn()
    const provider = { generateText } as unknown as LLMProvider
    expect(await checkDocuments(steps, [], provider)).toEqual(steps.map(({ action }) => ({ documents: [], action })))
    await checkDocuments([{ about: 'x', action: '' }], [doc], provider)
    expect(generateText).not.toHaveBeenCalled()
  })
})

describe('loadExistingWork', () => {
  it('finds documents and Linear items, linking only to Linear itself', async () => {
    results.push(
      [{ value: JSON.stringify([doc]) }],
      [
        { id: 'a', rawContent: '[ABC-1] Fix it\n\nBody', summary: 'S', notes: 'Linear: https://linear.app/acme/issue/ABC-1' },
        { id: 'b', rawContent: 'Plain', summary: null, notes: 'Linear: https://evil.example' },
      ],
    )
    const work = await loadExistingWork([id, 'a', 'b'])
    expect(work.get(id)).toEqual({ kind: 'document', title: 'Why Acme', url: doc.url, summary: doc.about })
    expect(work.get('a')).toEqual({ kind: 'linear', title: 'ABC-1: Fix it', url: 'https://linear.app/acme/issue/ABC-1', summary: 'S' })
    expect(work.get('b')).toEqual({ kind: 'linear', title: 'Plain' })
  })
})
