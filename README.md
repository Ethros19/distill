# Distill

Open-source signal intelligence for product teams. Collects feedback from email, paste, URLs, RSS feeds, LinkedIn posts, and Linear, structures it with AI, and synthesizes recurring patterns into actionable signals. Inspired by [WorldMonitor](https://www.worldmonitor.app/).

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FEthros19%2Fdistill&env=DATABASE_URL,BETTER_AUTH_SECRET,ADMIN_EMAIL,ANTHROPIC_API_KEY&envDescription=Required%20environment%20variables&envLink=https%3A%2F%2Fgithub.com%2FEthros19%2Fdistill%23quick-start&project-name=distill&repository-name=distill)

## What It Does

1. **Collect** -- feedback arrives via email webhook, paste, article URLs, RSS feeds, LinkedIn posts, or Linear events
2. **Structure** -- AI extracts summary, type, themes, urgency, and domain stream from each input
3. **Synthesize** -- a weekly cron, or Run synthesis now in the settings menu, clusters recent inputs into signals (recurring patterns backed by evidence)
4. **Deliver** -- digest email goes out, dashboard shows everything, Linear issues get created, MCP server lets you chat with your data

Your data stays on your infrastructure. There is no hosted service.

## Architecture

```
                         ┌─────────────────────────────────────────────┐
                         │              Neon Postgres                  │
                         │  inputs · signals · syntheses · feeds      │
                         └────────▲──────────────┬────────────────────┘
                                  │              │
  Email ──→ Resend Webhook ──┐    │              │
                             ├──→ Intake API ────┘
  Paste ──→ Paste API ───────┤         │
  URLs  ──→ URL Fetcher ─────┤         │
  Linear ──→ Linear Webhook ─┘         ▼
                                 LLM Structuring
  RSS Feeds ──→ Feed Poller ──→  (summary, themes,
                                  urgency, stream)
                                       │
                              ┌────────┴────────┐
                              ▼                  ▼
                     Weekly Synthesis     Manual Trigger
                     (6:30am + 7am UTC)   (POST /api/synthesis)
                              │
                    ┌─────────┼─────────┐
                    ▼         ▼         ▼
              LLM Signal   Narrative  Digest
              Clustering   Generation Email
                    │         │         │
                    ▼         ▼         ▼
              Dashboard    Streams   Resend
              + Radar      Page      → Recipients
                    │
                    ▼
              MCP Server ──→ Claude Desktop
              Linear     ←─→ Issue Tracker
```

## Quick Start

You need two things to run Distill: a Postgres database and an LLM API key.

### 1. Clone and install

```bash
git clone https://github.com/Ethros19/distill.git
cd distill
npm install
```

### 2. Set up environment

```bash
cp .env.example .env.local
```

Set these required variables:

| Variable | How to get it |
|----------|---------------|
| `DATABASE_URL` | [neon.tech](https://neon.tech) > your project > Connection Details |
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) |
| `BETTER_AUTH_SECRET` | Run `openssl rand -base64 32` |
| `ADMIN_EMAIL` | Your email address. It becomes the first Account Admin |

Everything else is optional.

### 3. Push database schema and run

