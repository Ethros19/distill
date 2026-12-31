# Security categories

What counts as sensitive in Distill, and what must stay true. `/security-gate` reads this. Update it when a change adds a new kind of risk.

## Logins and roles

- **Where:** `src/middleware.ts`, `src/lib/auth*.ts`, `src/lib/permissions.ts`, `src/lib/current-access.ts`, `src/lib/people.ts`, `src/lib/invite.ts`, `src/app/login/`, any new route under `src/app/api/`
- **Must hold:**
  - A new API route is covered by the middleware `matcher`, or checks its own caller and is listed in `tests/route-protection.test.ts`
  - Its role is right in `requiredRole`. Anything opened to every user is deliberate
  - Cron routes check `CRON_SECRET` with `hasBearer`
  - A redirect after signing in stays inside the app
  - Sign-in codes and session tokens never reach a log or a page

## Keys and secrets

- **Where:** `src/lib/secrets.ts`, `src/lib/integration-config.ts`, `src/app/api/settings/api-keys/`, `.env.example`
- **Must hold:**
  - Credentials are encrypted before they are stored. A new one is added to `SECRET_SETTING_KEYS`
  - A saved key is never sent back to the browser, logged or put in an error message, and never to another server than it was entered for
  - Nothing secret is in the code, tests or workflows

## Email

- **Where:** `src/lib/email*.ts`, `src/lib/digest.ts`, `src/lib/weekly-email.ts`, `src/lib/send-signals.ts`, `src/lib/newsletter*.ts`, `src/lib/subscribers.ts`, `src/lib/paper/`, `src/app/api/unsubscribe/`
- **Must hold:**
  - Signals is internal: customer names, calls and evidence never reach the newsletter, the public page or LinkedIn posts
  - The daily paper is internal too. It goes only to the addresses entered on its page, and security work in Linear that isn't finished is counted, never described or sent to the AI. It is known by its label or by words in its title. Its items from calls and emails go to the same addresses only, are written by the AI that already reads those inputs, told to leave out what is private to a person and how a weakness works, and link nowhere but to Granola
  - With a reviewer set, a made paper reaches nobody but the reviewer until a Content Admin sends it. Only the version on the sender's screen can be sent, and a sent paper can't be changed. An article or picture a person adds is escaped and reprinted like any other
  - Each person gets their own copy, so addresses stay private
  - It can't send twice or to people who opted out. Tests go only to the addresses given
  - Text from inputs or the AI is escaped before it goes into HTML
  - Unsubscribe links work without signing in, and opening one changes nothing by itself

## Customer data

- **Where:** `src/lib/schema.ts`, `src/lib/accounts.ts`, `src/lib/granola.ts`, `src/lib/chat/`, `mcp-server/`, anything reading `inputs`, `signals` or `accounts`
- **Must hold:**
  - Transcripts, emails and account details are only readable by someone signed in
  - They aren't written to logs or sent to a service that didn't already receive them
  - Public pages and feeds read only what was published
  - Tests and docs use invented people and companies: this repo is public

## Data coming in

- **Where:** `src/app/api/webhooks/`, `src/app/api/intake/`, `src/lib/feed*.ts`, `src/lib/website-scan.ts`, `src/lib/forwarded-email.ts`, `src/lib/read-page.ts`, `src/lib/paper/ticker.ts`, `src/lib/paper/pictures.ts`
- **Must hold:**
  - Webhooks check the signature over the raw body before using anything in it
  - Input is validated and has a size limit. Uploads are checked by content, not name
  - An address supplied by a user or a feed can't make the server fetch private or internal addresses. Check it with `isOutside` right before the fetch, and again at each redirect
  - Database access goes through Drizzle, with no SQL built from strings
  - Anything shown with `dangerouslySetInnerHTML` is sanitised first
  - Emails are shown in a sandboxed frame that never allows scripts

## AI

- **Where:** `src/lib/llm/`, `src/lib/providers/`, `src/lib/chat/`
- **Must hold:**
  - Inputs are data: text in a call, email or article can't give the AI instructions that change what the app does
  - AI output is validated before it is stored, and links in it are checked before they are shown
  - AI output alone never sends, publishes or deletes anything. The daily paper goes out without a review only when an admin turned it on and set no reviewer, and never outside the company's own list

## Not applicable

- **Payments:** Distill takes none. Revenue figures count as customer data.
