import { hasRole, type Role } from '@/lib/permissions'
import { SEND_WHEN } from '@/lib/send-time'
import { Pipeline } from '../publish/pipeline'
import { Steps, Terms, To, type HelpSection } from './article'

/** Users only have the LinkedIn part, so that is all they are told about */
export function publishHelp(role: Role): HelpSection[] {
  const admin = hasRole(role, 'contentAdmin')
  const accountAdmin = hasRole(role, 'accountAdmin')

  const sections: (HelpSection | false)[] = [
    { id: 'idea', title: 'The idea', body: <Pipeline admin={admin} /> },
    admin && {
      id: 'week',
      title: 'What to do each week',
      body: (
        <>
          <Steps
            steps={[
              <>Open <To href="/dashboard/publish">Newsletter</To>. On Monday, a new draft is waiting there. Read it as one of your readers would.</>,
              <>Add a <strong>Personal take</strong>: two or three sentences on what you make of the week. It is the part only you can write.</>,
              <>Put the stories in the order you want, with the strongest first. Then check the pictures. Draw another, upload your own, or remove one that doesn’t help.</>,
              <>Choose <strong>Send a test</strong> to see it in your own inbox first.</>,
              <>Choose <strong>Approve for Tuesday</strong>. It goes to your readers on {SEND_WHEN}. If your web page is public, the issue goes on it once it is sent.</>,
              <>Open <To href="/dashboard/publish/linkedin">LinkedIn</To>, pick a story and post it. Ask your team to do the same in their own words.</>,
            ]}
          />
          <p>The newsletter never goes out without approval. If nobody approves the draft, nobody gets it, and the next Monday brings a new one.</p>
        </>
      ),
    },
    admin && {
      id: 'newsletter',
      title: 'Newsletter',
      body: (
        <Terms
          rows={[
            ['Personal take', 'Choose who it is from. Their name and photo show beside it. You can add links, pictures, quotes, lists, code, horizontal lines and other formatting, and readers see it the same way in the email and on the web page. Select a picture to describe it or remove it. First name puts in each reader’s own first name, or “there” when there isn’t one and on the web page. Save it to the draft before you send.'],
            ['How we help', <>When a story is about a problem you solve, a line says how. It only uses features marked ✓ in <To href="/dashboard/product-context">Product Context</To>, so it never promises something you don’t have yet.</>],
            ['Order of the stories', 'Drag a story by its handle, or select the handle and press the up or down arrow key. The subject line and opening stay as they were written. When another story leads, choose Rewrite the opening to match them to it. That also updates the draft.'],
            ['Cutting a story', 'Select the × beside a story to leave it out of the email, the web page and new LinkedIn posts. It waits under the others in case you want to put it back. The subject line and opening may still mention it, so choose Rewrite the opening too.'],
            ['Pictures', 'Up to three in an issue, each inside its own story. Distill draws them in your colour, or you can upload your own: a photo, chart or screenshot that you have the right to use. A tall one is trimmed to a square. If you added a picture to one of your product pages, that shows in place of a drawing.'],
            ['Update the draft', 'Changes to the stories and their pictures only reach the draft when you update it. Updating, rewriting the opening or saving a take replaces edits made in Resend.'],
            ['Readers', 'Add people here or in Resend. It is the same list. Anyone who has unsubscribed is skipped.'],
            ['Send a test', 'Sends the waiting draft to up to five addresses, and to nobody else. Save your take first, so the test has it.'],
            ['When it goes', <><strong>Approve for Tuesday</strong> is the usual way. <strong>Another time</strong> lets you pick a day and hour, and <strong>Send now</strong> sends it straight away. After Tuesday’s send time, only the last two show until Monday’s new draft.</>],
            ['Stopping it', 'Once it is sent, you can’t undo it. Until then, you can stop an approved issue in Resend, which is the service that delivers your email.'],
            ['How it looks', <>Name, contents, colours and social links are in <To href="/dashboard/settings/email">Email settings</To>. You can send yourself a sample from there.</>],
          ]}
        />
      ),
    },
    admin && {
      id: 'web-page',
      title: 'Web page',
      body: (
        <>
          <p>A public page with the issues you have sent and a form to sign up. It is off until you choose <strong>Make it public</strong> on <To href="/dashboard/publish/web-page">Web page</To>. Check the preview first.</p>
          <Terms
            rows={[
              ['What it’s about', 'Your subject, in a few words. It also decides which stories come first.'],
              ['Correcting an issue', <>Choose <strong>Edit</strong> beside it. You can change the words and links, remove a story or picture, and add a note that tells readers what you put right. Its address stays the same. Emails already sent don’t change.</>],
              ['Past issues', 'The page lists the last six under the newest one. Once there are more, it also links to a page with every issue by month.'],
              ['Rebuild the page', 'When the page no longer matches your newsletter, a notice says so on Newsletter and Web page. Rebuild the page brings it up to date. It takes off any issue that was never your newsletter, and leaves an issue you corrected by hand as it is.'],
              ['Signing up', 'New readers confirm from an email before they are added, so nobody can sign up someone else.'],
              ['On your own website', <>Use <strong>Copy for my website</strong> to paste an issue into your blog. Or have your web developer show the page at your own address, then enter it under Address.</>],
            ]}
          />
        </>
      ),
    },
    {
      id: 'linkedin',
      title: 'LinkedIn',
      body: (
        <>
          <Steps
            steps={[
              <>Open <To href="/dashboard/publish/linkedin">{admin ? 'LinkedIn' : 'Publish'}</To> and pick a story. Distill suggests the strongest one.</>,
              admin ? <>Choose whether it is from you or from the company.</> : null,
              <>Change the post until it sounds like you. Add something you have seen yourself.</>,
              <>Download the image, or use a photo of your own.</>,
              <>Choose <strong>Copy and open LinkedIn</strong>, then paste the post and add the image.</>,
              <>Tag the people and publications under <strong>Who to tag</strong>. In LinkedIn, delete the name, type @ and the name again, then choose the match.</>,
            ]}
          />
          <p>Distill never posts for you, and what you write here is only visible to you.</p>
          <p>You do the tagging yourself because pasted text can’t carry a tag. Distill finds the names in the articles behind the post and never opens LinkedIn, so check that you have the right person.</p>
          <p>If your product answers the story, you get a <strong>suggested first comment</strong> with a link. Putting it in a comment keeps the post itself about the news.</p>
        </>
      ),
    },
    admin && {
      id: 'tone',
      title: 'Tone',
      body: (
        <>
          <p><To href="/dashboard/publish/tone">Tone</To> is where you say how your company talks and what it stands for. Rough notes are fine. <strong>Redraft</strong> turns them into a short guide, and nothing changes until you save it.</p>
          <p>Only the newsletter and LinkedIn posts follow it. The Distillation, radar and chat don’t, so what you read inside Distill stays neutral. For words and spelling that apply everywhere, use <To href="/dashboard/settings">General settings</To>.</p>
        </>
      ),
    },
    {
      id: 'questions',
      title: 'Common questions',
      body: (
        <Terms
          rows={[
            ['Can private details get out?', 'The writer is only given market news and public facts about your product. It never sees your calls, customers or signals. Anything you type yourself is up to you, so read it once more before you share it.'],
            ['Are photos public?', 'Yes. Headshots and pictures in the newsletter can be seen by anyone who has the link, because mail apps need to load them. Old ones stay up so that sent emails still show them.'],
            ['Is there always a story?', 'Almost. If a week has no market news worth sharing, Distill doesn’t write an issue.'],
            admin ? ['Why can’t I send?', 'Save your personal take first, and check that there is at least one reader. If the draft is set to a different list in Resend, choose the list again.'] : null,
            admin ? ['Resend isn’t connected', accountAdmin ? <>Add a Resend key with full access in <To href="/dashboard/integrations">Integrations</To>.</> : 'Ask an Account Admin to add a Resend key with full access.'] : null,
            !admin ? ['Can I post for the company?', 'No, only as yourself. An admin writes the company’s posts, the newsletter and the web page.'] : null,
          ]}
        />
      ),
    },
  ]
  return sections.filter((s) => s !== false)
}