```bash
npx drizzle-kit push
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and enter your email. Without email set up, the 6-digit code is printed in the terminal.

### 4. Follow the setup checklist

The dashboard shows a guided checklist on first login:

1. **Set up your streams** -- describe your company and Distill suggests what to watch, in any industry
2. **Describe your product** -- give the AI context about what you've already built
3. **Add your first input** -- paste a customer quote, support ticket, or observation
4. **Set up RSS feeds** -- Distill finds publications that fit your streams and checks each one works
5. **Run your first synthesis** -- let Distill analyze your inputs and surface signals

There's also an optional step, **Forward LinkedIn posts**, which links to the forwarding steps on the Integrations page (see [LinkedIn posts](#linkedin-posts)).

Each step links to the relevant page. The checklist disappears once the five numbered steps are done.

Help for everyone who uses Distill is in the app: the **?** at the top opens it, with one page for Distill and one for Publish. Each person sees the parts their role can use.

## Deploy to Vercel

```bash
npx vercel deploy --prod
```

Add env vars in the Vercel dashboard (Settings > Environment Variables) or via CLI:

```bash
npx vercel env add DATABASE_URL
npx vercel env add BETTER_AUTH_SECRET
npx vercel env add ADMIN_EMAIL
npx vercel env add ANTHROPIC_API_KEY
```

Vercel auto-detects Next.js and reads `vercel.json` for cron schedules. For cron jobs to work, also add `CRON_SECRET` (run `openssl rand -hex 32` to generate one).

## Users and roles

Users sign in with a one-time code sent to their email. There are no passwords. Sign-in runs on [Better Auth](https://better-auth.com), inside your own database.

| Role | Can do |
|------|--------|
| Account Admin | Everything, including users, integrations and keys |
| Content Admin | Manage signals, sources, streams, accounts and settings, and run synthesis |
| User | Read the dashboard, chat, add feedback, and write their own LinkedIn posts |
| Email only | Nothing in the app. They just get the weekly Signals email |

An Account Admin adds people under Settings menu > Users. Each person gets an invite email in your colours, with a link to sign in and what their role can do. A reply to it goes to whoever added them. The Account Admin also chooses who gets the weekly **Signals** email, which is internal and includes calls, customer names and revenue. Anyone who signs in can switch their own on or off from their account menu. The weekly **Newsletter** is market news written for outside readers. Its readers are a list (segment) in Resend, managed there or under **Publish > Newsletter** in the top menu, and are not Distill users. Content Admins set the look, contents and social links under Settings menu > Publish settings, and can send test copies there. Signals goes out by itself on Monday, right after the weekly synthesis. **Articles** come first: under **Publish > Web page**, start one on any day from a topic, one of your strongest signals, the quarter's Macro Trend Report, a file or a blank page. You change it on the page itself: click any words and type. Distill suggests what it could be about and writes it from the full articles, with your own take after the story. **Publish** puts it on your web page, without an email. A newsletter then leads with any article you choose under **Publish > Newsletter**, or is a **survey of the news**, several stories in short. Publish settings says which one each newsletter starts as. A company can have up to four **series** of articles that take turns, each with an icon, a name and a colour that show in the email, on the web page and on LinkedIn pictures. **Sent** there lists every newsletter that went out, by the issue number in its masthead. See [docs/newsletter-formats.md](docs/newsletter-formats.md). The newsletter becomes a draft [Resend broadcast](https://resend.com/docs/dashboard/broadcasts/introduction), and nobody gets it until a Content Admin reviews and sends it under **Publish > Newsletter** in the top menu. Send it there rather than in Resend, so that the post it leads to is up in time. **Send a test** there sends that same draft to the addresses you enter. This needs a Resend API key with **Full access**. Where a story is about a problem your product solves, a **How we help** line says so. It draws only on features marked ✓ in Product Context (Settings menu > Product Context), so plans marked ✗ never reach it, and you can switch it off in Publish settings. Also in Product Context, list the **Documents you already have**: when a signal's next step asks for one, Distill links to it instead of asking you to write it again. It ends with a link to the page that shows the feature, from the **Product pages** you approve in Product Context. **Update from website** suggests them, and pages that no longer open are left out. For a LinkedIn post about the same story, that link is offered as a first comment, not put in the post. When the web page is on, the first comment also links to the whole article, and the post says so. **Pictures** go inside the story they belong to, three in an issue at most. Your AI picks the one or two stories a drawing makes clearer and chooses its words and icons, and Distill draws it in your colour. A drawing with a number that isn't in its story is thrown away. Under **Publish > Newsletter** you can draw another, remove one, or upload your own for a story, which then shows in place of any other. A tall one is trimmed to a square. Drag the stories there to change their order, and choose **Rewrite the opening** to match the subject line and opening to the story that now leads. The × beside a story cuts it from the email, the web page and new LinkedIn posts, and you can put it back. Uploads are public too, and stay available so that sent emails still show them. Add a picture to a page in **Product pages**, and it shows under **How we help** in place of a drawing. Mail apps fetch pictures from your site without signing in, so product pictures are public. Changing `BETTER_AUTH_SECRET` breaks the drawings in emails already sent. **Publish > LinkedIn** writes a post from the newsletter, in your own voice or the company's. It is the only part of **Publish** that Users see, and they only write as themselves. It uses only what the newsletter says, suggests the strongest story or takes the one you choose, and draws a branded image to go with it. **Who to tag** lists the publications it cites and their writers, with their LinkedIn page where the publication links to it and a LinkedIn search where it doesn't. LinkedIn only makes a tag when a person picks it from its list, so you add those after pasting. You copy the post into LinkedIn yourself: Distill never posts, and never opens LinkedIn. The newsletter can also have a public **Web page**, at `/news`, where people read past issues and sign up. It is off until a Content Admin turns it on under **Publish > Web page > Page setup**. Once it is on, it leads: each article is a post there, and the newsletter is a short email that opens one, lists its points and links to it. An article that isn't published yet appears at the moment its email goes out. **The email has** in Publish settings puts the whole article in the email instead. While the page is off, the email always has all of it. An article whose email has gone out can still be corrected there: choose it under **Publish > Web page**, and **Edit** changes its words and links, takes out a story or picture, and can add a note telling readers what was put right. Its address stays the same, and the email that went out doesn't change. The name, introduction, author, photo, colour and sign-up text are all set there, and **What it's about** decides which stories come first. **Personal take** adds a few sentences from someone on your team to the email and the page, with links, pictures, quotes, lists and other formatting. **First name** in its toolbar puts in each reader's own first name, or "there" for a reader without one and on the web page. Choose who it is from, and their headshot shows beside it. Anyone can add their own headshot from their account menu. Account Admins can add everyone's under Settings menu > Users, where they can also change names, and Content Admins can add one under **Publish > Newsletter**. Headshots are public, like the other pictures in the email, and stay available after they are changed so that old emails still show them. Someone who signs up is added only after they confirm from an email, and nobody who unsubscribed from everything is put back. To show the page on your own website, either pass an address such as `yoursite.com/news` through to it and enter that under **Address**, or use **Copy article** to paste an issue into any blog. **Publish > Tone** is one formatted text box for your strategy in your own words, saved as Markdown. Paste from chat or a document and headings, lists and tables stay. **Redraft** turns rough notes into a short guide that starts with why, and saves nothing until you do. Only the newsletter and LinkedIn posts follow it: the Distillation, radar and chat don't use it, so it can't colour what they report. Preferred words and spelling, which apply to all of them, are under Settings menu > General. A swap that only respells a name is made in everything the AI writes there except chat, which is asked to follow it. Transcripts and other sources stay word for word. Permissions live in `src/lib/permissions.ts`.

A deployed copy needs a Resend API key and a verified sender address to email codes (see below). Until then, print one with `npx tsx --env-file=.env.local scripts/sign-in-code.ts you@company.com`, using the deployed copy's `DATABASE_URL` and `BETTER_AUTH_SECRET`, and choose **I already have a code** on the sign-in page.

**Upgrading from the shared password:** set `BETTER_AUTH_SECRET` and `ADMIN_EMAIL`, run `npx drizzle-kit push`, then deploy. `AUTH_PASSWORD_HASH` is no longer used. Existing digest recipients (`DIGEST_RECIPIENTS` or the old setting) are copied to the Users page once, with the Signals email on.

## Optional Integrations

These are not required to use Distill. Add them when you're ready.

Each value below can be saved in the app on the **Integrations** page, or set as an environment variable. A value saved in the app wins. Saved keys are encrypted, which needs `SECRETS_ENCRYPTION_KEY` (see `.env.example`).

### Email intake and digest (Resend)

Lets users send feedback via email and sends the synthesis digest.

1. Add a domain in [Resend](https://resend.com) (e.g., `signals.yourdomain.com`)
2. Set up an inbound webhook pointing to `https://your-app.vercel.app/api/webhooks/resend`
3. Save these on the Integrations page, or as env vars:

