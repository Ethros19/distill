import { Suspense } from 'react'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { inArray } from 'drizzle-orm'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getAccess } from '@/lib/auth'
import { hasRole } from '@/lib/permissions'
import { listSubscribers } from '@/lib/subscribers'
import { AccountMenu } from './components/account-menu'
import { HelpButton } from './components/help-modal'
import { ThemeSwitcher } from './components/theme-switcher'
import { SettingsDropdown } from './components/settings-dropdown'
import { TextSizeControl } from './components/text-size-control'
import { SignalStats } from './components/signal-stats'
import NavLink from './components/NavLink'
import { WorkspaceProvider } from './components/workspace-context'
import { getStreams } from '@/lib/stream-config'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [access, subscribers, brandingRows, streams] = await Promise.all([
    getAccess(await headers()),
    listSubscribers(),
    db
      .select()
      .from(settings)
      .where(inArray(settings.key, ['company_name', 'company_logo_url'])),
    getStreams(),
  ])
  if (!access) redirect('/login')
  const managesContent = hasRole(access.role, 'contentAdmin')
  const branding = Object.fromEntries(brandingRows.map((r) => [r.key, r.value]))
  const companyName = branding.company_name || process.env.COMPANY_NAME || ''
  const companyLogoUrl = branding.company_logo_url || ''
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-edge-dim bg-canvas/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 px-4 pb-2 pt-3 sm:px-6 lg:flex-nowrap lg:py-5">
          <div className="flex min-w-0 flex-1 items-center gap-3 lg:flex-initial">
            {companyLogoUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={companyLogoUrl}
                alt={companyName || 'Company logo'}
                width={28}
                height={28}
                className="shrink-0 rounded-md"
              />
            )}
            <div className="min-w-0">
              <h1 className="line-clamp-2 font-display text-lg leading-tight sm:text-2xl tracking-tight text-ink">
                {companyName || 'Distill'}
              </h1>
              <p className="hidden text-sm leading-tight text-muted sm:block">Signal Intelligence</p>
            </div>
          </div>
          {/* A row of its own that scrolls sideways when there is no room beside the name */}
          <nav className="order-last -mx-2 mt-1 flex w-[calc(100%+1rem)] items-center gap-1 overflow-x-auto [scrollbar-width:none] lg:order-none lg:mx-0 lg:mt-0 lg:w-auto lg:overflow-visible">
            <NavLink href="/dashboard" exact>
              Overview
            </NavLink>
            <NavLink href="/dashboard/signals">
              Signals
            </NavLink>
            <NavLink href="/dashboard/radar">
              Radar
            </NavLink>
            <NavLink href="/dashboard/streams">
              Streams
            </NavLink>
            <NavLink href="/dashboard/chat">
              Chat
            </NavLink>
            <span className="mx-1 hidden h-4 w-px shrink-0 bg-edge-dim sm:inline-block" aria-hidden="true" />
            <span className="hidden text-[10px] uppercase tracking-wider text-muted sm:inline">Data</span>
            <NavLink href="/dashboard/inputs">
              Inputs
            </NavLink>
            {managesContent && (
              <>
                <NavLink href="/dashboard/sources">
                  Sources
                </NavLink>
                <NavLink href="/dashboard/accounts">
                  Accounts
                </NavLink>
              </>
            )}
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            {/* Phones have their own text size setting */}
            <div className="hidden sm:block">
              <TextSizeControl />
            </div>
            <HelpButton />
            <ThemeSwitcher />
            {managesContent && <SettingsDropdown isAccountAdmin={hasRole(access.role, 'accountAdmin')} />}
            <AccountMenu
              name={access.name}
              email={access.email}
              role={access.role}
              weeklyEmail={subscribers.some((s) => s.active && s.email === access.email)}
            />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <WorkspaceProvider streams={streams} companyName={companyName} role={access.role}>
          {children}
        </WorkspaceProvider>
      </main>
      <footer className="sticky bottom-0 border-t border-edge-dim bg-panel/80 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl">
          <Suspense>
            <SignalStats />
          </Suspense>
        </div>
      </footer>
    </div>
  )
}
