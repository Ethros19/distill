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
      title: 'From an article to your readers',
      body: (
        <>
          <Steps
            steps={[
              <>Open <To href="/dashboard/publish/web-page">Web page</To>. On the Monday of a newsletter, new articles from Distill may be waiting there. To write one at any other time, choose <strong>New article</strong> and pick a topic, the trend report, a file or a blank page.</>,
              <>Read it as one of your readers would, and check the facts it asks you to. Change any words or pictures.</>,
              <>Add a <strong>Personal take</strong>: what you make of the story, and something you have seen yourself. It is the part only you can write.</>,
              <>Choose <strong>Publish</strong>. The article is on your web page from that moment, and no email goes out.</>,
              <>When you want to send a newsletter, choose <strong>Use in a newsletter</strong>, or pick an article under <To href="/dashboard/publish/newsletter">Newsletter</To>. Distill makes a short email that leads to it. Your personal bit and the links at the end are in the email in full, and a second story with a picture shows that and its first words.</>,
              <>Choose <strong>Send a test</strong> to see it in your own inbox first. Then approve it for the usual time, {SEND_WHEN}, or send it at any other.</>,
              <>Open <To href="/dashboard/publish/linkedin">LinkedIn</To>, write a post for each day you post until the next issue. Ask your team to do the same in their own words.</>,
            ]}
          />
          <p>Nothing is published or sent without a person. An article you haven’t used stays until you delete it, and the one that leads the newsletter keeps its place until you send it or choose another.</p>
        </>
      ),
    },
    admin && {
      id: 'web-page',
      title: 'Web page',
      body: (
        <>
          <p>A public page with your articles and a form to sign up. <To href="/dashboard/publish/web-page">Web page</To> lists them all, drafts and published ones. This is where you write, change and publish them, with or without a newsletter. The page is off until you choose <strong>Make it public</strong> under <To href="/dashboard/publish/web-page/setup">Page setup</To>, where you also change how it looks and what it says.</p>
          <Terms
            rows={[
              ['What it’s about', 'Your subject, in a few words. It also decides which stories come first.'],
              ['Writing on the page', <>Open an article and you see it as it is on your web page. Click any words and type. The buttons above the page add headings, bold, links, lists and pictures to what you clicked, and the ones on the picture change that. They are grey in a headline, which is always plain. Switch to Phone to see it as most readers do. Parts you leave empty don’t show. Beside the page are the things that aren’t on it, such as the inbox preview and who the take is from. Choose <strong>Save</strong> under the page when you are done.</>],
              ['Publishing an article', <>Open it and choose <strong>Publish</strong>, on any day. A draft that leads a newsletter is also published by itself when that email goes out. <strong>Unpublish</strong> takes it off again, and links to it stop working, also those in its email.</>],
              ['Changing one that is published', <>Until its email goes out, you change it where you wrote it. The page keeps the older version until you choose <strong>Update the web page</strong>. After that, choose <strong>Edit</strong> to correct the words and links, remove a picture, or add a note that tells readers what you put right. Its address stays the same. Emails already sent don’t change.</>],
              ['Starting from a topic', 'Distill suggests a few from the articles it read lately, or type your own. Distill needs to have read an article about it in the last 45 days. You can add one yourself with Add Feedback on the front page, as a news article with its link. Without the link, readers couldn’t check it, so Distill leaves it out. With no topic in mind, let Distill pick one.'],
              ['From a signal', 'Under From a topic you can also pick a question that comes from one of your strongest recent signals. Signals can name customers and deals, so Distill words the question behind each for outside readers, and you can change it. A signal with no question for them, such as a fault in your own product, isn\'t listed. Only the question is used to find articles and write. Read it before you write, to be sure it gives nothing away.'],
              ['From the trend report', <>It starts from a report on the <To href="/dashboard/trends">Trends</To> page. The report decides which trends, and Distill writes about them from the published articles behind each, with links. None of the report&apos;s own words are used, because it is partly based on your customers&apos; calls.</>],
              ['From a file', <>For an article that was written somewhere else. <strong>Save as file</strong>, at the top of any article that can still change, makes such a file with its words, pictures and take.</>],
              ['New ones from Distill', <>Distill can write two or three whole articles on the Monday of a newsletter, each on its own theme and from a different series if you have those. Choose how many in <To href="/dashboard/settings/publish">Publish settings</To>. The first one leads the newsletter unless another is waiting to, and you can choose a different one. Every round brings as many new ones, whatever is left.</>],
              ['What it writes', 'The opening, the story, a second story closer to your readers’ work when there is one, and a few links. It uses only published articles, reads each in full where the site allows it, and links to them. Figures and quotes it can’t find in those articles are listed for you to check. That is a help, not a guarantee, so read the main article before you publish. Your take, one human moment and the sign-off are left for you.'],
              ['One theme in points', <>In <To href="/dashboard/settings/publish">Publish settings</To>, an article can be one real story, or one theme that makes a point for each day you post on LinkedIn. With three days a week and a newsletter every 2 weeks, that is six points and six posts. To aim for another number, choose 1 to 10 under <strong>Points in each article</strong>: the article gets that many points, and that many LinkedIn posts. Each heading in the story is a point, so when you change, move or add a heading, the posts you write from then on follow.</>],
              ['Series', <>Kinds of article that take turns, such as Finance and Technology. Set up to four in <To href="/dashboard/settings/publish">Publish settings</To>, each with a name, an icon and a colour. The icon and name show above the headline on your web page, in the email and at the top of LinkedIn pictures, so readers learn which ones they like. Distill suggests ideas for each, starting with the one whose turn it is. You can move an article to another series until its email goes out.</>],
              ['Personal take', 'Choose who it is from. Their name and photo show beside it. You can add links, pictures, quotes, lists, code, horizontal lines and other formatting, and readers see it the same way on the web page and in the email. Select a picture to describe it or remove it. First name puts in each reader’s own first name, or “there” when there isn’t one and on the web page.'],
              ['Last edited', 'Under the title of each article. It names the person, or Distill when it wrote the words. Readers never see it, and changes made in Resend aren’t counted.'],
              ['Deleting an article', 'Press Delete at its top, or beside it in the list. Its words and your take go for good. Unpublish one that is on the page first. One that was emailed can’t be deleted, only taken off the page.'],
              ['Older articles', 'The page leads with the newest one, then the form to sign up and the last six. Once there are more, it also links to a page with every one by month.'],
              ['Signing up', 'New readers confirm from an email before they are added, so nobody can sign up someone else. They can give a first name there, for emails that greet people by name.'],
              ['On your own website', <>Use <strong>Copy article</strong> to paste one into your blog. Or have your web developer show the page at your own address, then enter it under Address in Page setup.</>],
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
            ['What it leads with', <>Any article, published or still a draft. Choose it at <To href="/dashboard/publish/newsletter">Newsletter</To>, as often as you like until the email goes out. One that was emailed can’t lead another. To change its words, open it under Web page: the email follows when you save.</>],
            ['A survey of the news', <>Instead of one article, a newsletter can tell several stories in short. Choose <strong>Send a survey of the news instead</strong>. <To href="/dashboard/settings/publish">Publish settings</To> says what each newsletter starts as.</>],
            ['How often', <>Every week or every 2 weeks, as set in <To href="/dashboard/settings/publish">Publish settings</To>. That decides when Distill writes new articles and the usual time to send. You can send one on any other day too, and Distill warns you when two would go out less than a day apart.</>],
            ['The article and the email', <>The email opens the article, lists its points and leads to it on your web page. If it isn’t published yet, it is at the moment the email goes out. The preview shows the article first, with the email beside it. Read both before you approve. To put the whole article in the email instead, change <strong>The email has</strong> in <To href="/dashboard/settings/publish">Publish settings</To>. Send from here and not from Resend, so the article is there before the first reader follows a link.</>],
            ['A title of its own', 'For a special one, such as on the quarter, fill in Title of this email. Readers see it in place of the newsletter’s name, at the top and in the subject line.'],
            ['Its number', 'Every newsletter has its issue number under the name. It counts the newsletters that went out from Distill, so drafts and tests use none up. When another one goes out first, the draft that waits asks to be updated, and gets the next number.'],
            ['What you have sent', <>Every newsletter that went out is under <To href="/dashboard/publish/sent">Sent</To>, newest first and with its number. Open one to read the email as it was sent. A scheduled one moves there when it goes out.</>],
            ['How we help', <>When a story is about a problem you solve, a line says how. It only uses features marked ✓ in <To href="/dashboard/product-context">Product Context</To>, so it never promises something you don’t have yet.</>],
            ['Order of the stories', 'In a survey, drag a story by its handle, or select the handle and press the up or down arrow key. The subject line and opening stay as they were written. When another story leads, choose Rewrite the opening to match them to it. That also updates the draft.'],
            ['Cutting a story', 'In a survey, select the × beside a story to leave it out of the email, the web page and new LinkedIn posts. It waits under the others in case you want to put it back. The subject line and opening may still mention it, so choose Rewrite the opening too.'],
            ['Pictures', 'Up to three in a survey, each inside its own story. An article has one under the opening, and you can add more in the text. Distill draws them in your colour, or you can upload your own: a photo, chart or screenshot that you have the right to use. A tall one is trimmed to a square. A GIF keeps moving, in the email and on the web page, and keeps its colours in a newsletter that looks like a newspaper. Use one under 4 MB, and start it with a frame that makes sense by itself: some versions of Outlook show only the first. If you added a picture to one of your product pages, that shows in place of a drawing.'],
            ['Update the draft', 'In a survey, changes to the stories and their pictures only reach the draft when you update it. Updating, and saving any change to an article, replaces edits made in Resend.'],
            ['Readers', 'Add people here or in Resend. It is the same list. Anyone who has unsubscribed is skipped.'],
            ['Send a test', 'Sends the waiting draft to up to five addresses, and to nobody else. Save your take first, so the test has it.'],
            ['When it goes', <><strong>Approve for</strong> the next usual Tuesday is the quickest way. <strong>Another time</strong> lets you pick a day and hour, and <strong>Send now</strong> sends it straight away.</>],
            ['Stopping it', 'Once it is sent, you can’t undo it. Until then, you can stop an approved issue in Resend, which is the service that delivers your email.'],
            ['How it looks', <>Name, contents, colours, fonts and social links are in <To href="/dashboard/settings/publish">Publish settings</To>. Headlines are in a serif font and the text in a plain one, unless you choose others. Under “Layout” the newsletter can also look like a newspaper, in the style of the Daily paper: black on the background you choose, with your colour only where your company comes up. Its pictures are in black and white or in colour, as you choose there. You can send yourself a sample from there. Previews open as on a phone, where most people read, and from a tablet up you can switch to a computer.</>],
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
              <>Open <To href="/dashboard/publish/linkedin">{admin ? 'LinkedIn' : 'Publish'}</To> and choose a day. {admin ? <>There is one post for each day you post until the next newsletter, or as many as the points you chose for each article, as set in <To href="/dashboard/settings/publish">Publish settings</To>.</> : 'There is one post for each posting day until the next newsletter.'}</>,
              <>When the newsletter leads with an article, each day takes one of its points, in order. You can pick another, or move a post to another day: drag it, or choose Earlier or Later. When an article has fewer sections than there are posts, some are about the same thing, so add headings to it. In a survey, pick a story, or let Distill suggest the strongest one that has no post yet.</>,
              admin ? <>Choose whether it is from you or from the company.</> : null,
              <>Change the post until it sounds like you. Add something you have seen yourself.</>,
              <>Download the image, or use a photo of your own.</>,
              <>Choose <strong>Copy and open LinkedIn</strong>, then paste the post and add the image.</>,
              <>Tag the people and publications under <strong>Who to tag</strong>. In LinkedIn, delete the name, type @ and the name again, then choose the match.</>,
            ]}
          />
          <p>Distill never posts for you, and what you write here is only visible to you.</p>
          <p>You do the tagging yourself because pasted text can’t carry a tag. Distill finds the names in the articles behind the post and never opens LinkedIn, so check that you have the right person.</p>
          <p>When your <strong>web page</strong> is on, each post tells readers that the whole article is linked in the first comment, and you get that <strong>first comment</strong> to copy. The link shows once the article is published. If your product answers the story, the comment has a link to it too.</p>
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
              ['Changing it', 'Click any article in the paper and type: you change it where it is printed, and it looks the way it will arrive. Click in the story and the buttons above the page make headings, lists, links and bold words. The paper fills the window while you do, and the panel beside it saves the article, moves it or leaves it out. The buttons on its picture change that. Press Close or Escape to go back; what you typed is kept. Drag the stories under “Running order” to move them, also into another section. The page lays itself out again each time. Anything left out is listed beside the paper, where you can put it back.'],
              ['Adding your own', 'Choose “Add an article” and type it in the page, with a picture if you like. Or give a headline, the line under it and some notes, and press “Write article”: AI writes it from those, with a list for things to do and a link to any address you gave, and points out any figure or quote that your notes don’t have. Nothing is in the paper until you add it. It leads the front page unless you choose another place. It belongs to that one paper: making a new one starts without it, so add it once the day’s paper is made.'],
              ['Project dates', 'The projects that are in progress in Linear, also those without a date. Planned and paused ones stay out. Until the paper is sent, this page looks for changes in Linear when you open it or come back to it, and updates the paper by itself. “Update the project dates from Linear” does it at once. Your own changes stay.'],
              ['Its number', 'Each paper has its issue number next to the date. It goes up when a paper is sent, so making one again or testing it uses none up. The newsletter has a count of its own.'],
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
            ['Is there always a story?', 'Almost. If there is no market news worth sharing, Distill doesn’t write anything.'],
            admin ? ['Why can’t I send?', 'Save your changes first, and check that there is at least one reader. If the draft is set to a different list in Resend, choose the list again.'] : null,
            admin ? ['Resend isn’t connected', accountAdmin ? <>Add a Resend key with full access in <To href="/dashboard/integrations">Integrations</To>.</> : 'Ask an Account Admin to add a Resend key with full access.'] : null,
            !admin ? ['Can I post for the company?', 'No, only as yourself. An admin writes the company’s posts, the newsletter and the web page.'] : null,
          ]}
        />
      ),
    },
  ]
  return sections.filter((s) => s !== false)
}
