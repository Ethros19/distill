import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ---------------------------------------------------------------------------
// In-memory settings + inputs behind a minimal Drizzle-shaped mock
// ---------------------------------------------------------------------------

const settingsStore = new Map<string, string>()
const inserted: Record<string, unknown>[] = []
let existingHashes: string[] = []

vi.mock('@/lib/schema', () => ({
  settings: { key: 'settings.key' },
  inputs: { contentHash: 'inputs.contentHash', id: 'inputs.id' },
}))

vi.mock('drizzle-orm', () => ({
  eq: (_col: unknown, value: unknown) => ({ value }),
  inArray: () => ({}),
}))

vi.mock('@/lib/db', () => ({
  db: {
    query: {
      settings: {
        findFirst: async ({ where }: { where: { value: string } }) => {
          const value = settingsStore.get(where.value)
          return value === undefined ? undefined : { key: where.value, value }
        },
      },
    },
    insert: () => ({
      values: (vals: Record<string, unknown>) => ({
        onConflictDoUpdate: async () => {
          settingsStore.set(vals.key as string, vals.value as string)
        },
        onConflictDoNothing: () => ({
          returning: async () => {
            inserted.push(vals)
            return [{ id: `input-${inserted.length}` }]
          },
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: async () => existingHashes.map((contentHash) => ({ contentHash })),
      }),
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  },
}))

vi.mock('@/lib/structurer', () => ({
  structureInput: vi.fn(async () => ({
    summary: 's', type: 'feedback', themes: [], urgency: 3, confidence: 0.9, is_feedback: true,
  })),
}))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: vi.fn(async () => ({})) }))
vi.mock('@/lib/account-impact', () => ({ resolveAccountLink: vi.fn(async () => ({})) }))

import { syncGranolaNotes, getSelectedFolderIds, granolaContentHash } from '@/lib/granola'

const FOLDER_A = 'fol_aaaaaaaaaaaaaa'
const FOLDER_B = 'fol_bbbbbbbbbbbbbb'

function summary(id: string) {
  return {
    id, object: 'note', title: id, owner: { name: 'Me', email: 'me@withpiper.ai' },
    created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z', deleted_at: null,
  }
}

function fullNote(id: string) {
  return {
    ...summary(id), web_url: `https://notes.granola.ai/d/${id}`, summary_text: 'text',
    summary_markdown: 'md', private_notes_markdown: null, private_notes_text: null,
    attendees: [{ name: 'Jo', email: 'jo@acme.com' }], calendar_event: null,
  }
}

const notesByFolder: Record<string, string[]> = {
  [FOLDER_A]: ['not_shared00000000', 'not_onlyA000000000'],
  [FOLDER_B]: ['not_shared00000000', 'not_onlyB000000000'],
}

const fetchMock = vi.fn(async (input: URL | string) => {
  const url = new URL(input.toString())
  if (url.pathname === '/v1/notes') {
    const ids = notesByFolder[url.searchParams.get('folder_id') ?? ''] ?? []
    return new Response(JSON.stringify({ notes: ids.map(summary), hasMore: false, cursor: null }))
  }
  const id = url.pathname.split('/').pop()!
  return new Response(JSON.stringify(fullNote(id)))
})

beforeEach(() => {
  settingsStore.clear()
  inserted.length = 0
  existingHashes = []
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('GRANOLA_API_KEY', 'grn_test')
  vi.stubEnv('GRANOLA_FOLDER_IDS', '')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getSelectedFolderIds', () => {
  it('falls back to GRANOLA_FOLDER_IDS until folders are saved', async () => {
    vi.stubEnv('GRANOLA_FOLDER_IDS', `${FOLDER_A}, not-a-folder ,${FOLDER_B}`)
    expect(await getSelectedFolderIds()).toEqual([FOLDER_A, FOLDER_B])
  })

  it('uses the saved list, even when it is empty', async () => {
    vi.stubEnv('GRANOLA_FOLDER_IDS', FOLDER_A)
    settingsStore.set('granola_folder_ids', '[]')
    expect(await getSelectedFolderIds()).toEqual([])
  })
})

describe('syncGranolaNotes', () => {
  it('imports nothing when no folder is selected', async () => {
    const result = await syncGranolaNotes()
    expect(result.folders).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('imports each note once across overlapping folders', async () => {
    settingsStore.set('granola_folder_ids', JSON.stringify([FOLDER_A, FOLDER_B]))
    const result = await syncGranolaNotes()

    expect(result).toMatchObject({ folders: 2, scanned: 3, imported: 3, skipped: 0, errors: [] })
    expect(inserted.map((r) => r.contentHash).sort()).toEqual(
      ['not_shared00000000', 'not_onlyA000000000', 'not_onlyB000000000'].map(granolaContentHash).sort(),
    )
    expect(inserted.every((r) => r.source === 'granola' && r.contributor === 'jo@acme.com')).toBe(true)

    const state = JSON.parse(settingsStore.get('granola_sync_state')!)
    expect(Object.keys(state).sort()).toEqual([FOLDER_A, FOLDER_B])
  })

  it('skips notes already imported', async () => {
    settingsStore.set('granola_folder_ids', JSON.stringify([FOLDER_A]))
    existingHashes = [granolaContentHash('not_shared00000000')]
    const result = await syncGranolaNotes()
    expect(result).toMatchObject({ scanned: 2, imported: 1, skipped: 1 })
  })

  it('keeps a folder window open when its listing fails', async () => {
    settingsStore.set('granola_folder_ids', JSON.stringify([FOLDER_A, FOLDER_B]))
    settingsStore.set('granola_sync_state', JSON.stringify({ [FOLDER_B]: '2026-12-01T00:00:00.000Z' }))
    fetchMock.mockImplementationOnce(async () => new Response('nope', { status: 500 }))

    const result = await syncGranolaNotes()
    expect(result.errors).toHaveLength(1)
    const state = JSON.parse(settingsStore.get('granola_sync_state')!)
    expect(state[FOLDER_A]).toBeUndefined()
    expect(state[FOLDER_B]).not.toBe('2026-12-01T00:00:00.000Z')
  })
})