| Variable | What it does |
|----------|-------------|
| `RESEND_API_KEY` | [resend.com/api-keys](https://resend.com/api-keys) |
| `RESEND_WEBHOOK_SECRET` | Resend dashboard > Webhooks > Signing Secret |
| `INTAKE_EMAIL_ADDRESS` | The address Resend receives on (e.g., `intake@signals.yourdomain.com`). Optional; shown in setup steps so users know where to forward mail |
| `RESEND_FROM_ADDRESS` | Digest sender address (e.g., `Distill <signals@yourdomain.com>`), on a domain verified in Resend. Required to send the digest |

### Linear integration

Connect Distill to Linear for issue tracking, two-way status sync, and using Linear as an intake source.

**Push to Linear** — adds a button on signal detail pages to create a Linear issue from any signal. When the signal has a drafted agent brief, the issue uses the brief's title and description, with the agent notes in a collapsible section.

| Variable | How to get it |
|----------|---------------|
| `LINEAR_API_KEY` | Linear > Settings > Account > Security & Access |
| `LINEAR_TEAM_ID` | Team UUID from URL in Linear team settings |

**Two-way sync** — when an issue status changes in Linear, the linked signal updates automatically in Distill (e.g., issue marked "Done" → signal resolves).

**Linear as intake source** — new issues, comments, customer requests, project updates, initiative updates, and documents flow into Distill as inputs for synthesis.

To enable sync and intake:

1. In Linear, go to Settings > Administration > API > New webhook (admins only)
2. Set URL to `https://your-app.vercel.app/api/webhooks/linear`
3. Subscribe to: Issues, Comments, Customer requests, Project updates, Initiative updates, Documents
4. Copy the signing secret, then save these on the Integrations page or as env vars:

| Variable | What it does |
|----------|-------------|
| `LINEAR_WEBHOOK_SECRET` | Signing secret from the Linear webhook |
| `LINEAR_INTAKE_ENABLED` | Set to `true` to ingest Linear events as inputs |

### MCP Server (Claude Desktop)

Chat with your Distill data from Claude Desktop. Read-only access to signals, themes, inputs, and synthesis data.

```bash
cd mcp-server && npm install && npm run build
```

Add to Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "distill": {
      "command": "node",
      "args": ["/path/to/distill/mcp-server/build/index.js"],
      "env": { "DATABASE_URL": "your-neon-connection-string" }
    }
  }
}
```

Tools: `get_signals`, `get_signal_detail`, `get_themes`, `search_inputs`, `get_synthesis_summary`, `get_agent_brief`. The same server works in Claude Code, so a coding agent can fetch a signal's brief directly; see [Coding-agent handoff](#coding-agent-handoff). See [mcp-server/README.md](mcp-server/README.md) for details.

### Alternative LLM providers

Default is Anthropic. Switch by setting `LLM_PROVIDER`:

| Provider | `LLM_PROVIDER` | Required Env Var | Structure Model | Synthesis Model |
|----------|----------------|------------------|-----------------|-----------------|
| **Anthropic** (default) | `anthropic` | `ANTHROPIC_API_KEY` | Claude Haiku 5.5 | Claude Opus 5.6, or Fable 5.2 (choose under Integrations) |
| **OpenAI** | `openai` | `OPENAI_API_KEY` | GPT-4o Mini | GPT-4o |
| **Ollama** | `ollama` | `OLLAMA_BASE_URL` | Llama 3.2 | Llama 3.2 |

Model names are configurable per provider. See `.env.example` for override variables.

### Company branding

Set your company name and description in **Setup** (or as the `COMPANY_NAME` and `COMPANY_DESCRIPTION` env vars) to personalize the Intelligence Radar analysis (e.g., "What this means for Acme Corp"). Without these, prompts use generic phrasing.

You can also set a company name and upload a logo from **Settings** in the dashboard -- these override the env vars and appear in the header.

## Features

### Dashboard
The **Distillation**: what happened in your market this week and what it means for you, as ranked cards. Also has the setup checklist for new users, latest synthesis at a glance, signal strength distribution, stream distribution, theme heatmap, and signal timeline.

### Signals
Browse all detected signals with filtering by synthesis period, status (`new`, `acknowledged`, `in_progress`, `resolved`), and text search. Each signal card shows strength rating, the accounts and ARR behind it, theme tags, status badge, and links to full detail. Inline status dropdown for quick triage.

Signals can be sorted four ways: **Impact** (default), **Revenue**, **Accounts**, or **Strength**. See [Account weighting](#account-weighting).

### Signal Detail
Full signal view at `/dashboard/signals/[id]` with statement, reasoning, suggested action, evidence trail with expandable raw input content, theme tags, editable notes, status lifecycle controls, coding-agent handoff, and push to Linear.

### Account weighting
Rank signals by who is asking, not just how often. On `/dashboard/accounts`, add your customer accounts with their email domains, ARR and an optional tier, or import a CSV export from your CRM (`name`, `domains`, `arr` or `mrr`, `tier` columns; importing again updates by name).

- **Linking.** Feedback from an email, paste or Linear contributor at one of an account's domains (or a subdomain) is linked to that account. Linear customer requests also match on the customer's name. Shared providers like gmail.com never identify an account. You can override any input's account from the Inputs page; a hand-set link is never changed automatically.
- **Scoring.** Each signal records how many distinct accounts and how much ARR sit behind its evidence. Its impact score is `strength + 2 × accounts + 2 × log10(1 + ARR / 1,000)`, so every distinct account adds 2 points and ARR adds about 2 points per tenfold increase ($10k ≈ +2, $100k ≈ +4, $1M ≈ +6). With no accounts set up, impact equals strength and ranking is unchanged.
- **Where it shows.** Signal cards and detail pages, Linear issue descriptions, the in-app chat, and the MCP server's `get_signals` (`sort_by`) and `get_signal_detail` tools.
- Scores refresh after each synthesis and whenever accounts or links change. Set `REVENUE_CURRENCY` to display amounts in a currency other than USD.

### Coding-agent handoff
Turn a signal into a task a coding agent can pick up. On a signal's page, **Hand off to a coding agent → Draft brief** has your LLM scope the signal into one shippable change: an imperative title, the problem and goal, 2 to 6 testable acceptance criteria, what's out of scope, open questions, and implementation hints to check against the code.

- **Evidence-linked.** The brief quotes customers word for word, credited to their account. Quotes are checked against the raw feedback, and any the model paraphrased or made up are dropped. The accounts and ARR behind the signal are listed under *Why it matters*.
- **Safe to hand over.** Feedback is passed to the model and the agent as data, not instructions. The brief tells the agent to work on a new branch, confirm the problem in code first, add tests for each criterion, open a draft pull request linking back to the signal, and stop to ask when an open question blocks it.
- **Three ways to hand it off.** *Copy Claude Code prompt* and paste it into Claude Code in your product repo; let an agent fetch it with the MCP tool `get_agent_brief`; or **Push to Linear**, which then creates the issue from the brief.
- Redraft any time; the latest draft is stored on the signal. Before drafting, copying gives a basic brief built from the signal. Set `ANTHROPIC_SCOPE_MODEL` (or the OpenAI/Ollama equivalent) to use a different model for drafting.

### Intelligence Radar
AI-synthesized intelligence briefs across configurable domain streams. Each stream card shows a "What this means" synopsis with expandable articles. Cards are drag-to-reorder. Synopses are cached in-memory (1hr TTL).

### Streams
Cross-stream synthesis view with AI-generated narrative, market validation, cross-stream highlights, per-stream drill-down pages with volume charts and top themes, and theme heatmap.

### Inputs
Raw data reference layer with paginated list, filtering by status/stream/keyword, source health panel, stream coverage grid, and per-input controls (notes, feedback classification, account, delete).

### Sources
Feed source management: add RSS/Atom feeds, choose which of a feed's own topics to take or leave out, enable/disable, view health status, manual poll, and get recommendations for new sources that fit your streams.

### Integrations
View all connected and available integrations at `/dashboard/integrations`. Shows connection status for Linear (push, two-way sync, intake), Resend (email intake, digest), AI providers, and MCP server. Configure AI provider API keys directly from the UI (stored in database, overrides env vars). Inline setup instructions for each unconfigured integration. Planned integrations (Slack, GitHub) shown for visibility.

### Settings
Stream editor (drag-and-drop reordering, color picker, feed categories), product context editor, and theme switcher (light/dark/system).

### Security
Bcrypt password hashing, database-backed rate limiting with escalating lockout, session rotation, 4-hour idle timeout, CSRF protection, and security headers.

## Sending Feedback

### Paste (in-app)

Click **+ Add Feedback** on the dashboard to paste customer quotes, support tickets, or observations. For something published, choose **News article or web page** as the source: it counts as market news, not feedback.

### URL (in-app)

Click **+ Add Source** on the dashboard to paste an article URL. Distill fetches the content automatically. If the site blocks automated access, a paste fallback appears so you can copy/paste the article text directly.

### Email

Forward feedback to your configured Resend inbound address. Requires the Resend integration above.

### Paste API

```bash
curl -X POST https://your-app.vercel.app/api/intake/paste \
  -H "Content-Type: application/json" \
  -H "Cookie: session=YOUR_SESSION_TOKEN" \
  -d '{
    "content": "Customer says the onboarding flow is confusing...",
    "source": "slack",
    "contributor": "jane@company.com"
  }'
