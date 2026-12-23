import type { ReactNode } from 'react'
import { HelpNav } from './help-nav'

export default function HelpLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-8">
      <div className="border-b border-edge sm:flex sm:items-end sm:gap-8">
        <h2 className="font-display text-xl text-ink sm:pb-2.5">Help</h2>
        <HelpNav />
      </div>
      {children}
    </div>
  )
}
