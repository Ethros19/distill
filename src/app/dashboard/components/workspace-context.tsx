'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { StreamConfig } from '@/lib/stream-utils'

interface Workspace {
  streams: StreamConfig[]
  companyName: string
}

const WorkspaceContext = createContext<Workspace>({ streams: [], companyName: '' })

/** Gives client components the workspace's own streams and name, loaded once by the dashboard layout */
export function WorkspaceProvider({ children, ...workspace }: Workspace & { children: ReactNode }) {
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace(): Workspace {
  return useContext(WorkspaceContext)
}
