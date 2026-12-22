'use client'

import type { ReactNode } from 'react'
import { hasRole, type Role } from '@/lib/permissions'
import { useWorkspace } from './workspace-context'

/** Shows its children to people with at least this role. Display only: the server checks every request itself. */
export function Can({ role, children, fallback = null }: { role: Role; children: ReactNode; fallback?: ReactNode }) {
  return hasRole(useWorkspace().role, role) ? children : fallback
}
