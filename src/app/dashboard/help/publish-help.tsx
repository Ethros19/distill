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
      title: 'What to do for each issue',
      body: (
        <>
          <Steps
            steps={[
              <>Open <To href="/dashboard/publish">Newsletter</To> on the Monday of an issue and choose a format. <strong>Single topic</strong> takes one theme or story in depth. <strong>Survey of the news</strong> tells several in short.</>,
              <>For a single topic, pick one that Distill suggests or type your own, then choose <strong>Write this issue</strong>. It takes a few minutes. Read it as one of your readers would, and check the facts it asks you to.</>,
              <>Add a <strong>Personal take</strong>: what you make of the story, or of the news, and something you have seen yourself. It is the part only you can write.</>,
              <>In a survey, put the strongest story first. In either format, check the pictures. Draw another, upload your own, or remove one that doesn’t help.</>,
              <>Choose <strong>Send a test</strong> to see it in your own inbox first.</>,
              <>Choose <strong>Approve for Tuesday</strong>. The blog post goes up on {SEND_WHEN}, and the email that leads to it goes to your readers at the same moment. While your web page is off, only the email goes, with the whole issue in it.</>,
              <>Open <To href="/dashboard/publish/linkedin">LinkedIn</To>, write a post for each day you post until the next issue. Ask your team to do the same in their own words.</>,
            ]}
          />
          <p>The newsletter never goes out without approval. If nobody approves the draft, nobody gets it. The next issue brings a new survey, while a single-topic one you haven’t sent stays on.</p>
        </>
      ),
    },
    admin && {
      id: 'web-page',
      title: 'Web page',
      body: (
        <>
          <p>A public page with the issues you have sent and a form to sign up. <To href="/dashboard/publish/web-page">Web page</To> opens on your newest issue as it looks there, and you can choose another at the top. The page is off until you choose <strong>Make it public</strong> under <To href="/dashboard/publish/web-page/setup">Page setup</To>, where you also change how it looks and what it says.</p>
          <Terms
            rows={[
              ['What it’s about', 'Your subject, in a few words. It also decides which stories come first.'],
              ['Publishing an issue', <>An issue publishes by itself at the moment its email goes out, and the email leads to it. To do it sooner, choose it under Web page, then <strong>Publish</strong>. <strong>Unpublish</strong> takes it off again, and links to it stop working, also those in its email. An unpublished one can then be deleted for good, once its email has gone out. The email stays under Sent.</>],
              ['Correcting an issue', <>Choose it under Web page, then <strong>Edit</strong>. You can change the words and links, remove a story or picture, and add a note that tells readers what you put right. Its address stays the same. Emails already sent don’t change.</>],
              ['Past issues', 'The page leads with the newest one, then the form to sign up and the last six. Once there are more, it also links to a page with every issue by month.'],
              ['Rebuild the page', 'When the page no longer matches your newsletter or a special issue, a notice says so there and on Web page. Rebuild the page brings it up to date. It takes off any issue that was never your newsletter, and leaves an issue you corrected by hand as it is.'],
              ['Signing up', 'New readers confirm from an email before they are added, so nobody can sign up someone else. They can give a first name there, for emails that greet people by name.'],
              ['On your own website', <>Use <strong>Copy article</strong> to paste an issue into your blog. Or have your web developer show the page at your own address, then enter it under Address in Page setup.</>],
            ]}
          />
        </>
      ),
    },
    admin && {
      id: 'newsletter',
      title: 'Newsletter',
      body: (
        <Terms
          rows={[
            ['How often', <>Every week or every 2 weeks, as set in <To href="/dashboard/settings/email">Email settings</To>. An issue covers the news since the one before. In a week without one, the synthesis and Signals carry on as usual, and the last issue stays here.</>],
            ['The blog post and the email', <>Each issue is a post on your web page. The email opens it, lists its points and leads there, and so do your LinkedIn posts. The preview shows the blog post first, with the email beside it. Read both before you approve. To put the whole issue in the email instead, change <strong>The email has</strong> in <To href="/dashboard/settings/email">Email settings</To>. Send from here and not from Resend, so the post is there before the first reader follows a link.</>],
            ['Format', <>Change it for any issue, back and forth. Both are kept, so nothing is lost. <To href="/dashboard/settings/email">Email settings</To> says what each issue starts as.</>],
            ['One theme in points', <>In <To href="/dashboard/settings/email">Email settings</To>, a single topic can be one real story, or one theme that makes a point for each day you post on LinkedIn. With three days a week and an issue every 2 weeks, that is six points and six posts. Each heading in the story is a point, so when you change, move or add a heading, the posts you write from then on follow.</>],
            ['Series', <>Kinds of issue that take turns, such as Finance and Technology. Set up to four in <To href="/dashboard/settings/email">Email settings</To>, each with a name, an icon and a colour. The icon and name show above the headline in the email, on your web page and at the top of LinkedIn pictures, so readers learn which ones they like. Distill suggests ideas for each, starting with the one whose turn it is. You can move an issue to another series at any time before it goes out.</>],
            ['Issues to choose from', <>Distill can write two or three whole issues, each on its own theme and from a different series if you have those, on the Monday of an issue. Choose how many in <To href="/dashboard/settings/email">Email settings</To>. One goes in the draft. Choose <strong>Use this one</strong> beside another to swap them, as often as you like. Each keeps its own words, pictures and take, and those you don&apos;t send stay under <strong>From earlier rounds</strong> until you use or delete them. Every round brings as many new ones, whatever is left. <strong>Write another</strong> adds one at any time, up to ten in a round.</>],
            ['Choosing a topic', 'Distill suggests a few from the articles it read lately. Suggest others brings different ones. If you type your own, Distill needs to have read an article about it in the last 45 days. You can add one yourself with Add Feedback on the front page, as a news article with its link. Without the link, readers couldn’t check it, so Distill leaves it out.'],
            ['What it writes', 'The opening, the story, a second story closer to your readers’ work when there is one, and a few links. It uses only published articles, reads each in full where the site allows it, and links to them. Figures and quotes it can’t find in those articles are listed for you to check. That is a help, not a guarantee, so read the main article before you send. Your take, one human moment and the sign-off are left for you.'],
            ['An issue from a file', <>If you have an issue that was written somewhere else, choose <strong>Load it from a file</strong>. It becomes the current draft, or waits for the next issue when that has gone out. While it waits, choose <strong>Read and edit</strong> to see it as a blog post and an email and change its words, picture and take.</>],
            ['Last edited', 'Under the title of each issue, and beside its status under Web page. It names the person, or Distill when it wrote the words. Readers never see it, and changes made in Resend aren’t counted.'],
            ['Special issues', <>Open <strong>Special issues</strong> to send something beside the regular one on any day, such as a special on the quarter. Start from a topic, the quarter&apos;s Macro Trend Report, a file or a blank page, and give it a title of its own, which readers see in place of the newsletter&apos;s name, in the subject line and at the top of the email. It goes to the same readers with the same steps, and waits until you send it. The regular issue carries on as usual. Distill warns you when two would go out less than a day apart.</>],
            ['Using an issue another time', <>Choose <strong>Save as file</strong> at the top of a single-topic issue. The file holds its words, pictures and take. Load it into any issue, or start a special issue from it.</>],
            ['Deleting a special issue', <>Press Delete at the top of the draft, or beside it under <To href="/dashboard/publish/extra">Special issues</To>, where Delete all removes every draft. Its words, your take and its draft in Resend go for good. One that is scheduled has to be stopped in Resend first, and one that was sent stays under Sent.</>],
            ['Issues you have sent', <>Every newsletter that went out, regular or special, is under <To href="/dashboard/publish/sent">Sent</To>, newest first. Open one to read the email as it was sent. A scheduled one moves there when it goes out.</>],
            ['A special issue from a signal', 'Under From a topic, type your own or pick a question that comes from one of your strongest recent signals. Signals can name customers and deals, so Distill words the question behind each for outside readers, and you can change it. A signal with no question for them, such as a fault in your own product, isn\'t listed. Only the question is used to find articles and write the issue. Read it before you write, to be sure it gives nothing away.'],
            ['A special issue on trends', <>It starts from a report on the <To href="/dashboard/trends">Trends</To> page. The report decides which trends, and Distill writes about them from the published articles behind each, with links. None of the report&apos;s own words are used, because it is partly based on your customers&apos; calls.</>],
            ['Personal take', 'Choose who it is from. Their name and photo show beside it. You can add links, pictures, quotes, lists, code, horizontal lines and other formatting, and readers see it the same way in the email and on the web page. Select a picture to describe it or remove it. First name puts in each reader’s own first name, or “there” when there isn’t one and on the web page. Save it to the draft before you send.'],
            ['How we help', <>When a story is about a problem you solve, a line says how. It only uses features marked ✓ in <To href="/dashboard/product-context">Product Context</To>, so it never promises something you don’t have yet.</>],
            ['Order of the stories', 'In a survey, drag a story by its handle, or select the handle and press the up or down arrow key. The subject line and opening stay as they were written. When another story leads, choose Rewrite the opening to match them to it. That also updates the draft.'],
            ['Cutting a story', 'In a survey, select the × beside a story to leave it out of the email, the web page and new LinkedIn posts. It waits under the others in case you want to put it back. The subject line and opening may still mention it, so choose Rewrite the opening too.'],
            ['Pictures', 'Up to three in a survey, each inside its own story. A single topic has one under the opening, and you can add more in the text. Distill draws them in your colour, or you can upload your own: a photo, chart or screenshot that you have the right to use. A tall one is trimmed to a square. If you added a picture to one of your product pages, that shows in place of a drawing.'],
            ['Update the draft', 'Changes to the stories and their pictures only reach the draft when you update it. Updating, rewriting the opening or saving a take replaces edits made in Resend.'],
            ['Readers', 'Add people here or in Resend. It is the same list. Anyone who has unsubscribed is skipped.'],
            ['Send a test', 'Sends the waiting draft to up to five addresses, and to nobody else. Save your take first, so the test has it.'],
            ['When it goes', <><strong>Approve for Tuesday</strong> is the usual way. <strong>Another time</strong> lets you pick a day and hour, and <strong>Send now</strong> sends it straight away. After Tuesday’s send time it means the Tuesday after, unless a newer draft is written first. Then only the last two show.</>],
            ['Stopping it', 'Once it is sent, you can’t undo it. Until then, you can stop an approved issue in Resend, which is the service that delivers your email.'],
            ['How it looks', <>Name, contents, colours, fonts and social links are in <To href="/dashboard/settings/email">Email settings</To>. Headlines are in a serif font and the text in a plain one, unless you choose others. Under “Layout” the newsletter can also look like a newspaper, in the style of the Daily paper: black on cream, with pictures printed in dots and your colour only where your company comes up. Very small words in a picture can get lost in the dots, so look at the preview first. You can send yourself a sample from there. Previews open as on a phone, where most people read, and from a tablet up you can switch to a computer.</>],
          ]}
        />
      ),
    },
    {
      id: 'linkedin',
      title: 'LinkedIn',
      body: (
        <>
          <Steps
            steps={[
              <>Open <To href="/dashboard/publish/linkedin">{admin ? 'LinkedIn' : 'Publish'}</To> and choose a day. {admin ? <>There is one post for each day you post until the next issue, as set in <To href="/dashboard/settings/email">Email settings</To>.</> : 'There is one post for each posting day until the next issue.'}</>,
              <>When the newsletter is about a single topic, each day takes one of its points, in order. You can pick another. In a survey, pick a story, or let Distill suggest the strongest one that has no post yet.</>,
              admin ? <>Choose whether it is from you or from the company.</> : null,
              <>Change the post until it sounds like you. Add something you have seen yourself.</>,
              <>Download the image, or use a photo of your own.</>,
              <>Choose <strong>Copy and open LinkedIn</strong>, then paste the post and add the image.</>,
              <>Tag the people and publications under <strong>Who to tag</strong>. In LinkedIn, delete the name, type @ and the name again, then choose the match.</>,
            ]}
          />
          <p>Distill never posts for you, and what you write here is only visible to you.</p>
          <p>You do the tagging yourself because pasted text can’t carry a tag. Distill finds the names in the articles behind the post and never opens LinkedIn, so check that you have the right person.</p>
          <p>When your <strong>web page</strong> is on, each post tells readers that the whole article is linked in the first comment, and you get that <strong>first comment</strong> to copy. The link shows once the issue has been sent or is on your page. If your product answers the story, the comment has a link to it too.</p>
        </>
      ),
    },
    admin && {
      id: 'paper',
      title: 'Daily paper',
      body: (
        <>
          <p>A morning email for your own team, laid out like a newspaper. Open <To href="/dashboard/publish/paper">Daily paper</To>, choose <strong>Make one now</strong> to see it and <strong>Send test</strong> to get it in your inbox. When you like it, add the readers, turn on <strong>Send it every paper day</strong> and save.</p>
          <Terms
            rows={[
              ['What is in it', 'The news from your feeds, what came up in your calls and emails, what your team moved forward in Linear, what waits for you, and your project dates. A paper covers everything since the one before, so Monday’s has the weekend in it when you leave Saturday and Sunday out.'],
              ['Who can read it', 'Only the addresses you enter. It names your team’s own work and what customers told you, so keep it to people inside your company. Security work in Linear that isn’t finished is counted, never described. Distill knows it by a label such as Security, or by words in the title, so label anything sensitive.'],
              ['Your calls and emails', 'Up to six short items from your calls, from emails people wrote to you, and from notes you pasted in. Newsletters, pitches and automatic emails are left out. A call links to its notes in Granola. If one can’t be summed up reliably, the paper says so and points to it. On a day when nobody wrote or called, the section isn’t there. A call or email about a security problem can appear, without how the problem works, so use a review if you have those.'],
              ['Changing it', 'Click any article in the paper and type: you change it where it is printed, and it looks the way it will arrive. The buttons above the paper save it, move it or leave it out, and the ones on its picture change that. Drag the stories under “Running order” to move them, also into another section. The page lays itself out again each time. Anything left out is listed above the paper, where you can put it back.'],
              ['Adding your own', 'Choose “Add an article” and write it at the top of the page, with a picture if you like. It leads the front page unless you choose another place. It belongs to that one paper: making a new one starts without it, so add it once the day’s paper is made.'],
              ['Reviewing first', 'Turn on “Review it before it goes out” and choose a reviewer. They get an email when the paper is made, about two hours before it is due in London, and nobody else gets it until a Content Admin sends it. A paper nobody sends is not lost: the next one covers its day too.'],
              ['Without a review', 'It goes out by itself. Distill compares the figures and quotes in each story with its article, but that is a help, not a guarantee. Every story links to its source.'],
              ['Pictures', 'The picture that came with the article, printed in black dots, or a drawing when there is none.'],
              ['Waiting for you', 'Choose which states in Linear mean that something waits for a person, such as a review.'],
              ['Figures from your product', <>The black strip at the top, with totals such as sign-ups or what your AI costs. It needs an address in your own product that your developer adds. Until it is connected, the paper comes without the strip. {accountAdmin ? 'The README says what it should answer.' : 'An Account Admin connects it.'}</>],
              ['If something is missing', 'The rest is still sent, and the last line says what is missing. If no paper could be made after two tries, its readers get a short note instead, and the next paper covers that day too.'],
            ]}
          />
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
            admin ? ['Does the daily paper go to my newsletter’s readers?', 'No. It is for your team only, and is never on your web page.'] : null,
            ['Are photos public?', 'Yes. Headshots and pictures in the newsletter can be seen by anyone who has the link, because mail apps need to load them. Old ones stay up so that sent emails still show them.'],
            ['Is there always a story?', 'Almost. If there is no market news worth sharing, Distill doesn’t write an issue.'],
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
