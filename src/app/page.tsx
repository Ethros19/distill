import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getAccess } from '@/lib/auth'

export default async function Home() {
  redirect((await getAccess(await headers())) ? '/dashboard' : '/login')
}
