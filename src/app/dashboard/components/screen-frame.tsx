'use client'

import { useState, type ReactNode } from 'react'

/** Phone or Computer. On a phone there is nothing to choose. */
export function ScreenSwitch({ phone, setPhone }: { phone: boolean; setPhone: (phone: boolean) => void }) {
  return (
    <div role="group" aria-label="Show it as on a" className="hidden rounded-lg border border-edge p-0.5 sm:flex">
      {([true, false] as const).map((p) => (
        <button key={String(p)} type="button" aria-pressed={phone === p} onClick={() => setPhone(p)} className={`rounded-md px-2.5 py-1 text-xs font-medium ${phone === p ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}>
          {p ? 'Phone' : 'Computer'}
        </button>
      ))}
    </div>
  )
}

/** An email or a web page, as most readers see it: on a phone, until someone asks for the wide one */
export function ScreenFrame({ title, html, height, busy, children }: { title: string; html: string; /** Goes beside the choice of screen, also on a phone */ children?: ReactNode; /** Classes that set how tall it is */ height: string; busy?: boolean }) {
  const [phone, setPhone] = useState(true)
  return (
    <>
      <div className={`${children ? 'flex justify-between' : 'hidden justify-end sm:flex'} items-center gap-4 border-b border-edge-dim px-4 py-2`}>{children}<ScreenSwitch phone={phone} setPhone={setPhone} /></div>
      <iframe title={title} aria-busy={busy} sandbox="" srcDoc={html} className={`mx-auto block w-full bg-white ${height} ${phone ? 'max-w-[390px] sm:border-x sm:border-edge' : ''}`} />
    </>
  )
}
