import { inArray } from 'drizzle-orm'
import { db } from './db'
import { settings } from './schema'

export interface WorkspaceProfile {
  companyName?: string
  productContext?: string
}

/** For anything published: topic names only, since their descriptions can hold plans */
export const publicAbout = (companyName: string | undefined, streams: { label: string }[]) =>
  [companyName, `Topics: ${streams.map((s) => s.label).join(', ')}`].filter(Boolean).join('\n')

/**
 * Who this workspace belongs to, for AI prompts and headings. Settings win;
 * COMPANY_NAME and COMPANY_DESCRIPTION are the fallback.
 */
export async function getWorkspaceProfile(): Promise<WorkspaceProfile> {
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, ['company_name', 'product_context']))
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  return {
    companyName: map.company_name?.trim() || process.env.COMPANY_NAME?.trim() || undefined,
    productContext: map.product_context?.trim() || process.env.COMPANY_DESCRIPTION?.trim() || undefined,
  }
}