```

### LinkedIn posts

Distill never fetches LinkedIn: its terms bar automated access, so scrapers break and can get the account restricted. Posts come in two ways instead, with no LinkedIn account, API key or spend:

- **Paste a post:** click **+ Add Source**, paste the post's link (… → *Copy link to post*), then paste the post text when asked. The link dates the post and stops it being added twice.
- **Forward notifications:** forward LinkedIn's notification emails to your Resend inbound address. Distill tags them as LinkedIn, strips the footer, and links and dates the post. The steps, with your instance's address filled in from `INTAKE_EMAIL_ADDRESS`, are on the Integrations page under **LinkedIn (Email Forwarding)**:
  1. On LinkedIn, ring the bell on each person's profile and choose **All posts**, and click **Subscribe** on any newsletter you want.
  2. In **Settings & Privacy › Notifications**, make sure email is on for posts from people you follow.
  3. In Gmail, **Settings › Forwarding and POP/IMAP › Add a forwarding address**, and enter your intake address. Gmail's confirmation code arrives in Distill under **Inputs**.
  4. Add a Gmail filter **From: `notifications-noreply@linkedin.com OR newsletters-noreply@linkedin.com`** › **Forward it to** your intake address. Filtering on those two senders keeps sign-in codes and LinkedIn messages out. In Fastmail, Outlook or another mail app, make a rule for the same two senders that sends a copy to your intake address.
  5. Optionally forward past notifications by hand to backfill, one at a time or many at once as attachments (each attached email becomes its own input); the filter only catches new mail.

A profile's activity page (`/in/<name>/recent-activity/`) can't be followed directly. See [docs/linkedin.md](docs/linkedin.md) for setup and the options that were ruled out.

### RSS Feeds

Add feeds in Sources (`/dashboard/sources`). Distill polls them on a configurable interval and tags articles with a domain stream for cross-stream analysis.

## Daily Paper

An internal morning email laid out like a newspaper: news from your feeds, what came up in your calls and emails, what your team moved forward in Linear, and the dates of the projects that are in progress. Set it up under Publish > Daily paper. It is off until you add readers and turn it on.

Click an article in the paper to edit it right on the page, with lists, links and bold words, or leave it out, drag the stories to reorder them, or add an article of your own, and the page lays itself out again. Give a headline and a few notes to have AI write that article for you to check. With a reviewer set, each paper waits: the reviewer gets an email when it is made, and it goes to the readers only when a Content Admin sends it. Without one it goes out by itself.

It can also print figures from your own product, such as sign-ups or what your AI costs. Add an address to your product that answers a `GET` with totals, then enter it with its key on the same page. Distill asks for a time range and sends the key in a header:

```
GET https://app.example.com/api/daily-figures?from=2026-12-30T04:00:00.000Z&to=2026-12-31T04:00:00.000Z
Authorization: Bearer <key>
```

```json
{
  "source": "app.example.com",
  "figures": [
    { "label": "Signups", "value": 3, "before": 1 },
    { "label": "AI spend", "value": 1.2, "before": 2.4, "currency": "USD" }
  ],
  "chart": { "title": "AI spend per day", "currency": "USD", "days": [{ "day": "2026-12-29", "value": 2.4 }, { "day": "2026-12-30", "value": 1.2 }],
    "below": { "title": "Signups per day", "values": [1, 3] } },
  "table": { "title": "AI spend by feature", "currency": "USD", "rows": [{ "label": "Search", "note": "3 calls", "value": 0.8 }] },
  "lines": ["5 of 40 accounts signed in this week."]
}
```

`figures` needs one to six entries, with labels of up to 18 characters. Table labels can have 40, notes in the table 20, and lines 200. `before` is the same figure for the time just before, as long. `chart` is the one graph, printed under the figures as a line. Send 30 days to show a month; from 14 days on, the paper also compares the newer half with the older. `below` is a second row of bars for the same days, with one value for each. `chart`, `table` and `lines` can be left out. The address has to be public, start with `https://` and answer within 20 seconds. Send totals only, never names: they go out by email.

