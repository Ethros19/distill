import { NextRequest, NextResponse } from 'next/server'
import { DOCUMENTS_MAX, DocumentsSchema } from '@/lib/documents'
import { saveDocuments } from '@/lib/existing-work'

/** Replace the list of documents the team has made */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const parsed = DocumentsSchema.safeParse(body?.documents)
  if (!parsed.success) {
    return NextResponse.json({ error: `Give each document a title, a full address starting with https:// and what it covers, up to ${DOCUMENTS_MAX} documents.` }, { status: 422 })
  }
  try {
    await saveDocuments(parsed.data)
    return NextResponse.json({ documents: parsed.data })
  } catch (error) {
    console.error('[documents] saving failed:', error)
    return NextResponse.json({ error: "The documents weren't saved. Try again." }, { status: 500 })
  }
}
