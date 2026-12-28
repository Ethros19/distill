import { z } from 'zod'

/**
 * Documents the team has already made, wherever they live. Distill can't open
 * them, so each has a line on what it covers. Safe to import in the browser.
 */

export const DOCUMENTS = 'team_documents'
export const DOCUMENTS_MAX = 50

const DocumentSchema = z.object({
  /** Signals point to it by this, as they do to an input */
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
  url: z.url({ protocol: /^https?$/ }).max(2000),
  about: z.string().trim().min(1).max(600),
})
export const DocumentsSchema = z.array(DocumentSchema).max(DOCUMENTS_MAX)
export type TeamDocument = z.infer<typeof DocumentSchema>

export function readDocuments(saved: string | undefined): TeamDocument[] {
  if (!saved) return []
  try {
    return DocumentsSchema.parse(JSON.parse(saved))
  } catch {
    console.error('[documents] the saved documents are not valid; ignoring them')
    return []
  }
}