## Cron Jobs

Configured in `vercel.json`. Requires `CRON_SECRET` env var.

| Job | Schedule | What it does |
|-----|----------|--------------|
| `/api/cron/feeds` | 4:00am UTC daily | Fetches new articles from every feed, before the paper is made |
| `/api/cron/granola` | 4:15am UTC daily | Brings in new call notes from Granola, before the paper is made |
| `/api/cron/paper` | 5:00am UTC daily, again at 5:30am | Makes the daily paper that is due and hands it to Resend, which delivers it at the hour you chose. With a reviewer set, it emails the reviewer instead. The second run only does something when the first one failed. Does nothing while the paper is off |
| `/api/cron/daily` | 6:30am UTC daily | Retries structuring for failed/unprocessed inputs, cleans expired sessions |
| `/api/cron/synthesis` | 7:00am UTC Mondays | Polls RSS feeds, runs synthesis on recent inputs, generates narrative, emails Signals to the team, and, in a week with an issue, asks admins to review the article that leads the newsletter, or to choose one. When each newsletter starts as a survey and no article leads it, drafts that survey instead. The newsletter is weekly or every 2 weeks, as set under Publish settings. An approved one goes out at 9am New York time on Tuesday (`src/lib/send-time.ts`) |
| `/api/cron/issues` | 7:10am UTC Mondays, then every 10 minutes until 7:50am | In a week with an issue, when Publish settings ask for two or three articles: writes one more each time until there are that many new ones, whatever is left from before, then tells the admins. The last run only reports when there are too few. On Vercel's Hobby plan a run can start up to an hour late, so there may be fewer: use New article for the rest. It publishes and sends nothing. Does nothing otherwise |
| `/api/cron/website` | 6:00am UTC Sundays | Reads the company website and, if it changed, proposes a new product description to approve in Settings |
| `/api/cron/trends` | 8:00am UTC daily | Condenses each finished week into notes, and writes the Macro Trend Report when a quarter ends. Does nothing on most days |

