import { NextRequest, NextResponse } from 'next/server'
import { getAccess } from '@/lib/auth'
import { hasRole } from '@/lib/permissions'
import {
  FOLDER_ID_PATTERN,
  getGranolaApiKey,
  getSelectedFolderIds,
  listFolders,
  saveSelectedFolderIds,
} from '@/lib/granola'
import {
  SecretsNotConfiguredError,
  deleteSecretSetting,
  isSecretsConfigured,
  maskSecret,
  setSecretSetting,
} from '@/lib/secrets'

/**
 * Granola connection state: where the key comes from (never the key itself),
 * the folders it can read, and which ones Distill imports from.
 */
export async function GET() {
  const resolved = await getGranolaApiKey()
  const base = {
    keySource: resolved?.source ?? null,
    keyHint: resolved ? maskSecret(resolved.key) : null,
    canStoreKey: isSecretsConfigured(),
  }
  if (!resolved) {
    return NextResponse.json({ ...base, configured: false, folders: [], selected: [] })
  }

  const selected = await getSelectedFolderIds()
  try {
    const folders = await listFolders(resolved.key)
    return NextResponse.json({
      ...base,
      configured: true,
      folders: folders.map((f) => ({ id: f.id, name: f.name, parentFolderId: f.parent_folder_id })),
      selected,
    })
  } catch (error) {
    console.error('Granola folder listing failed:', error)
    return NextResponse.json({
      ...base,
      configured: true,
      folders: [],
      selected,
      error: 'Could not load folders from Granola. Check the API key and that your plan includes API access.',
    })
  }
}

/** Save folder selection ({ folderIds }) and/or an API key ({ apiKey }). */
export async function PUT(request: NextRequest) {
  let body: { folderIds?: unknown; apiKey?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const result: Record<string, unknown> = {}

  if (body.apiKey !== undefined) {
    const access = await getAccess(request.headers)
    if (!hasRole(access?.role, 'accountAdmin')) {
      return NextResponse.json({ error: 'Only an Account Admin can change the Granola key.' }, { status: 403 })
    }
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
    if (!/^grn_[A-Za-z0-9_-]{8,}$/.test(apiKey)) {
      return NextResponse.json({ error: 'That does not look like a Granola API key (grn_…)' }, { status: 422 })
    }
    if (!isSecretsConfigured()) {
      return NextResponse.json({ error: new SecretsNotConfiguredError().message }, { status: 503 })
    }
    // Prove the key works before storing it
    try {
      await listFolders(apiKey)
    } catch {
      return NextResponse.json(
        { error: 'Granola rejected that key. Check it, and that your plan includes API access.' },
        { status: 422 },
      )
    }
    await setSecretSetting('api_key_granola', apiKey)
    result.keySaved = true
  }

  if (body.folderIds !== undefined) {
    const { folderIds } = body
    if (!Array.isArray(folderIds) || folderIds.some((id) => typeof id !== 'string' || !FOLDER_ID_PATTERN.test(id))) {
      return NextResponse.json(
        { error: 'folderIds must be an array of Granola folder IDs (fol_…)' },
        { status: 422 },
      )
    }
    result.selected = await saveSelectedFolderIds(folderIds as string[])
  }

  return NextResponse.json(result)
}

/** Remove the key saved in Distill (GRANOLA_API_KEY, if set, takes over). */
export async function DELETE() {
  await deleteSecretSetting('api_key_granola')
  return NextResponse.json({ removed: true })
}
