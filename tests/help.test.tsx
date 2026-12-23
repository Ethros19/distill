import { existsSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HelpArticle } from '@/app/dashboard/help/article'
import { distillHelp } from '@/app/dashboard/help/distill-help'
import { publishHelp } from '@/app/dashboard/help/publish-help'
import { ROLES, hasRole, requiredRole } from '@/lib/permissions'

const PAGES = { distill: distillHelp, publish: publishHelp }

describe.each(Object.entries(PAGES))('%s help', (_, sections) => {
  it.each(ROLES)('only sends a %s to pages that exist and that they can open', (role) => {
    const html = renderToStaticMarkup(<HelpArticle title="T" lead="L" sections={sections(role)} />)
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])
    expect(links.length).toBeGreaterThan(3)
    for (const link of links) {
      if (link.startsWith('#')) expect(html).toContain(`id="${link.slice(1)}"`)
      else {
        expect(existsSync(`src/app${link}/page.tsx`), link).toBe(true)
        expect(hasRole(role, requiredRole('GET', link)), link).toBe(true)
      }
    }
  })
})

it('tells Users about their own LinkedIn post, and not the rest of Publish', () => {
  expect(publishHelp('user').map((s) => s.id)).toEqual(['idea', 'linkedin', 'questions'])
})