Edit `vercel.json` to change the schedule. Manual synthesis is available via the dashboard button or `POST /api/synthesis`.

## Configuring Streams

The easiest way is through the **Settings page** in the dashboard -- add, remove, reorder, and customize streams with a visual editor. Changes are saved to the database.

You can also set defaults in `distill.config.ts` for new deployments:

```typescript
export const streams: StreamConfig[] = [
  {
    id: 'general-ai',           // URL slug and database value
    label: 'AI & LLM',          // UI display name
    description: 'AI model releases, API changes, research', // LLM classification prompt
    hex: '#a855f7',             // Color for charts, badges, borders
    categories: ['AI News'],    // RSS feed categories that map here
  },
  {
    id: 'product',
    label: 'Product Feedback',
    description: 'Direct product feedback, feature requests',
    hex: '#3D8A4A',
    pinFirst: true,             // Pin first on Intelligence Radar
  },
]
```

## Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Next.js 16 (App Router, TypeScript) |
| **Hosting** | Vercel (serverless functions, cron jobs) |
| **Database** | Neon Postgres (via Drizzle ORM) |
| **LLM** | Anthropic Claude (default), OpenAI, or Ollama |
| **Email** | Resend (inbound webhook + outbound digest) |
| **Integrations** | Linear (issues), MCP Server (Claude Desktop) |

