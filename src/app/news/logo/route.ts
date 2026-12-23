import { image } from '@/lib/news-response'
import { getEmailLogo } from '@/lib/weekly-email'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** The company logo, under the page's own address */
export const GET = async () => image(await getEmailLogo())
