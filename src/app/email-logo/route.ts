import { getEmailLogo } from '@/lib/weekly-email'

/** The company logo for emails. Public, because mail apps fetch it without signing in. */
export async function GET() {
  const logo = await getEmailLogo()
  if (!logo) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(logo.bytes), {
    headers: { 'Content-Type': logo.type, 'Cache-Control': 'public, max-age=86400' },
  })
}