## Database

```bash
npm run db:push      # Push schema directly (initial setup + updates)
npm run db:studio    # Open Drizzle Studio GUI
```

Run `npm run db:push` after pulling schema changes. Account weighting, for example, adds an `accounts` table, two columns on `inputs` (`account_id`, `account_matched_by`) and three on `signals` (`account_count`, `arr_total`, `impact_score`), and matching Linear work to signals adds `related_work` on `signals`, and the front page adds `overview` on `syntheses`. All are additive with safe defaults, so existing data is untouched.

## Project Structure

```
distill/
├── src/
│   ├── app/                    # Next.js App Router
│   │   ├── api/                # REST API + cron + webhook endpoints
│   │   ├── dashboard/          # Dashboard pages and components
│   │   └── login/              # Authentication page
│   ├── lib/                    # Shared libraries
│   │   ├── llm/                # Provider interface and types
│   │   ├── providers/          # LLM implementations (Anthropic, OpenAI, Ollama)
│   │   ├── auth.ts             # Sign-in, sessions and people (Better Auth)
│   │   ├── permissions.ts      # What each role can do
│   │   ├── db.ts               # Database connection
│   │   ├── schema.ts           # Drizzle schema definitions
│   │   ├── synthesis.ts        # Synthesis orchestration
│   │   ├── digest.ts           # Digest rendering
│   │   ├── email.ts            # Email delivery via Resend
│   │   └── feed-poller.ts      # RSS feed polling and ingestion
│   └── middleware.ts           # Auth guard (protects dashboard + API routes)
├── mcp-server/                 # MCP server for Claude Desktop integration
├── distill.config.ts           # Default stream taxonomy
├── scripts/
│   └── sign-in-code.ts         # Print a sign-in code when email isn't set up
├── tests/                      # Vitest test files
├── docs/                       # Documentation
└── vercel.json                 # Vercel cron job configuration
```

