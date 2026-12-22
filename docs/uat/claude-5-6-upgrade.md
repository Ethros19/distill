# UAT: Claude 5.6 model upgrade

Covers commit `0e0b901` (defaults moved to Claude Sonnet 5.6, Opus 5.6 and Haiku 5.5, with token limits and effort levels for always-on thinking) and the behaviours the test fixes in `566dc44` describe.

| Feature | Model | Effort | `max_tokens` |
|---|---|---|---|
| Structuring feedback | `claude-haiku-5-5` | low | 4096 |
| Error explanations (source doctor) | `claude-haiku-5-5` | low | 2048 |
| Radar synopsis | `claude-haiku-5-5` | low | 2048 |
| Synthesis | `claude-sonnet-5-6` | default (medium) | 16000 |
| Agent brief | `claude-sonnet-5-6` | default (medium) | 16000 |
| Chat (streaming + tools) | `claude-sonnet-5-6` | default (medium) | 8192 |
| Narrative | `claude-opus-5-6` | default (medium) | 16000 |

## Last run

**2026-12-22: signed off.** All 27 automated checks passed on a throwaway Neon branch of production data (11,951 inputs), and all 9 manual browser checks (M1–M9) passed on production.

Run highlights:
- Pasted feedback was structured as `bug_report`, urgency 3, themes `excel export, budget, line-item notes, data loss`, stream `product`. A verification-code email was classified as not-feedback.
- A manual synthesis took 33s and produced 3 signals from 18 inputs. One was *"Excel/XLSX export drops line-item notes and comments, so vendor context never reaches client reviews or the finance team"*, citing all 3 UAT inputs. The narrative had 2,709 characters and all 5 sections.
- The agent brief was drafted in 15.6s. Chat called `get_signals` and streamed 1,616 characters. All 6 radar streams showed AI synopses and company implications.

**Not exercised by this run:** the source doctor's AI explanation. It only runs for unrecognised errors, and none occurred, so the report had 0 explanations. The same Haiku 5.5, low-effort setup was tested with a direct API call during the upgrade.

## Safety

The automated part writes data: it creates inputs, a synthesis, signals and an agent brief, and deletes inputs. **Never run it against production.** The runner refuses the production endpoint (`ep-misty-tree-ama9rkd5`). The manual checks in Part 2 only read data and are safe on production.

## Part 1: Automated checks (about 2 minutes)

### Setup

1. Create a Neon branch of the production database (project `neon-distill-tree`), named for example `uat-<date>`, in the Neon console or with the Neon MCP `create_branch`. Copy its connection string.
2. Start a dev server against the branch. Shell variables override `.env`, and `.env` stays unchanged:
   ```bash
   DATABASE_URL='<branch connection string>' npx next dev -p 3100
   ```
3. Create a login session on the branch. Production only stores the password hash, so insert a session row directly. Run this on the branch:
   ```sql
   INSERT INTO sessions (token, created_at, expires_at, last_activity_at)
   VALUES ('<output of: openssl rand -hex 32>', now(), now() + interval '1 day', now());
   ```

### Run

```bash
UAT_BASE_URL=http://localhost:3100 \
UAT_SESSION='<token from step 3>' \
UAT_DATABASE_URL='<branch connection string>' \
node scripts/uat/run-uat.mjs
```

The script exits with 0 when every check passes and 1 otherwise. Each line prints PASS or FAIL with the evidence.

### What it checks

| ID | Check | Pass when |
|---|---|---|
| A1 | Health endpoint | 200 |
| A2 | API without a session | 401 |
| A3 | Mutating request from a foreign origin (CSRF) | 403 |
| A4 | Synthesis cron with a wrong secret | 401 |
| B1 | Paste 3 related feedback items | 201 each |
| B2 | Paste a duplicate | 409 |
| B3 | Paste with missing fields | 400 |
| B4 | Structuring by Haiku 5.5 | Each input `processed`, with summary, type, themes and urgency 1–5 |
| B5 | Product feedback | `is_feedback = true` for all 3 |
| B6 | Verification-code email | `is_feedback = false` |
| C1 | Manual synthesis (Sonnet 5.6) | 200, `status: completed` |
| C2 | Signal quality | Every signal has a statement, suggested action and evidence |
| C3 | Clustering | A signal cites the UAT "export drops notes" inputs |
| C4 | Evidence integrity | Every evidence ID is a real input |
| C5 | Narrative (Opus 5.6) | Stored in `digest_markdown`, over 200 characters, with all 5 `###` sections |
| C6 | Synthesis API | Latest synthesis is returned |
| D1 | Agent brief (Sonnet 5.6) | 200 with brief fields |
| D2 | Agent brief with a bad ID | 400 |
| E1 | Chat (Sonnet 5.6) | Streams text, calls at least one tool, ends with `done`, no `error` event |
| E2 | Chat with a malformed body | 400 |
| F1 | Radar (Haiku 5.5) | Page renders with no fallback "activity with N items tracked" synopses |
| G1 | Source doctor | Returns a report. AI explanations appear only if something is broken |
| H1 | Themes | Non-empty and sorted by count |
| I1 | Delete an input cited by a signal | 409 |
| I2 | Force delete it | 200. The input is gone and no signal cites it |
| I3 | Delete an uncited input | 200 |
| I4 | Delete a missing input | 404 |

### Cleanup

1. Stop the dev server.
2. Delete the Neon branch. This removes everything the run created, including the session.

## Part 2: Manual checks in the browser (about 10 minutes, safe on production)

Do these on https://distill-withpiper.vercel.app after the deploy of `0e0b901` or later.

| # | Do | Expect |
|---|---|---|
| M1 | Log in | Dashboard loads |
| M2 | Open the latest synthesis and read the narrative | 5 sections (The Story, Technical Update, Industry Validation, Cross-Stream Patterns, Watch For). It reads like a market briefing, not a backlog recap |
| M3 | Judge the top 3 signals | Specific, one topic each, with actions someone could be assigned. Watch for revision cycles misread as blockers, a known issue in the synthesis framing |
| M4 | Open the chat and ask "What changed in the last week?" | A tool indicator appears, then a streamed answer that cites real signals. There is a short pause before the text while the model thinks; check that it feels acceptable |
| M5 | Ask the chat a follow-up ("Which of those affects finance?") | It answers in context without errors |
| M6 | Open Radar | Each stream shows a 2–3 sentence synopsis and a line on what it means for Piper. None says "activity with N items tracked" |
| M7 | Open a signal and draft an agent brief | A brief appears within about 20s and reads as a usable spec |
| M8 | Paste a real piece of feedback | Within a minute it shows as processed, with a sensible type, themes and urgency |
| M9 | Run the source doctor from Sources | A report appears. Any explanation is in plain English |

## Pass criteria

- Part 1: all 27 checks pass (G1 may show 0 AI explanations).
- Part 2: M1–M9 match the expectations, with no error toasts or stuck spinners.
- If chat (M4) feels too slow before text appears, set the chat to `effort: 'low'` in `src/app/api/chat/route.ts`.
