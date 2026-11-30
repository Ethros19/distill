# LinkedIn as a source

Distill can take in LinkedIn posts, for example from people whose views on your market you want in your signals. It does this **without ever fetching linkedin.com**.

## Why Distill doesn't fetch LinkedIn

LinkedIn's User Agreement (section 8.2) bars scraping and any "bots or other unauthorized automated methods" of accessing the service. LinkedIn enforces this. It blocks logged-out fetches of profile pages, restricts accounts that automate, and has taken scraping companies to court: hiQ (2022), Proxycurl (shut down in 2025 after LinkedIn sued) and ProAPIs (sued 2025). A scraper of profile or activity pages would break often, and it would put the operator's own LinkedIn account at risk.

So `POST /api/intake/url` refuses LinkedIn links rather than fetching them, directly or through a reader proxy, and points the user to the routes below.

## Route 1: paste a post

1. On LinkedIn, open the post's **…** menu and choose **Copy link to post**.
2. In Distill, click **+ Add Source** and paste the link.
3. Distill asks for the post text. Copy it from your browser and paste it in. Copied interface text such as "Like", "Repost" or "128 reactions" is stripped.

What Distill does with the link, all offline:

- **Dedup.** The post is keyed on its id, so pasting it twice, or pasting a post that already arrived by email, is caught.
- **Date.** LinkedIn post ids encode the creation time, so `publishedAt` is set without visiting the page.
- **Author.** The name is taken from the link (`/posts/jane-doe-…` becomes "Jane Doe") unless you type one.
- **Cite.** The canonical post link is stored as the input's URL, so signals can point back to the post.

The same thing over the API:

```bash
curl -X POST https://your-app.vercel.app/api/intake/linkedin \
  -H "Content-Type: application/json" \
  -H "Cookie: session=YOUR_SESSION_TOKEN" \
  -d '{
    "url": "https://www.linkedin.com/posts/jane-doe_some-words-activity-7270000000000000000-AbCd",
    "text": "The post text...",
    "author": "Jane Doe"
  }'
```

`url` and `author` are optional. `text` is required, up to 10,000 characters.

## Route 2: forward LinkedIn's notification emails

This needs the Resend email intake (see the README). Set `INTAKE_EMAIL_ADDRESS` to the address Resend receives on, and the Integrations page shows these steps under **LinkedIn (Email Forwarding)** with that address filled in. The dashboard's setup checklist links there as the optional step **Forward LinkedIn posts**.

1. On LinkedIn, open the profile of each person you want to follow, click the bell and choose **All posts**. For a newsletter, click **Subscribe** on it.
2. In **Settings & Privacy › Notifications**, make sure email is on for posts from people you follow.
3. In Gmail, go to **Settings › Forwarding and POP/IMAP**, click **Add a forwarding address** and enter your Distill intake address.
4. Gmail sends a confirmation code to that address. It shows up in Distill under **Inputs** as a "Gmail Forwarding Confirmation" email; copy the code into Gmail.
5. Create a Gmail filter with **From:** `notifications-noreply@linkedin.com OR newsletters-noreply@linkedin.com` and choose **Forward it to** your intake address. Filtering on those two senders keeps sign-in codes and LinkedIn messages out of Distill. In Fastmail, Outlook or another mail app, make a rule for the same two senders that sends a copy to your intake address.
6. Optionally, forward past notifications by hand to backfill. The filter only catches new mail. Forwarding many at once is fine: when a mail app sends them as attachments (Fastmail's bulk forward, Gmail's *Forward as attachment*), Distill opens each attached email and stores it as its own input, up to 50 per email.

Distill recognises these emails, whether LinkedIn sent them directly or you forwarded them. It stores them with source `linkedin` and strips LinkedIn's footer and tracking links. When an email links exactly one post, the input gets that post's link and date and is deduplicated against pasted copies. A newsletter email that links one article gets that article's link, is credited to its author ("Jane Doe via LinkedIn" becomes Jane Doe) and is stored once however often it's forwarded.

Caveats: LinkedIn decides which posts it emails about, so coverage is partial. Emails carry a snippet of the post, not always its full text.

## Options that were ruled out

| Option | Why not |
|---|---|
| Scraping a profile's activity page | Against LinkedIn's terms, blocked in practice, risks the account |
| LinkedIn's official APIs | No self-serve permission reads other members' posts. `r_member_social` is restricted to approved partners and covers the member's own posts. The DMA portability API returns only your own data. |
| RSS bridges (RSSHub, RSS.app) | Cover company pages and jobs, not personal profiles. They scrape. |
| Cookie-based tools (PhantomBuster, browser extensions) | Run as your own account, which takes the restriction if LinkedIn notices |
| Paid data providers (Apify, Bright Data, Coresignal) | Work and are cheap, but they scrape against LinkedIn's terms, and similar vendors have been sued. If this is ever added, it should be an opt-in plugin where the operator brings their own key and accepts the risk. |
