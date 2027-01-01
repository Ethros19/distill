import Link from 'next/link'

const STEPS = [
  {
    title: 'Web page',
    href: '/dashboard/publish/web-page',
    job: 'The home of every article, where anyone can read it.',
    how: 'Write an article, or have Distill write it. Check it, add your own take and publish it whenever you like.',
    forUsers: 'Distill writes the articles. An admin checks and publishes them.',
  },
  {
    title: 'Newsletter',
    href: '/dashboard/publish/newsletter',
    job: 'Brings people who already know you to an article.',
    how: 'Choose the article it leads with, and Distill makes a short email about it. While your web page is off, the email has the whole article.',
    forUsers: 'A short email leads people on your list to one of the articles.',
  },
  {
    title: 'LinkedIn posts',
    href: '/dashboard/publish/linkedin',
    job: 'Bring people who have never heard of you.',
    how: 'Each point of the article that leads the newsletter can become a post, with an image to go with it.',
    forUsers: 'Any point of the latest article can become a post from you, with an image to go with it.',
  },
]

/** The idea behind Publish. `admin` links to the pages that only Content Admins can open. */
export function Pipeline({ admin }: { admin: boolean }) {
  return (
    <div className="space-y-5 text-[15px] leading-relaxed text-ink">
      <p className="max-w-[70ch]">
        Distill reads your market every day, so your team already has something worth sharing. It picks the stories that matter to
        the people you want to reach and writes them up. You tell it in three places, and each has its own job.
      </p>
      {/* One line runs through all three: down the side on phones, across the top from tablets up */}
      <ol className="border-l-2 border-accent/30 sm:grid sm:grid-cols-3 sm:border-l-0 sm:border-t-2">
        {STEPS.map(({ title, href, job, how, forUsers }) => (
          <li key={href} className="relative pb-5 pl-5 last:pb-0 sm:pb-0 sm:pl-0 sm:pr-6 sm:pt-5 sm:last:pr-0">
            <span aria-hidden="true" className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full bg-accent sm:-top-[7px] sm:left-0" />
            <h4 className="font-medium">
              {admin || href.endsWith('/linkedin') ? <Link href={href} className="text-accent underline-offset-2 hover:underline">{title}</Link> : title}
            </h4>
            <p className="mt-1">{job}</p>
            <p className="mt-1 text-sm text-dim">{admin ? how : forUsers}</p>
          </li>
        ))}
      </ol>
      <p className="max-w-[70ch]">
        The article comes first, and the other two lead to it. LinkedIn gets someone interested, the web page lets them sign up, and the newsletter brings them back. All
        three are written from market news and public facts about your product, never from your calls or customers.
      </p>
    </div>
  )
}
