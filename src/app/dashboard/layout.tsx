import { Suspense } from 'react'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { inArray } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listSubscribers } from '@/lib/subscribers'
import { AccountMenu } from './components/account-menu'
import { HelpButton } from './components/help-modal'
import { ThemeSwitcher } from './components/theme-switcher'
import { SettingsDropdown } from './components/settings-dropdown'
import { TextSizeControl } from './components/text-size-control'
import { SignalStats } from './components/signal-stats'
import NavLink from './components/NavLink'
import { MobileNav, type NavItem } from './components/mobile-nav'
import { WorkspaceProvider } from './components/workspace-context'
import { getStreams } from '@/lib/stream-config'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [access, subscribers, brandingRows, streams] = await Promise.all([
    getCurrentAccess(),
    listSubscribers(),
    db
      .select()
      .from(settings)
      .where(inArray(settings.key, ['company_name', 'company_logo_url'])),
    getStreams(),
  ])
  if (!access) redirect('/login')
  const branding = Object.fromEntries(brandingRows.map((r) => [r.key, r.value]))
  const companyName = branding.company_name || process.env.COMPANY_NAME || ''
  const companyLogoUrl = branding.company_logo_url || ''
  const pages: NavItem[] = [
    { href: '/dashboard', label: 'Distillation', exact: true },
    { href: '/dashboard/signals', label: 'Signals' },
    { href: '/dashboard/radar', label: 'Radar' },
    { href: '/dashboard/streams', label: 'Streams' },
    { href: '/dashboard/trends', label: 'Trends' },
    { href: '/dashboard/chat', label: 'Chat' },
    { href: '/dashboard/publish', label: 'Publish' },
  ]
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-edge-dim bg-canvas/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 px-4 py-2 sm:px-6 sm:pt-3 lg:flex-nowrap lg:py-5">
          <div className="flex min-w-0 flex-1 items-center gap-3 lg:flex-initial">
            <MobileNav items={pages} />
            {companyLogoUrl && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={companyLogoUrl}
                alt={companyName || 'Company logo'}
                width={44}
                height={44}
                className="size-7 shrink-0 rounded-md object-contain sm:size-11 sm:rounded-lg"
              />
            )}
            <div className="min-w-0">
              <h1 className="line-clamp-2 font-display text-lg leading-tight sm:text-2xl tracking-tight text-ink">
                {companyName || 'Distill'}
              </h1>
              <p className="hidden text-sm leading-tight text-muted sm:block">Signal Intelligence</p>
            </div>
          </div>
          {/* Tablets get a row of its own below the name. Phones have MobileNav. */}
          <nav aria-label="Main" className="order-last -mx-2 mt-1 hidden w-[calc(100%+1rem)] items-center gap-1 overflow-x-auto sm:flex [scrollbar-width:none] lg:order-none lg:mx-0 lg:mt-0 lg:w-auto lg:overflow-visible">
            {pages.map(({ href, label, exact }) => (
              <NavLink key={href} href={href} exact={exact}>{label}</NavLink>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            {/* Phones have their own text size setting */}
            <div className="hidden sm:block">
              <TextSizeControl />
            </div>
            <HelpButton />
            <ThemeSwitcher />
            <SettingsDropdown role={access.role} />
            <AccountMenu
              name={access.name}
              email={access.email}
              role={access.role}
              photo={access.photo}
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
