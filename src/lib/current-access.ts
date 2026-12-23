import { cache } from 'react'
import { headers } from 'next/headers'
import { getAccess } from './auth'

/** Who is viewing this page. Looked up once per page view, however many components ask. */
export const getCurrentAccess = cache(async () => getAccess(await headers()))
