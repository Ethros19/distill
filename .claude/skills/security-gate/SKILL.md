---
name: security-gate
description: Security review of one change before it ships - works out whether the diff touches logins, email, customer data, webhooks or untrusted input, and if so reviews it against docs/security-categories.md. Run by /verify, or use when asked whether a change needs a security review.
---

# /security-gate

Adapted from Pipekit's `/security-gate`. It reviews one change, not the whole repo.

Most changes touch nothing sensitive and pass at once. The point is that the ones that do never ship without a review.

## 1. Get the change

`git fetch -q origin && git diff origin/main...HEAD`

If the diff is empty or can't be worked out, stop and say so. That is "couldn't check", not a pass.

## 2. Classify

Read `docs/security-categories.md`. For **every** category there, say matched or not matched, with the `file:line` that decided it.

- Open the changed code. A path alone decides nothing: a comment edited in `src/lib/auth.ts` is not a login change.
- When in doubt, call it matched. A needless review costs a minute; a missed one ships.
- If the change adds a kind of risk the file doesn't list, review it anyway and add it to the file.

If nothing matched: **Pass, nothing sensitive touched.** Stop here.

## 3. Review what matched

Check the diff against that category's "Must hold" list. Follow values to where they come from and where they end up, including in files the diff doesn't show.

## 4. Try to disprove each finding

Is it reachable, by whom, and with what role? Keep what survives. Say which ones you dropped and why.

| Severity | Meaning |
|---|---|
| Critical | Usable now: a login bypass, an unsigned webhook accepted, customer data readable by anyone |
| High | Usable under some conditions: a secret in a log, a missing role check, a stored script |
| Medium / Low | A gap behind another defence, or minor hardening |

## 5. Verdict

- **Fail:** any Critical or High. Fix it and run this again.
- **Pass with notes:** only Medium or Low. Tell the user and let them choose.
- **Pass:** every matched category checked, with evidence.

Report it in the conversation. **This repo is public:** never put the details of a weakness that is still open in a commit, pull request, issue or committed file.
