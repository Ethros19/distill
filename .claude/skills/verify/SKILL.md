---
name: verify
description: Check finished work against what was asked before it ships - runs tests, lint, build and types, then judges each request against the actual diff. Use when a change is finished and before opening or merging its pull request, or when asked "is this ready?".
---

# /verify

Adapted from Pipekit's `/verify` for a repo with no issue tracker or spec files.

Passing tests show the code runs. This also asks whether it is what was asked for.

## 1. Set the scope

- Work must be committed on a branch. Diff it with `git fetch -q origin && git diff origin/main...HEAD`. An empty diff means "couldn't check", never "passed".
- Write out what the user asked for as a numbered list, from their own messages. Include corrections made along the way. Don't add requests they didn't make.

## 2. Run the checks

These are the ones `.github/workflows/checks.yml` runs. Run the first group side by side:

- `npx vitest run --shard=1/2` and `npx vitest run --shard=2/2`
- `npm run lint`
- `npm run build`, then `npx tsc --noEmit`. Never at the same time: the build rewrites the types that `tsc` reads.

Results from earlier in the session don't count if any commit came after them. If one fails, stop, fix it and start this step again.

## 3. Judge each request

For every item on the list, open the changed code and give one verdict:

| Verdict | Needs |
|---|---|
| Met | The `file:line` that does it, and a test or something you saw working |
| Partly | What is missing |
| Not met | "No change found", or why it doesn't work |

Then look for:

- **Tests that prove nothing.** For a bug fix, the new test must fail without the fix. Check by undoing the fix, not by assuming.
- **Extras.** Changes nobody asked for. Take them out or tell the user.
- **Text left behind.** In-app Help (`src/app/dashboard/help/`), `README.md` and `.env.example` are written by hand.
- **Things only seen by looking.** Open changed pages and emails. Local `.env` may point at the live database, so check before running anything that writes or sends.

For a large or risky change, give a fresh agent the diff and the list of requests, without your own conclusions, and ask it to find what's wrong. Check what it reports before acting on it.

## 4. Security

Run `/security-gate` on the same diff.

## 5. Report

Give the user, in plain words: each request and its verdict, what was run and its result, and what was **not** checked. Any commit after this makes the result out of date.

This skill never pushes, merges or deploys.
