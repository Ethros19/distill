import Link from 'next/link'

const STEPS = [
  {
    title: 'Newsletter',
    href: '/dashboard/publish',
    job: 'Keeps you in touch with people who already know you.',
    how: 'Distill writes the issue. You check it, add your own take and approve it.',
    forUsers: 'Distill writes the issue. An admin checks it and approves it.',
  },
  {
    title: 'Web page',
    href: '/dashboard/publish/web-page',
    job: 'Gives new people somewhere to read you and sign up.',
    how: 'Once the page is public, each issue you send goes on it.',
    forUsers: 'Once the page is public, each issue goes on it when it is sent.',
  },
  {
    title: 'LinkedIn posts',
    href: '/dashboard/publish/linkedin',
    job: 'Reach people who have never heard of you.',
    how: 'Any story in the issue can become a post, with an image to go with it.',
    forUsers: 'Any story in the issue can become a post from you, with an image to go with it.',
  },
]

/** The idea behind Publish. `admin` links to the pages that only Content Admins can open. */
export function Pipeline({ admin }: { admin: boolean }) {
  return (
    <div className="space-y-5 text-[15px] leading-relaxed text-ink">
      <p className="max-w-[70ch]">
        Distill reads your market every day, so your team already has something worth sharing. For each issue it picks the stories that matter to
        the people you want to reach and writes them up. You tell that one story in three places, and each has its own job.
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
        They work best together. A post gets someone interested, the web page lets them sign up, and the newsletter keeps them reading. All
        three are written from market news and public facts about your product, never from your calls or customers.
      </p>
    </div>
  )
}
