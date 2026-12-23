import Link from 'next/link'
import type { ReactNode } from 'react'

export interface HelpSection {
  id: string
  title: string
  body: ReactNode
}

/** Sections with a list of them alongside, so nobody has to read it all to find one thing */
export function HelpArticle({ title, lead, sections }: { title: string; lead: string; sections: HelpSection[] }) {
  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-14">
      <nav aria-label="On this page" className="mb-8 lg:sticky lg:top-28 lg:mb-0 lg:self-start">
        <ul className="flex flex-wrap gap-x-5 lg:block lg:border-l lg:border-edge">
          {sections.map(({ id, title }) => (
            <li key={id}>
              <a href={`#${id}`} className="block py-1.5 text-sm text-dim hover:text-ink focus-visible:outline-2 focus-visible:outline-accent lg:pl-4">{title}</a>
            </li>
          ))}
        </ul>
      </nav>
      <article className="min-w-0">
        <h3 className="font-display text-3xl leading-tight text-ink sm:text-4xl">{title}</h3>
        <p className="mt-3 max-w-[62ch] text-lg leading-relaxed text-dim">{lead}</p>
        {sections.map(({ id, title, body }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="mt-10 scroll-mt-28 border-t border-edge pt-8">
            <h4 id={`${id}-title`} className="text-xl font-medium text-ink">{title}</h4>
            <div className="mt-3 space-y-4 text-[15px] leading-relaxed text-ink [&>p]:max-w-[70ch]">{body}</div>
          </section>
        ))}
      </article>
    </div>
  )
}

export const To = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="text-accent underline-offset-2 hover:underline">{children}</Link>
)

/** A name and what it is or does, one to a row. Leave out a row with null. */
export function Terms({ rows }: { rows: ([ReactNode, ReactNode] | null)[] }) {
  return (
    <dl className="max-w-3xl divide-y divide-edge">
      {rows.map((row, i) => row && (
        <div key={i} className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <dt className="font-medium">{row[0]}</dt>
          <dd className="text-dim [&_strong]:font-medium [&_strong]:text-ink">{row[1]}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Things done in order */
export function Steps({ steps }: { steps: (ReactNode | null)[] }) {
  return (
    <ol className="max-w-[70ch] list-decimal space-y-2 pl-5 marker:text-dim">
      {steps.map((step, i) => step && <li key={i} className="pl-1.5">{step}</li>)}
    </ol>
  )
}
