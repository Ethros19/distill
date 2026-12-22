'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { Role } from '@/lib/permissions'
import type { StreamConfig } from '@/lib/stream-utils'

interface Workspace {
  streams: StreamConfig[]
  companyName: string
  /** The signed-in person's role */
  role: Role
}

const WorkspaceContext = createContext<Workspace>({ streams: [], companyName: '', role: 'user' })

/** Gives client components the workspace's own streams and name, and the person's role, loaded once by the dashboard layout */
export function WorkspaceProvider({ children, ...workspace }: Workspace & { children: ReactNode }) {
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace(): Workspace {
  return useContext(WorkspaceContext)
}