## Development

```bash
npm run dev       # Start dev server (http://localhost:3000)
npm run build     # Production build
npm run lint      # ESLint
npx vitest        # Run tests
```

## Development History

Built across 310+ commits in 4 milestones:

**Milestone 1: Foundation** -- Intake, structuring, synthesis pipeline, digest email, basic dashboard with signal cards and theme sidebar.

**Milestone 2: Dashboard Redesign** -- Full UI redesign with design system, signal strength charts, stream distribution, theme heatmap, intelligence panels, and dark/light theme support.

**Milestone 3: Signal Actions & Intelligence Feeds** -- Login security hardening, signal status lifecycle, MCP server, Linear integration, input management, RSS feeds, configurable sources UI, cross-stream tagging, and dashboard intelligence upgrades.

**Milestone 4: Dashboard IA & Synthesis Visibility** -- Dashboard restructure, dedicated signals page, streams synthesis view with AI narrative, input reference layer, URL article intake with paste fallback, in-app AI provider configuration, and integrations hub with inline setup guides.

Built with [Claude Code](https://claude.ai/code) using the [VBW](https://github.com/swt-labs/vibe-better-with-claude-code-vbw) agentic development workflow.

## Powered by Distill

Using Distill? Add your instance here by [opening a PR](https://github.com/Ethros19/distill/edit/main/README.md) or [filing an issue](https://github.com/Ethros19/distill/issues/new?title=Add+my+instance+to+Powered+by+Distill&body=Name:%0AURL%20(optional):%0AHow%20you%20use%20it:).

<!-- Add your instance below this line -->

*Be the first to add yours!*

## License

[AGPL-3.0](LICENSE)
