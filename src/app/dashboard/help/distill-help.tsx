import { ROLES, ROLE_INFO, hasRole, type Role } from '@/lib/permissions'
import { SEND_WHEN, SIGNALS_WHEN } from '@/lib/send-time'
import { Steps, Terms, To, type HelpSection } from './article'

/** What each person sees depends on what they can open */
export function distillHelp(role: Role): HelpSection[] {
  const admin = hasRole(role, 'contentAdmin')
  const accountAdmin = hasRole(role, 'accountAdmin')

  const sections: (HelpSection | false)[] = [
    {
      id: 'week',
      title: 'How a week works',
      body: (
        <>
          <Steps
            steps={[
              <><strong>All week, Distill collects.</strong> News and industry newsletters come in on their own. So do your calls and customer feedback, once they are connected.</>,
              <><strong>On Monday, it makes sense of it all.</strong> This is the weekly synthesis. It picks out what happened in your market and looks for patterns in what customers told you.{admin && <> You can also start one from the settings menu, with <strong>Run synthesis now</strong>.</>}</>,
              <><strong>You read the Distillation.</strong> It takes a few minutes and tells you what changed, why it matters to you and what to do next.</>,
              <><strong>You act on it.</strong> {admin ? 'Work through the signals, and approve the newsletter when there is an issue.' : 'Look into the signals behind a story, or share one on LinkedIn.'}</>,
            ]}
          />
          <p>Two kinds of information come in, and Distill keeps them apart. <strong>Market news</strong> is public. <strong>Your side</strong> is private: calls, feedback and customers. What you publish is written from market news and public facts about your product, never from your side.</p>
        </>
      ),
    },
    {
      id: 'pages',
      title: 'What each page is for',
      body: (
        <Terms
          rows={[
            [<To key="d" href="/dashboard">Distillation</To>, 'Start here. The week in your market, most important first, with a reason and a next step for each story. History has earlier weeks.'],
            [<To key="s" href="/dashboard/signals">Signals</To>, 'Patterns in your own calls and feedback, such as several customers asking for the same thing. Open one to see who said it.'],
            [<To key="r" href="/dashboard/radar">Radar</To>, 'A short brief on each topic you follow. Good for a quick look between weekly syntheses.'],
            [<To key="t" href="/dashboard/streams">Streams</To>, 'The same topics over time: how much is being written, which themes keep coming up, and where the news backs up what customers say.'],
            [<To key="m" href="/dashboard/trends">Trends</To>, 'The Macro Trend Report, written after each quarter. It puts the weeks side by side to show slow changes that no single week does.'],
            [<To key="c" href="/dashboard/chat">Chat</To>, 'Ask a question in your own words. It answers from your news and signals.'],
            [<To key="p" href="/dashboard/publish">Publish</To>, <>{admin ? 'Turn the news into articles on your web page, a newsletter and LinkedIn posts.' : 'Turn a story from the newsletter into your own LinkedIn post.'} It has <To href="/dashboard/help/publish">its own help</To>.</>],
          ]}
        />
      ),
    },
    {
      id: 'add',
      title: 'Add something you heard',
      body: (
        <>
          <p>A comment from a customer is worth more here than in your notes. On the <To href="/dashboard">Distillation</To> page, choose <strong className="whitespace-nowrap">+ Add Feedback</strong>, paste what they said and say where it came from. Their own words work better than a summary.</p>
          <p>For something you read, choose <strong>News article or web page</strong> as the source and paste the text. It counts as market news, not as customer feedback. Add its link too: if the story goes in your newsletter, readers see it as the source. If you only have the link, use <strong className="whitespace-nowrap">+ Add Source</strong>.</p>
          <p>It counts towards the next weekly synthesis. One comment may not become a signal by itself, but it adds weight when others say the same.</p>
        </>
      ),
    },
    {
      id: 'signals',
      title: admin ? 'Work through signals' : 'Read a signal',
      body: (
        <>
          <p>A signal is a claim with evidence. Open it to read the reasoning, the suggested action and every input behind it. If the evidence looks thin, treat it as a question to ask and not as a fact.</p>
          <p>Signals start in order of <strong>impact</strong>: how much evidence there is, and how many customers and how much revenue are behind it. You can sort by each of those instead.</p>
          {admin && (
            <>
              <p>Give each one a status so your team knows where it stands: New, Acknowledged, In Progress, Resolved or Dismissed. You can add a note too, and the next synthesis takes it into account.</p>
              <p>If Linear is connected, a signal shows related work that already exists, and you can make an issue from it. <strong>Hand off to a coding agent</strong> writes a task brief for a developer.</p>
            </>
          )}
        </>
      ),
    },
    {
      id: 'emails',
      title: 'The two emails',
      body: (
        <>
          <Terms
            rows={[
              ['Signals', `For your team only. It includes calls, customer names and revenue, so please don’t forward it. It goes out by itself on ${SIGNALS_WHEN}.`],
              ['Newsletter', `For people outside your company. It is market news, and nobody gets it until an admin approves it. It comes every week or every 2 weeks. The usual time is ${SEND_WHEN}.`],
            ]}
          />
          <p>To stop or start your own Signals email, open your account menu at the top right. You can add your photo there too.</p>
        </>
      ),
    },
    admin && {
      id: 'settings',
      title: 'Settings that make it better',
      body: (
        <>
          <p>All of these are in the settings menu, under the gear. If the stories feel off, start with <strong>Product Context</strong>: it decides what counts as important to you.</p>
          <Terms
            rows={[
              [<To key="pc" href="/dashboard/product-context">Product Context</To>, 'What you make, who it is for, and what is available (✓) or planned (✗). Distill checks your website for changes and suggests updates. List documents you already have there too, so Distill links to them instead of asking you to write them again.'],
              [<To key="g" href="/dashboard/settings">General</To>, 'Your name and logo, the topics you follow (streams), and words and spelling to use everywhere.'],
              [<To key="e" href="/dashboard/settings/publish">Publish settings</To>, 'How articles are written, what goes in each email, how it all looks, and how often you send and post.'],
              [<To key="s" href="/dashboard/sources">Sources</To>, 'Where news and calls come from. Distill can recommend new ones, and Source doctor finds ones that stop working or go quiet, and looks for a new address for them.'],
              [<To key="a" href="/dashboard/accounts">Accounts</To>, 'Your customers and what they are worth to you. This is how signals are ranked by revenue.'],
              [<To key="i" href="/dashboard/inputs">Inputs</To>, 'Everything that has come in, item by item.'],
              accountAdmin ? [<To key="n" href="/dashboard/integrations">Integrations</To>, 'Connections and keys for your AI provider, email, Linear and Granola.'] : null,
              accountAdmin ? [<To key="u" href="/dashboard/users">Users</To>, 'Who can sign in, what they can do, their name and photo, and who gets the Signals email. New people get an invite with a link to sign in.'] : null,
            ]}
          />
        </>
      ),
    },
    {
      id: 'roles',
      title: 'Who can do what',
      body: (
        <>
          <Terms rows={[...ROLES].reverse().map((r) => [`${ROLE_INFO[r].label}${r === role ? ' (you)' : ''}`, `${ROLE_INFO[r].description}.`])} />
          {!accountAdmin && <p>If you need to do more, ask an Account Admin to change your role.</p>}
        </>
      ),
    },
    {
      id: 'words',
      title: 'Words we use',
      body: (
        <Terms
          rows={[
            ['Input', 'One thing that came in: an article, a call, a comment from a customer.'],
            ['Synthesis', 'The weekly run that reads the inputs and writes the Distillation and signals.'],
            ['Signal', 'A pattern across your calls and feedback that may need action.'],
            ['Stream', 'A topic you follow, such as competitors or new technology.'],
            ['Theme', 'A subject that keeps coming up across signals.'],
          ]}
        />
      ),
    },
    {
      id: 'problems',
      title: 'If something looks wrong',
      body: (
        <Terms
          rows={[
            ['The Distillation is old', <>It is written every Monday. The date is at the top of the page. {admin ? 'If it is more than a week old, open the settings menu and choose Run synthesis now.' : 'If it is more than a week old, tell an admin.'}</>],
            ['A story isn’t relevant', admin ? <>Say more about your product and customers in <To href="/dashboard/product-context">Product Context</To>. If a source is the problem, remove it in <To href="/dashboard/sources">Sources</To>.</> : 'Tell an admin. They can change what Distill looks for.'],
            ['A fact looks wrong', 'Each story lists its sources. Open them and check before you repeat it. Distill is written by AI and can make mistakes.'],
            admin ? ['News has stopped coming in', <>Open <To href="/dashboard/sources">Sources</To> and look at Source doctor. It says what is broken and offers a fix.</>] : null,
            ['You can’t find a page', 'Some pages are only for admins. Who can do what, above, explains the difference.'],
          ]}
        />
      ),
    },
  ]
  return sections.filter((s) => s !== false)
}
